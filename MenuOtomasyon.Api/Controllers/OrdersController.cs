using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using MenuOtomasyon.Api.Data;
using MenuOtomasyon.Api.Models;
using MenuOtomasyon.Api.Services;

namespace MenuOtomasyon.Api.Controllers;

[ApiController]
[Route("api/[controller]")]
public class OrdersController : ControllerBase
{
    private readonly MenuContext _db;

    public OrdersController(MenuContext db)
    {
        _db = db;
    }

    public sealed record CreateOrderItemRequest(
        int MenuItemId,
        int Quantity
    );

    public sealed record CreateOrderRequest(
        int TableId,
        string? CustomerName,
        string? Note,
        List<CreateOrderItemRequest> Items
    );

    public sealed record UpdateOrderStatusRequest(
        string Status
    );

    [HttpPost]
    public async Task<ActionResult> Create([FromBody] CreateOrderRequest request, CancellationToken ct)
    {
        if (request.TableId <= 0)
            return BadRequest("Geçerli bir masa seçmelisiniz.");

        if (request.Items is null || request.Items.Count == 0)
            return BadRequest("Sipariş en az bir ürün içermelidir.");

        var table = await _db.Tables
            .FirstOrDefaultAsync(t => t.Id == request.TableId, ct);

        if (table is null)
            return BadRequest("Seçilen masa bulunamadı.");

        var menuItemIds = request.Items
            .Select(i => i.MenuItemId)
            .Distinct()
            .ToList();

        var menuItems = await _db.MenuItems
            .Where(m => menuItemIds.Contains(m.Id) && m.IsActive)
            .ToListAsync(ct);

        if (menuItems.Count != menuItemIds.Count)
            return BadRequest("Sepette geçersiz veya pasif ürün var.");

        foreach (var item in request.Items)
        {
            if (item.Quantity <= 0)
                return BadRequest("Ürün adedi 1 veya daha büyük olmalıdır.");
        }

        var todayStart = BusinessDay.TodayStart;
        var tomorrowStart = BusinessDay.TomorrowStart;

        var existingOrder = await _db.Orders
            .Include(o => o.OrderItems)
            .Where(o => o.TableId == request.TableId)
            .Where(o => o.CreatedAt >= todayStart && o.CreatedAt < tomorrowStart)
            .Where(o => o.Status != "Tamamlandı" && o.Status != "İptal")
            .OrderBy(o => o.CreatedAt)
            .FirstOrDefaultAsync(ct);

        if (existingOrder is not null)
        {
            var duplicateOrders = await _db.Orders
                .Include(o => o.OrderItems)
                .Where(o => o.TableId == request.TableId)
                .Where(o => o.CreatedAt >= todayStart && o.CreatedAt < tomorrowStart)
                .Where(o => o.Id != existingOrder.Id)
                .Where(o => o.Status != "Tamamlandı" && o.Status != "İptal")
                .ToListAsync(ct);

            foreach (var duplicate in duplicateOrders)
            {
                MergeExistingOrderItems(existingOrder, duplicate);
                _db.Orders.Remove(duplicate);
            }

            AppendItemsToOrder(existingOrder, request, menuItems);
            existingOrder.UpdatedAt = DateTime.Now;
            existingOrder.Status = "Beklemede";

            if (!string.IsNullOrWhiteSpace(request.CustomerName))
            {
                existingOrder.CustomerName = request.CustomerName.Trim();
            }

            await _db.SaveChangesAsync(ct);

            return Ok(new
            {
                existingOrder.Id,
                existingOrder.TableId,
                existingOrder.CustomerName,
                existingOrder.Note,
                existingOrder.Status,
                existingOrder.CreatedAt,
                existingOrder.UpdatedAt,
                existingOrder.TotalPrice,
                Merged = true
            });
        }

        var order = new Order
        {
            TableId = request.TableId,
            CustomerName = string.IsNullOrWhiteSpace(request.CustomerName)
                ? null
                : request.CustomerName.Trim(),
            Note = string.IsNullOrWhiteSpace(request.Note)
                ? null
                : request.Note.Trim(),
            Status = "Beklemede",
            CreatedAt = DateTime.Now
        };

        AppendItemsToOrder(order, request, menuItems);

        _db.Orders.Add(order);
        await _db.SaveChangesAsync(ct);

        return CreatedAtAction(nameof(GetById), new { id = order.Id }, new
        {
            order.Id,
            order.TableId,
            order.CustomerName,
            order.Note,
            order.Status,
            order.CreatedAt,
            order.UpdatedAt,
            order.TotalPrice,
            Merged = false
        });
    }

