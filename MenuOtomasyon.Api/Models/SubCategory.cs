namespace MenuOtomasyon.Api.Models;

public class SubCategory
{
    public int Id { get; set; }

    public string Name { get; set; } = null!;

    public int CategoryId { get; set; }

    public Category? Category { get; set; }

    public ICollection<MenuItem> MenuItems { get; set; } = new List<MenuItem>();
}