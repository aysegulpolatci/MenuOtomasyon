using System;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using MenuOtomasyon.Api.Data;
using MenuOtomasyon.Api.Models;

namespace MenuOtomasyon.Api.Controllers;

[ApiController]
[Route("api/[controller]")]
public class TablesController : ControllerBase
{
    private readonly MenuContext _db;

    public TablesController(MenuContext db)
    {
        _db = db;
    }

    [HttpGet]
    public async Task<ActionResult<List<Table>>> GetAll(CancellationToken ct)
    {
        var tables = await _db.Tables
            .AsNoTracking()
            .OrderBy(t => t.Name)
            .ToListAsync(ct);

        return Ok(tables);
    }

    [HttpGet("resolve")]
    public async Task<ActionResult> Resolve([FromQuery] string? token, CancellationToken ct)
    {
        var t = (token ?? string.Empty).Trim();
        if (string.IsNullOrWhiteSpace(t))
            return BadRequest("Token gerekli.");

        var table = await _db.Tables
            .AsNoTracking()
            .Where(x => x.Token == t)
            .Select(x => new { x.Id, x.Name })
            .FirstOrDefaultAsync(ct);

        if (table is null)
            return NotFound();

        return Ok(table);
    }

    [HttpGet("qr")]
    public async Task<ActionResult> GetQrList([FromQuery] string? baseUrl, CancellationToken ct)
    {
        var baseUri = (baseUrl ?? string.Empty).Trim().TrimEnd('/');
        if (string.IsNullOrWhiteSpace(baseUri))
        {
            baseUri = $"{Request.Scheme}://{Request.Host}";
        }

        var tables = await _db.Tables
            .AsNoTracking()
            .OrderBy(t => t.Name)
            .Select(t => new
            {
                t.Id,
                t.Name,
                t.Token,
                MenuUrl = $"{baseUri}/menu.html?t={t.Token}"
            })
            .ToListAsync(ct);

        return Ok(tables);
    }

    public sealed record CreateTableRequest(string Name);

    [HttpPost]
    public async Task<ActionResult<Table>> Create([FromBody] CreateTableRequest request, CancellationToken ct)
    {
        var name = (request.Name ?? string.Empty).Trim();

        if (string.IsNullOrWhiteSpace(name))
            return BadRequest("Name is required.");

        var exists = await _db.Tables.AnyAsync(t => t.Name == name, ct);
        if (exists)
            return Conflict("Bu masa zaten var.");

        var table = new Table
        {
            Name = name,
            Token = Convert.ToHexString(Guid.NewGuid().ToByteArray()).ToLowerInvariant()
        };

        _db.Tables.Add(table);
        await _db.SaveChangesAsync(ct);

        return CreatedAtAction(nameof(GetAll), new { id = table.Id }, table);
    }
}  