using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using MenuOtomasyon.Api.Data;
using MenuOtomasyon.Api.Models;

namespace MenuOtomasyon.Api.Controllers;

[ApiController]
[Route("api/[controller]")]
public class MenuItemsController : ControllerBase
{
    private static readonly HashSet<string> AllowedExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".jpg", ".jpeg", ".jpe", ".jfif", ".png", ".webp", ".gif"
    };

    private const long MaxImageBytes = 5 * 1024 * 1024;

    private readonly MenuContext _db;
    private readonly IWebHostEnvironment _env;

    public MenuItemsController(MenuContext db, IWebHostEnvironment env)
    {
        _db = db;
        _env = env;
    }

    public sealed record CreateMenuItemRequest(
        int SubCategoryId,
        string Name,
        string? Description,
        decimal Price,
        bool IsActive
    );

    public sealed record UpdateMenuItemRequest(
        int SubCategoryId,
        string Name,
        string? Description,
        decimal Price,
        bool IsActive
    );

    [HttpGet]
    public async Task<ActionResult> GetAll(CancellationToken ct)
    {
        var items = await _db.MenuItems
            .AsNoTracking()
            .Include(m => m.SubCategory)
                .ThenInclude(sc => sc!.Category)
            .OrderBy(m => m.SubCategory!.Category!.Name)
            .ThenBy(m => m.SubCategory!.Name)
            .ThenBy(m => m.Name)
            .Select(m => new
            {
                m.Id,
                m.Name,
                m.Description,
                m.Price,
                m.IsActive,
                m.ImageUrl,
                m.SubCategoryId,
                SubCategoryName = m.SubCategory != null ? m.SubCategory.Name : null,
                CategoryId = m.SubCategory != null ? m.SubCategory.CategoryId : 0,
                CategoryName = m.SubCategory != null && m.SubCategory.Category != null
                    ? m.SubCategory.Category.Name
                    : null
            })
            .ToListAsync(ct);

        return Ok(items);
    }

    [HttpGet("{id:int}")]
    public async Task<ActionResult> GetById([FromRoute] int id, CancellationToken ct)
    {
        var item = await _db.MenuItems
            .AsNoTracking()
            .Include(m => m.SubCategory)
                .ThenInclude(sc => sc!.Category)
            .Where(m => m.Id == id)
            .Select(m => new
            {
                m.Id,
                m.Name,
                m.Description,
                m.Price,
                m.IsActive,
                m.ImageUrl,
                m.SubCategoryId,
                SubCategoryName = m.SubCategory != null ? m.SubCategory.Name : null,
                CategoryId = m.SubCategory != null ? m.SubCategory.CategoryId : 0,
                CategoryName = m.SubCategory != null && m.SubCategory.Category != null
                    ? m.SubCategory.Category.Name
                    : null
            })
            .FirstOrDefaultAsync(ct);

        if (item is null)
            return NotFound("ùrùn bulunamad?.");

        return Ok(item);
    }

    [HttpPost]
    public async Task<ActionResult> Create([FromBody] CreateMenuItemRequest request, CancellationToken ct)
    {
        var name = (request.Name ?? string.Empty).Trim();

        if (string.IsNullOrWhiteSpace(name))
            return BadRequest("ùrùn ad? zorunludur.");

        if (request.SubCategoryId <= 0)
            return BadRequest("Geùerli bir alt kategori seùmelisiniz.");

        if (request.Price < 0)
            return BadRequest("Fiyat 0'dan kùùùk olamaz.");

        var subCategoryExists = await _db.SubCategories
            .AnyAsync(sc => sc.Id == request.SubCategoryId, ct);

        if (!subCategoryExists)
            return BadRequest("Seùilen alt kategori bulunamad?.");

        var menuItem = new MenuItem
        {
            SubCategoryId = request.SubCategoryId,
            Name = name,
            Description = string.IsNullOrWhiteSpace(request.Description)
                ? null
                : request.Description.Trim(),
            Price = request.Price,
            IsActive = request.IsActive
        };

        _db.MenuItems.Add(menuItem);
        await _db.SaveChangesAsync(ct);

        return CreatedAtAction(nameof(GetById), new { id = menuItem.Id }, new
        {
            menuItem.Id,
            menuItem.Name,
            menuItem.Description,
            menuItem.Price,
            menuItem.IsActive,
            menuItem.ImageUrl,
            menuItem.SubCategoryId
        });
    }

    [HttpPut("{id:int}")]
    public async Task<ActionResult> Update(
        [FromRoute] int id,
        [FromBody] UpdateMenuItemRequest request,
        CancellationToken ct)
    {
        var menuItem = await _db.MenuItems.FirstOrDefaultAsync(m => m.Id == id, ct);

        if (menuItem is null)
            return NotFound("ùrùn bulunamad?.");

        var name = (request.Name ?? string.Empty).Trim();

        if (string.IsNullOrWhiteSpace(name))
            return BadRequest("ùrùn ad? zorunludur.");

        if (request.SubCategoryId <= 0)
            return BadRequest("Geùerli bir alt kategori seùmelisiniz.");

        if (request.Price < 0)
            return BadRequest("Fiyat 0'dan kùùùk olamaz.");

        var subCategoryExists = await _db.SubCategories
            .AnyAsync(sc => sc.Id == request.SubCategoryId, ct);

        if (!subCategoryExists)
            return BadRequest("Seùilen alt kategori bulunamad?.");

        menuItem.SubCategoryId = request.SubCategoryId;
        menuItem.Name = name;
        menuItem.Description = string.IsNullOrWhiteSpace(request.Description)
            ? null
            : request.Description.Trim();
        menuItem.Price = request.Price;
        menuItem.IsActive = request.IsActive;

        await _db.SaveChangesAsync(ct);

        return NoContent();
    }

    [HttpPost("{id:int}/image")]
    [RequestSizeLimit(MaxImageBytes)]
    [Consumes("multipart/form-data")]
    public async Task<ActionResult> UploadImage(
        [FromRoute] int id,
        [FromForm] IFormFile? file,
        CancellationToken ct)
    {
        if (file is null || file.Length == 0)
            return BadRequest("Gˆrsel dosyas? seÁmelisiniz.");

        if (file.Length > MaxImageBytes)
            return BadRequest("Gˆrsel en fazla 5 MB olabilir.");

        var extension = ResolveImageExtension(file);
        if (extension is null)
            return BadRequest("Desteklenen formatlar: JPG, PNG, WEBP, GIF.");

        var menuItem = await _db.MenuItems.FirstOrDefaultAsync(m => m.Id == id, ct);
        if (menuItem is null)
            return NotFound("‹r¸n bulunamad?.");

        DeleteImageFile(menuItem.ImageUrl);

        var uploadsDir = GetUploadsDirectory();
        Directory.CreateDirectory(uploadsDir);

        var fileName = $"{id}{extension}";
        var physicalPath = Path.Combine(uploadsDir, fileName);

        await using (var stream = System.IO.File.Create(physicalPath))
        {
            await file.CopyToAsync(stream, ct);
        }

        menuItem.ImageUrl = $"/uploads/menu-items/{fileName}";
        await _db.SaveChangesAsync(ct);

        return Ok(new { menuItem.ImageUrl });
    }

    [HttpDelete("{id:int}/image")]
    public async Task<ActionResult> DeleteImage([FromRoute] int id, CancellationToken ct)
    {
        var menuItem = await _db.MenuItems.FirstOrDefaultAsync(m => m.Id == id, ct);
        if (menuItem is null)
            return NotFound("ùrùn bulunamad?.");

        if (string.IsNullOrWhiteSpace(menuItem.ImageUrl))
            return NoContent();

        DeleteImageFile(menuItem.ImageUrl);
        menuItem.ImageUrl = null;
        await _db.SaveChangesAsync(ct);

        return NoContent();
    }

    [HttpDelete("{id:int}")]
    public async Task<ActionResult> Delete([FromRoute] int id, CancellationToken ct)
    {
        var menuItem = await _db.MenuItems.FirstOrDefaultAsync(m => m.Id == id, ct);

        if (menuItem is null)
            return NotFound("ùrùn bulunamad?.");

        DeleteImageFile(menuItem.ImageUrl);

        _db.MenuItems.Remove(menuItem);
        await _db.SaveChangesAsync(ct);

        return NoContent();
    }

    private string GetUploadsDirectory()
    {
        return Path.Combine(_env.WebRootPath, "uploads", "menu-items");
    }

    private static string? ResolveImageExtension(IFormFile file)
    {
        var extension = Path.GetExtension(file.FileName);
        if (!string.IsNullOrWhiteSpace(extension) && AllowedExtensions.Contains(extension))
            return extension.ToLowerInvariant();

        return file.ContentType.ToLowerInvariant() switch
        {
            "image/jpeg" => ".jpg",
            "image/png" => ".png",
            "image/webp" => ".webp",
            "image/gif" => ".gif",
            _ => null
        };
    }

    private void DeleteImageFile(string? imageUrl)
    {
        if (string.IsNullOrWhiteSpace(imageUrl))
            return;

        var fileName = Path.GetFileName(imageUrl);
        if (string.IsNullOrWhiteSpace(fileName))
            return;

        var physicalPath = Path.Combine(GetUploadsDirectory(), fileName);
        if (System.IO.File.Exists(physicalPath))
            System.IO.File.Delete(physicalPath);
    }
}
