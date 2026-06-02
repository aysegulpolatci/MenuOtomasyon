namespace MenuOtomasyon.Api.Models;

public class Category
{
    public int Id { get; set; }
    public string Name { get; set; } = null!;

    public ICollection<MenuItem> MenuItems { get; set; } = new List<MenuItem>();
    public ICollection<SubCategory> SubCategories { get; set; } = new List<SubCategory>();
}

