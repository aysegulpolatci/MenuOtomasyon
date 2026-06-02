namespace MenuOtomasyon.Api.Services;

public sealed class AiAnalysisOptions
{
    public const string SectionName = "Ai";

    /// <summary>Gemini | Groq | OpenAI | Ollama</summary>
    public string Provider { get; set; } = "Gemini";

    public string ApiKey { get; set; } = "";
    public string Model { get; set; } = "";
    public string BaseUrl { get; set; } = "";
}
