using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using MenuOtomasyon.Api.Data;
using MenuOtomasyon.Api.Models;
using MenuOtomasyon.Api.Services;

namespace MenuOtomasyon.Api.Controllers;

[ApiController]
[Route("api/[controller]")]
public class ReviewsController : ControllerBase
{
    private readonly MenuContext _db;
    private readonly IReviewAnalysisService _analysis;

    public ReviewsController(MenuContext db, IReviewAnalysisService analysis)
    {
        _db = db;
        _analysis = analysis;
    }

    public sealed record CreateReviewRequest(
        int RestaurantScore,
        int ServiceScore,
        int FoodScore,
        string? Comment,
        int? TableId
    );

    [HttpGet]
    public async Task<ActionResult> GetAll(CancellationToken ct)
    {
        var reviews = await _db.Reviews
            .AsNoTracking()
            .Include(r => r.Table)
            .OrderByDescending(r => r.CreatedAt)
            .Select(r => new
            {
                r.Id,
                r.RestaurantScore,
                r.ServiceScore,
                r.FoodScore,
                r.Comment,
                r.TableId,
                TableName = r.Table != null ? r.Table.Name : null,
                r.CreatedAt,
                OverallScore = Math.Round((r.RestaurantScore + r.ServiceScore + r.FoodScore) / 3.0, 1)
            })
            .ToListAsync(ct);

        return Ok(reviews);
    }

    [HttpGet("summary")]
    public async Task<ActionResult> GetSummary(CancellationToken ct)
    {
        var reviews = await _db.Reviews.AsNoTracking().ToListAsync(ct);

        if (reviews.Count == 0)
        {
            return Ok(new
            {
                totalCount = 0,
                restaurantAverage = 0.0,
                serviceAverage = 0.0,
                foodAverage = 0.0,
                overallAverage = 0.0
            });
        }

        var restaurantAvg = reviews.Average(r => r.RestaurantScore);
        var serviceAvg = reviews.Average(r => r.ServiceScore);
        var foodAvg = reviews.Average(r => r.FoodScore);
        var overallAvg = (restaurantAvg + serviceAvg + foodAvg) / 3.0;

        return Ok(new
        {
            totalCount = reviews.Count,
            restaurantAverage = Math.Round(restaurantAvg, 1),
            serviceAverage = Math.Round(serviceAvg, 1),
            foodAverage = Math.Round(foodAvg, 1),
            overallAverage = Math.Round(overallAvg, 1)
        });
    }

    [HttpGet("ai-status")]
    public ActionResult GetAiStatus()
    {
        return Ok(new
        {
            configured = _analysis.IsConfigured,
            provider = _analysis.ProviderName,
            setupHint = _analysis.SetupHint
        });
    }

    [HttpPost("analyze")]
    public async Task<ActionResult> Analyze(CancellationToken ct)
    {
        if (!_analysis.IsConfigured)
        {
            return StatusCode(503, new { message = _analysis.SetupHint });
        }

        var reviews = await _db.Reviews
            .AsNoTracking()
            .Include(r => r.Table)
            .OrderByDescending(r => r.CreatedAt)
            .Select(r => new ReviewForAnalysis(
                r.Id,
                r.RestaurantScore,
                r.ServiceScore,
                r.FoodScore,
                r.Comment,
                r.Table != null ? r.Table.Name : null,
                r.CreatedAt
            ))
            .ToListAsync(ct);

        if (reviews.Count == 0)
            return BadRequest(new { message = "Analiz için değerlendirme bulunamadı." });

        try
        {
            var result = await _analysis.AnalyzeAsync(reviews, ct);
            return Ok(result);
        }
        catch (InvalidOperationException ex)
        {
            return BadRequest(new { message = ex.Message });
        }
        catch (Exception ex)
        {
            return BadRequest(new { message = $"Analiz sırasında hata oluştu: {ex.Message}" });
        }
    }

    [HttpPost]
    public async Task<ActionResult> Create([FromBody] CreateReviewRequest request, CancellationToken ct)
    {
        if (!IsValidScore(request.RestaurantScore) ||
            !IsValidScore(request.ServiceScore) ||
            !IsValidScore(request.FoodScore))
        {
            return BadRequest("Puanlar 1 ile 5 arasında olmalıdır.");
        }

        if (request.TableId is > 0)
        {
            var tableExists = await _db.Tables.AnyAsync(t => t.Id == request.TableId, ct);
            if (!tableExists)
                return BadRequest("Seçilen masa bulunamadı.");
        }

        var review = new Review
        {
            RestaurantScore = request.RestaurantScore,
            ServiceScore = request.ServiceScore,
            FoodScore = request.FoodScore,
            Comment = string.IsNullOrWhiteSpace(request.Comment) ? null : request.Comment.Trim(),
            TableId = request.TableId is > 0 ? request.TableId : null,
            CreatedAt = DateTime.Now
        };

        _db.Reviews.Add(review);
        await _db.SaveChangesAsync(ct);

        return CreatedAtAction(nameof(GetSummary), new
        {
            review.Id,
            review.RestaurantScore,
            review.ServiceScore,
            review.FoodScore,
            review.Comment,
            review.TableId,
            review.CreatedAt
        });
    }

    private static bool IsValidScore(int score) => score is >= 1 and <= 5;
}
