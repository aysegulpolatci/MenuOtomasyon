namespace MenuOtomasyon.Api.Models;

public class Order
{
    public int Id { get; set; }

    public int TableId { get; set; }

    public string Status { get; set; } = "Beklemede";

    public DateTime CreatedAt { get; set; } = DateTime.Now;

    public DateTime? UpdatedAt { get; set; }

    public string? CustomerName { get; set; }

    public string? Note { get; set; }

    public decimal TotalPrice { get; set; }

    public Table? Table { get; set; }

    public ICollection<OrderItem> OrderItems { get; set; } = new List<OrderItem>();
}