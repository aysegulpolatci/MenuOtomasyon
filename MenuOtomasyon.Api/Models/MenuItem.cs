namespace MenuOtomasyon.Api.Models;

public class MenuItem
{
    public int Id { get; set; }

    public int SubCategoryId { get; set; }

    public string Name { get; set; } = null!;

    public string? Description { get; set; }

    public decimal Price { get; set; }

    public bool IsActive { get; set; } = true;

    public string? ImageUrl { get; set; }

    public SubCategory? SubCategory { get; set; }
}