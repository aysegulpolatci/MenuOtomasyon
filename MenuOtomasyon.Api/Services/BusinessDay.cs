namespace MenuOtomasyon.Api.Services;

public static class BusinessDay
{
    public static DateTime TodayStart => DateTime.Today;

    public static DateTime TomorrowStart => DateTime.Today.AddDays(1);

    public static bool IsToday(DateTime value) =>
        value >= TodayStart && value < TomorrowStart;
}
