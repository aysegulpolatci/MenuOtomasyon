using MenuOtomasyon.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace MenuOtomasyon.Api.Services;

public sealed class DailyOrderCleanupService : BackgroundService
{
    private readonly IServiceScopeFactory _scopeFactory;
    private readonly ILogger<DailyOrderCleanupService> _logger;

    public DailyOrderCleanupService(
        IServiceScopeFactory scopeFactory,
        ILogger<DailyOrderCleanupService> logger)
    {
        _scopeFactory = scopeFactory;
        _logger = logger;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        await CleanupOldOrdersAsync(stoppingToken);

        while (!stoppingToken.IsCancellationRequested)
        {
            var delay = BusinessDay.TomorrowStart - DateTime.Now;
            if (delay < TimeSpan.FromSeconds(1))
                delay = TimeSpan.FromSeconds(1);

            try
            {
                await Task.Delay(delay, stoppingToken);
            }
            catch (OperationCanceledException)
            {
                break;
            }

            await CleanupOldOrdersAsync(stoppingToken);
        }
    }

    private async Task CleanupOldOrdersAsync(CancellationToken ct)
    {
        using var scope = _scopeFactory.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<MenuContext>();

        var todayStart = BusinessDay.TodayStart;
        var oldOrders = await db.Orders
            .Where(o => o.CreatedAt < todayStart)
            .ToListAsync(ct);

        if (oldOrders.Count == 0)
            return;

        db.Orders.RemoveRange(oldOrders);
        await db.SaveChangesAsync(ct);

        _logger.LogInformation(
            "Gün sonu temizliği: {Count} sipariş silindi (tarih < {Date:yyyy-MM-dd}).",
            oldOrders.Count,
            todayStart);
    }
}
