namespace MenuOtomasyon.Api.Models;

public class Table
{
    public int Id { get; set; }
    public string Name { get; set; } = null!;

    public string Token { get; set; } = null!;

    public ICollection<Order> Orders { get; set; } = new List<Order>();
}

