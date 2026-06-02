using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using MenuOtomasyon.Api.Data;
using MenuOtomasyon.Api.Models;

namespace MenuOtomasyon.Api.Controllers;

[ApiController]
[Route("api/[controller]")]
public class CategoriesController : ControllerBase
{
    private readonly MenuContext _db;

    public CategoriesController(MenuContext db)
    {
        _db = db;
    }

    [HttpGet]
    public async Task<ActionResult<List<Category>>> GetAll(CancellationToken ct)
    {
        var categories = await _db.Categories
            .AsNoTracking()
            .OrderBy(c => c.Name)
            .ToListAsync(ct);

        return Ok(categories);
    }

    public sealed record CreateCategoryRequest(string Name);

    [HttpPost]
    public async Task<ActionResult<Category>> Create([FromBody] CreateCategoryRequest request, CancellationToken ct)
    {
        var name = (request.Name ?? string.Empty).Trim();
        if (string.IsNullOrWhiteSpace(name))
            return BadRequest("Name is required.");

        var exists = await _db.Categories.AnyAsync(c => c.Name == name, ct);
        if (exists)
            return Conflict("Category already exists.");

        var category = new Category { Name = name };
        _db.Categories.Add(category);
        await _db.SaveChangesAsync(ct);

        return CreatedAtAction(nameof(GetById), new { id = category.Id }, category);
    }

    [HttpGet("{id:int}")]
    public async Task<ActionResult<Category>> GetById([FromRoute] int id, CancellationToken ct)
    {
        var category = await _db.Categories
            .AsNoTracking()
            .FirstOrDefaultAsync(c => c.Id == id, ct);

        return category is null ? NotFound() : Ok(category);
    }

    public sealed record UpdateCategoryRequest(string Name);

    [HttpPut("{id:int}")]
    public async Task<IActionResult> Update([FromRoute] int id, [FromBody] UpdateCategoryRequest request, CancellationToken ct)
    {
        var category = await _db.Categories.FirstOrDefaultAsync(c => c.Id == id, ct);
        if (category is null)
            return NotFound();

        var name = (request.Name ?? string.Empty).Trim();
        if (string.IsNullOrWhiteSpace(name))
            return BadRequest("Name is required.");

        var exists = await _db.Categories.AnyAsync(c => c.Id != id && c.Name == name, ct);
        if (exists)
            return Conflict("Category already exists.");

        category.Name = name;
        await _db.SaveChangesAsync(ct);

        return NoContent();
    }

    [HttpDelete("{id:int}")]
    public async Task<IActionResult> Delete([FromRoute] int id, CancellationToken ct)
    {
        var category = await _db.Categories.FirstOrDefaultAsync(c => c.Id == id, ct);
        if (category is null)
            return NotFound();

        _db.Categories.Remove(category);
        await _db.SaveChangesAsync(ct);

        return NoContent();
    }
}

