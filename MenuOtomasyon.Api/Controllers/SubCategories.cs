using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using MenuOtomasyon.Api.Data;
using MenuOtomasyon.Api.Models;

namespace MenuOtomasyon.Api.Controllers;

[ApiController]
[Route("api/[controller]")]
public class SubCategoriesController : ControllerBase
{
    private readonly MenuContext _db;

    public SubCategoriesController(MenuContext db)
    {
        _db = db;
    }

    public sealed record CreateSubCategoryRequest(
        string Name,
        int CategoryId
    );

    public sealed record UpdateSubCategoryRequest(
        string Name,
        int CategoryId
    );

    [HttpGet]
    public async Task<ActionResult> GetAll(CancellationToken ct)
    {
        var subCategories = await _db.SubCategories
            .AsNoTracking()
            .Include(sc => sc.Category)
            .OrderBy(sc => sc.Category!.Name)
            .ThenBy(sc => sc.Name)
            .Select(sc => new
            {
                sc.Id,
                sc.Name,
                sc.CategoryId,
                CategoryName = sc.Category != null ? sc.Category.Name : null
            })
            .ToListAsync(ct);

        return Ok(subCategories);
    }

    [HttpGet("{id:int}")]
    public async Task<ActionResult> GetById([FromRoute] int id, CancellationToken ct)
    {
        var subCategory = await _db.SubCategories
            .AsNoTracking()
            .Include(sc => sc.Category)
            .Where(sc => sc.Id == id)
            .Select(sc => new
            {
                sc.Id,
                sc.Name,
                sc.CategoryId,
                CategoryName = sc.Category != null ? sc.Category.Name : null
            })
            .FirstOrDefaultAsync(ct);

        if (subCategory is null)
            return NotFound("Alt kategori bulunamadı.");

        return Ok(subCategory);
    }

    [HttpGet("by-category/{categoryId:int}")]
    public async Task<ActionResult> GetByCategoryId([FromRoute] int categoryId, CancellationToken ct)
    {
        var categoryExists = await _db.Categories
            .AsNoTracking()
            .AnyAsync(c => c.Id == categoryId, ct);

        if (!categoryExists)
            return NotFound("Kategori bulunamadı.");

        var subCategories = await _db.SubCategories
            .AsNoTracking()
            .Where(sc => sc.CategoryId == categoryId)
            .OrderBy(sc => sc.Name)
            .Select(sc => new
            {
                sc.Id,
                sc.Name,
                sc.CategoryId
            })
            .ToListAsync(ct);

        return Ok(subCategories);
    }

    [HttpPost]
    public async Task<ActionResult> Create([FromBody] CreateSubCategoryRequest request, CancellationToken ct)
    {
        var name = (request.Name ?? string.Empty).Trim();

        if (string.IsNullOrWhiteSpace(name))
            return BadRequest("Alt kategori adı zorunludur.");

        if (request.CategoryId <= 0)
            return BadRequest("Geçerli bir kategori seçmelisiniz.");

        var categoryExists = await _db.Categories
            .AnyAsync(c => c.Id == request.CategoryId, ct);

        if (!categoryExists)
            return BadRequest("Seçilen kategori bulunamadı.");

        var exists = await _db.SubCategories
            .AnyAsync(sc => sc.CategoryId == request.CategoryId && sc.Name == name, ct);

        if (exists)
            return Conflict("Bu kategori altında aynı isimde bir alt kategori zaten var.");

        var subCategory = new SubCategory
        {
            Name = name,
            CategoryId = request.CategoryId
        };

        _db.SubCategories.Add(subCategory);
        await _db.SaveChangesAsync(ct);

        return CreatedAtAction(nameof(GetById), new { id = subCategory.Id }, new
        {
            subCategory.Id,
            subCategory.Name,
            subCategory.CategoryId
        });
    }

    [HttpPut("{id:int}")]
    public async Task<ActionResult> Update(
        [FromRoute] int id,
        [FromBody] UpdateSubCategoryRequest request,
        CancellationToken ct)
    {
        var subCategory = await _db.SubCategories
            .FirstOrDefaultAsync(sc => sc.Id == id, ct);

        if (subCategory is null)
            return NotFound("Alt kategori bulunamadı.");

        var name = (request.Name ?? string.Empty).Trim();

        if (string.IsNullOrWhiteSpace(name))
            return BadRequest("Alt kategori adı zorunludur.");

        if (request.CategoryId <= 0)
            return BadRequest("Geçerli bir kategori seçmelisiniz.");

        var categoryExists = await _db.Categories
            .AnyAsync(c => c.Id == request.CategoryId, ct);

        if (!categoryExists)
            return BadRequest("Seçilen kategori bulunamadı.");

        var exists = await _db.SubCategories
            .AnyAsync(sc =>
                sc.Id != id &&
                sc.CategoryId == request.CategoryId &&
                sc.Name == name, ct);

        if (exists)
            return Conflict("Bu kategori altında aynı isimde başka bir alt kategori zaten var.");

        subCategory.Name = name;
        subCategory.CategoryId = request.CategoryId;

        await _db.SaveChangesAsync(ct);

        return NoContent();
    }

    [HttpDelete("{id:int}")]
    public async Task<ActionResult> Delete([FromRoute] int id, CancellationToken ct)
    {
        var subCategory = await _db.SubCategories
            .Include(sc => sc.MenuItems)
            .FirstOrDefaultAsync(sc => sc.Id == id, ct);

        if (subCategory is null)
            return NotFound("Alt kategori bulunamadı.");

        if (subCategory.MenuItems.Any())
            return BadRequest("Bu alt kategoriye bağlı ürünler olduğu için silinemez.");

        _db.SubCategories.Remove(subCategory);
        await _db.SaveChangesAsync(ct);

        return NoContent();
    }
}