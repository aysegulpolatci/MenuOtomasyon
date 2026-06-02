using System.Net;
using System.Net.Security;
using System.Security.Authentication;
using Microsoft.EntityFrameworkCore;
using Microsoft.AspNetCore.Http.Features;
using MenuOtomasyon.Api.Data;
using MenuOtomasyon.Api.Services;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddOpenApi();
builder.Services.AddControllers();
builder.Services.Configure<AiAnalysisOptions>(
    builder.Configuration.GetSection(AiAnalysisOptions.SectionName));
builder.Services.AddHttpClient<IReviewAnalysisService, ReviewAnalysisService>(client =>
{
    client.Timeout = TimeSpan.FromSeconds(120);
    client.DefaultRequestVersion = HttpVersion.Version11;
    client.DefaultVersionPolicy = HttpVersionPolicy.RequestVersionOrLower;
})
.ConfigurePrimaryHttpMessageHandler(() => new SocketsHttpHandler
{
    AutomaticDecompression = DecompressionMethods.All,
    PooledConnectionLifetime = TimeSpan.FromMinutes(5),
    ConnectTimeout = TimeSpan.FromSeconds(30),
    SslOptions = new SslClientAuthenticationOptions
    {
        EnabledSslProtocols = SslProtocols.Tls12 | SslProtocols.Tls13
    }
});
builder.Services.Configure<FormOptions>(options =>
{
    options.MultipartBodyLengthLimit = 5 * 1024 * 1024;
});

var connectionString = builder.Configuration.GetConnectionString("DefaultConnection");
builder.Services.AddDbContext<MenuContext>(options =>
    options.UseSqlite(connectionString));
builder.Services.AddHostedService<DailyOrderCleanupService>();

var app = builder.Build();

var uploadsPath = Path.Combine(app.Environment.WebRootPath, "uploads", "menu-items");
Directory.CreateDirectory(uploadsPath);

using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<MenuContext>();
    db.Database.Migrate();
    DbSeeder.Seed(db, app.Environment.WebRootPath);
}

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
}

app.UseDefaultFiles();
app.UseStaticFiles();

app.UseHttpsRedirection();

app.MapControllers();

app.Run();