    private static void AppendItemsToOrder(
        Order order,
        CreateOrderRequest request,
        List<MenuItem> menuItems)
    {
        foreach (var requestItem in request.Items)
        {
            var menuItem = menuItems.First(m => m.Id == requestItem.MenuItemId);
            var existingLine = order.OrderItems
                .FirstOrDefault(oi => oi.MenuItemId == requestItem.MenuItemId);

            if (existingLine is not null)
            {
                existingLine.Quantity += requestItem.Quantity;
            }
            else
            {
                order.OrderItems.Add(new OrderItem
                {
                    MenuItemId = menuItem.Id,
                    Quantity = requestItem.Quantity,
                    UnitPrice = menuItem.Price
                });
            }
        }

        order.TotalPrice = order.OrderItems.Sum(oi => oi.UnitPrice * oi.Quantity);

        if (!string.IsNullOrWhiteSpace(request.Note))
        {
            var newNote = request.Note.Trim();
            if (string.IsNullOrWhiteSpace(order.Note))
            {
                order.Note = newNote;
            }
            else if (!order.Note.Contains(newNote, StringComparison.Ordinal))
            {
                order.Note = $"{order.Note}\n{newNote}";
            }
        }
    }

    private static void MergeExistingOrderItems(Order target, Order source)
    {
        foreach (var sourceItem in source.OrderItems)
        {
            var existingLine = target.OrderItems
                .FirstOrDefault(oi => oi.MenuItemId == sourceItem.MenuItemId);

            if (existingLine is not null)
            {
                existingLine.Quantity += sourceItem.Quantity;
            }
            else
            {
                target.OrderItems.Add(new OrderItem
                {
                    MenuItemId = sourceItem.MenuItemId,
                    Quantity = sourceItem.Quantity,
                    UnitPrice = sourceItem.UnitPrice
                });
            }
        }

        if (!string.IsNullOrWhiteSpace(source.Note))
        {
            var sourceNote = source.Note.Trim();
            if (string.IsNullOrWhiteSpace(target.Note))
            {
                target.Note = sourceNote;
            }
            else if (!target.Note.Contains(sourceNote, StringComparison.Ordinal))
            {
                target.Note = $"{target.Note}\n{sourceNote}";
            }
        }

        target.TotalPrice = target.OrderItems.Sum(oi => oi.UnitPrice * oi.Quantity);
    }

    [HttpGet]
    public async Task<ActionResult> GetAll(CancellationToken ct)
    {
        var todayStart = BusinessDay.TodayStart;
        var tomorrowStart = BusinessDay.TomorrowStart;

        var orders = await _db.Orders
            .AsNoTracking()
            .Include(o => o.Table)
            .Include(o => o.OrderItems)
                .ThenInclude(oi => oi.MenuItem)
            .Where(o => o.CreatedAt >= todayStart && o.CreatedAt < tomorrowStart)
            .OrderByDescending(o => o.CreatedAt)
            .Select(o => new
            {
                o.Id,
                o.TableId,
                TableName = o.Table != null ? o.Table.Name : null,
                o.CustomerName,
                o.Note,
                o.Status,
                o.CreatedAt,
                o.UpdatedAt,
                o.TotalPrice,
                Items = o.OrderItems.Select(oi => new
                {
                    oi.Id,
                    oi.MenuItemId,
                    MenuItemName = oi.MenuItem != null ? oi.MenuItem.Name : null,
                    oi.Quantity,
                    oi.UnitPrice,
                    LineTotal = oi.UnitPrice * oi.Quantity
                })
            })
            .ToListAsync(ct);

        return Ok(orders);
    }

    [HttpGet("{id:int}")]
    public async Task<ActionResult> GetById([FromRoute] int id, CancellationToken ct)
    {
        var order = await _db.Orders
            .AsNoTracking()
            .Include(o => o.Table)
            .Include(o => o.OrderItems)
                .ThenInclude(oi => oi.MenuItem)
            .Where(o => o.Id == id)
            .Select(o => new
            {
                o.Id,
                o.TableId,
                TableName = o.Table != null ? o.Table.Name : null,
                o.CustomerName,
                o.Note,
                o.Status,
                o.CreatedAt,
                o.UpdatedAt,
                o.TotalPrice,
                Items = o.OrderItems.Select(oi => new
                {
                    oi.Id,
                    oi.MenuItemId,
                    MenuItemName = oi.MenuItem != null ? oi.MenuItem.Name : null,
                    oi.Quantity,
                    oi.UnitPrice,
                    LineTotal = oi.UnitPrice * oi.Quantity
                })
            })
            .FirstOrDefaultAsync(ct);

        if (order is null)
            return NotFound();

        return Ok(order);
    }

    [HttpPut("{id:int}/status")]
    public async Task<IActionResult> UpdateStatus(
        [FromRoute] int id,
        [FromBody] UpdateOrderStatusRequest request,
        CancellationToken ct)
    {
        var order = await _db.Orders.FirstOrDefaultAsync(o => o.Id == id, ct);
        if (order is null)
            return NotFound();

        var status = (request.Status ?? string.Empty).Trim();
        if (string.IsNullOrWhiteSpace(status))
            return BadRequest("Status gerekli.");

        order.Status = status;

        if (status is "Hazırlanıyor" or "Tamamlandı" or "İptal")
        {
            order.UpdatedAt = null;
        }

        await _db.SaveChangesAsync(ct);

        return NoContent();
    }
}