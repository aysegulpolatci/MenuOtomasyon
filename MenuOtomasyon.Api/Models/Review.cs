namespace MenuOtomasyon.Api.Models;

public class Review
{
    public int Id { get; set; }

    public int RestaurantScore { get; set; }

    public int ServiceScore { get; set; }

    public int FoodScore { get; set; }

    public string? Comment { get; set; }

    public int? TableId { get; set; }

    public DateTime CreatedAt { get; set; }

    public Table? Table { get; set; }
}
