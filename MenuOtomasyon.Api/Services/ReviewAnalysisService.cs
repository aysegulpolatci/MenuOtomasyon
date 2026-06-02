using System.Net.Http.Headers;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.Extensions.Options;

namespace MenuOtomasyon.Api.Services;

public sealed record ReviewForAnalysis(
    int Id,
    int RestaurantScore,
    int ServiceScore,
    int FoodScore,
    string? Comment,
    string? TableName,
    DateTime CreatedAt
);

public sealed record ReviewAnalysisResult(
    string Summary,
    string OverallSentiment,
    IReadOnlyList<CategoryAnalysis> Categories,
    IReadOnlyList<string> Insights,
    IReadOnlyList<string> Recommendations,
    IReadOnlyList<ReviewTag> ReviewTags
);

public sealed record CategoryAnalysis(
    string Name,
    string Description,
    string Sentiment,
    int ReviewCount,
    IReadOnlyList<int> ReviewIds,
    IReadOnlyList<string> Keywords
);

public sealed record ReviewTag(
    int ReviewId,
    IReadOnlyList<string> Categories,
    string Sentiment,
    string BriefAnalysis
);

public interface IReviewAnalysisService
{
    bool IsConfigured { get; }
    string ProviderName { get; }
    string SetupHint { get; }
    Task<ReviewAnalysisResult> AnalyzeAsync(IReadOnlyList<ReviewForAnalysis> reviews, CancellationToken ct);
}

public sealed class ReviewAnalysisService : IReviewAnalysisService
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull
    };

    private const string SystemPrompt = """
        Sen bir restoran müşteri geri bildirimi analiz uzmanısın. Türkçe yanıt ver.
        Verilen değerlendirmeleri analiz et ve yalnızca geçerli JSON döndür.

        Kategoriler şunlardan seçilmeli (uygun olanları kullan):
        - Hizmet
        - Yemek Kalitesi
        - Ortam ve Ambiyans
        - Temizlik
        - Fiyat
        - Bekleme Süresi
        - Genel Deneyim

        Sentiment değerleri: positive, neutral, negative, mixed

        JSON şeması:
        {
          "summary": "2-4 cümlelik genel özet",
          "overallSentiment": "positive|neutral|negative|mixed",
          "categories": [
            {
              "name": "Kategori adı",
              "description": "Bu kategorideki yorumların özeti",
              "sentiment": "positive|neutral|negative|mixed",
              "reviewIds": [1, 2],
              "keywords": ["anahtar", "kelimeler"]
            }
          ],
          "insights": ["Önemli bulgu 1", "Önemli bulgu 2"],
          "recommendations": ["İyileştirme önerisi 1"],
          "reviewTags": [
            {
              "reviewId": 1,
              "categories": ["Hizmet", "Yemek Kalitesi"],
              "sentiment": "positive",
              "briefAnalysis": "Tek cümlelik yorum analizi"
            }
          ]
        }

        Kurallar:
        - Yorumu olmayan değerlendirmeler için puanlara göre kategori ve sentiment çıkar
        - Her değerlendirme için reviewTags içinde bir kayıt olmalı
        - categories içinde reviewCount alanı gönderme, reviewIds uzunluğunu kullan
        - Boş categories veya reviewTags döndürme
        """;

    private readonly HttpClient _http;
    private readonly AiAnalysisOptions _options;
    private readonly ILogger<ReviewAnalysisService> _logger;

    public ReviewAnalysisService(
        HttpClient http,
        IOptions<AiAnalysisOptions> options,
        ILogger<ReviewAnalysisService> logger)
    {
        _http = http;
        _options = options.Value;
        _logger = logger;
    }

    public string ProviderName => NormalizeProvider(_options.Provider);

    public bool IsConfigured => ProviderName switch
    {
        "Ollama" => true,
        _ => !string.IsNullOrWhiteSpace(_options.ApiKey)
    };

    public string SetupHint => ProviderName switch
    {
        "Gemini" => "Ücretsiz anahtar: aistudio.google.com → Get API key → appsettings.json içinde Ai:ApiKey alanına yapıştırın (AIza... veya AQ. ile başlar).",
        "Groq" => "Ücretsiz anahtar: console.groq.com → API Keys → appsettings.json içinde Ai:ApiKey alanına yapıştırın.",
        "Ollama" => "Tamamen ücretsiz: ollama.com adresinden Ollama kurun, terminalde 'ollama pull llama3.2' çalıştırın.",
        "OpenAI" => "OpenAI API anahtarını appsettings.json içinde Ai:ApiKey alanına ekleyin.",
        _ => "appsettings.json içinde Ai bölümünü yapılandırın."
    };

    public async Task<ReviewAnalysisResult> AnalyzeAsync(
        IReadOnlyList<ReviewForAnalysis> reviews,
        CancellationToken ct)
    {
        if (!IsConfigured)
            throw new InvalidOperationException(SetupHint);

        if (reviews.Count == 0)
            throw new InvalidOperationException("Analiz için en az bir değerlendirme gerekli.");

        if (ProviderName == "Gemini" && !LooksLikeGeminiApiKey(_options.ApiKey))
        {
            throw new InvalidOperationException(
                "Gemini API anahtarı geçersiz görünüyor. aistudio.google.com adresinden geçerli bir anahtar oluşturun (AIza... veya AQ. ile başlar).");
        }

        var userPrompt = BuildUserPrompt(reviews);
        var jsonContent = ProviderName switch
        {
            "Gemini" => await CallGeminiAsync(userPrompt, ct),
            "Groq" => await CallOpenAiCompatibleAsync(
                "https://api.groq.com/openai/v1/chat/completions",
                ResolveModel("llama-3.3-70b-versatile"),
                userPrompt,
                ct),
            "OpenAI" => await CallOpenAiCompatibleAsync(
                $"{ResolveBaseUrl("https://api.openai.com/v1")}/chat/completions",
                ResolveModel("gpt-4o-mini"),
                userPrompt,
                ct),
            "Ollama" => await CallOllamaAsync(userPrompt, ct),
            _ => throw new InvalidOperationException($"Desteklenmeyen sağlayıcı: {_options.Provider}")
        };

        return ParseAnalysisResult(jsonContent);
    }

    private string BuildUserPrompt(IReadOnlyList<ReviewForAnalysis> reviews)
    {
        var payload = reviews.Select(r => new
        {
            r.Id,
            r.RestaurantScore,
            r.ServiceScore,
            r.FoodScore,
            r.Comment,
            r.TableName,
            CreatedAt = r.CreatedAt.ToString("yyyy-MM-dd HH:mm")
        });

        return $"Değerlendirmeler:\n{JsonSerializer.Serialize(payload, JsonOptions)}";
    }

    private async Task<string> CallGeminiAsync(string userPrompt, CancellationToken ct)
    {
        var model = ResolveModel("gemini-2.5-flash");
        var baseUrl = ResolveBaseUrl("https://generativelanguage.googleapis.com/v1beta");
        var url = $"{baseUrl}/models/{model}:generateContent?key={Uri.EscapeDataString(_options.ApiKey)}";

        var requestBody = new
        {
            systemInstruction = new { parts = new[] { new { text = SystemPrompt } } },
            contents = new[]
            {
                new { role = "user", parts = new[] { new { text = userPrompt } } }
            },
            generationConfig = new
            {
                temperature = 0.3,
                responseMimeType = "application/json"
            }
        };

        var bodyJson = JsonSerializer.Serialize(requestBody, JsonOptions);

        return await SendAndExtractContentAsync(
            () => CreateJsonPostRequest(url, bodyJson),
            "Gemini",
            ct,
            doc => doc.RootElement
                .GetProperty("candidates")[0]
                .GetProperty("content")
                .GetProperty("parts")[0]
                .GetProperty("text")
                .GetString());
    }

    private async Task<string> CallOpenAiCompatibleAsync(
        string url,
        string model,
        string userPrompt,
        CancellationToken ct)
    {
        var requestBody = new
        {
            model,
            temperature = 0.3,
            response_format = new { type = "json_object" },
            messages = new object[]
            {
                new { role = "system", content = SystemPrompt },
                new { role = "user", content = userPrompt }
            }
        };

        var bodyJson = JsonSerializer.Serialize(requestBody, JsonOptions);

        return await SendAndExtractContentAsync(
            () =>
            {
                var request = CreateJsonPostRequest(url, bodyJson);
                request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", _options.ApiKey);
                return request;
            },
            ProviderName,
            ct,
            doc => doc.RootElement
                .GetProperty("choices")[0]
                .GetProperty("message")
                .GetProperty("content")
                .GetString());
    }

    private async Task<string> CallOllamaAsync(string userPrompt, CancellationToken ct)
    {
        var baseUrl = ResolveBaseUrl("http://localhost:11434");
        var url = $"{baseUrl}/api/chat";
        var model = ResolveModel("llama3.2");

        var requestBody = new
        {
            model,
            stream = false,
            format = "json",
            messages = new object[]
            {
                new { role = "system", content = SystemPrompt },
                new { role = "user", content = userPrompt }
            }
        };

        var bodyJson = JsonSerializer.Serialize(requestBody, JsonOptions);

        return await SendAndExtractContentAsync(
            () => CreateJsonPostRequest(url, bodyJson),
            "Ollama",
            ct,
            doc => doc.RootElement
                .GetProperty("message")
                .GetProperty("content")
                .GetString());
    }

    private static HttpRequestMessage CreateJsonPostRequest(string url, string bodyJson)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, url);
        request.Version = new Version(1, 1);
        request.VersionPolicy = HttpVersionPolicy.RequestVersionOrLower;
        request.Headers.TryAddWithoutValidation("User-Agent", "MenuOtomasyon/1.0");
        request.Content = new StringContent(bodyJson, Encoding.UTF8, "application/json");
        return request;
    }

    private async Task<string> SendAndExtractContentAsync(
        Func<HttpRequestMessage> createRequest,
        string providerLabel,
        CancellationToken ct,
        Func<JsonDocument, string?> extractContent)
    {
        const int maxAttempts = 3;
        Exception? lastError = null;

        for (var attempt = 1; attempt <= maxAttempts; attempt++)
        {
            try
            {
                using var request = createRequest();
                using var response = await _http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, ct);
                var responseText = await response.Content.ReadAsStringAsync(ct);

                if (!response.IsSuccessStatusCode)
                {
                    _logger.LogWarning("{Provider} API hatası: {Status} {Body}", providerLabel, response.StatusCode, responseText);
                    throw new InvalidOperationException(ParseApiErrorMessage(providerLabel, response.StatusCode, responseText));
                }

                using var doc = JsonDocument.Parse(responseText);
                var content = extractContent(doc);

                if (string.IsNullOrWhiteSpace(content))
                    throw new InvalidOperationException("Yapay zeka boş yanıt döndürdü.");

                return ExtractJson(content);
            }
            catch (Exception ex) when (IsTransientNetworkError(ex) && attempt < maxAttempts)
            {
                lastError = ex;
                _logger.LogWarning(ex, "{Provider} bağlantı hatası, yeniden deneniyor ({Attempt}/{Max})",
                    providerLabel, attempt, maxAttempts);
                await Task.Delay(TimeSpan.FromSeconds(attempt * 2), ct);
            }
            catch (InvalidOperationException)
            {
                throw;
            }
            catch (Exception ex)
            {
                lastError = ex;
                break;
            }
        }

        throw new InvalidOperationException(BuildNetworkErrorMessage(providerLabel, lastError));
    }

    private static string ParseApiErrorMessage(string providerLabel, System.Net.HttpStatusCode statusCode, string responseText)
    {
        var apiMessage = TryReadApiErrorMessage(responseText);

        if ((int)statusCode == 429)
        {
            return providerLabel == "Gemini"
                ? "Gemini ücretsiz kota sınırına ulaşıldı veya seçili model için kota yok. " +
                  "appsettings.json içinde Ai:Model değerini 'gemini-2.5-flash' veya 'gemini-2.0-flash-lite' yapın, birkaç dakika bekleyip tekrar deneyin."
                : "İstek kotası doldu. Bir süre bekleyip tekrar deneyin.";
        }

        if ((int)statusCode is 401 or 403)
            return $"API anahtarı geçersiz veya yetkisiz. Ai:ApiKey değerini kontrol edin.{FormatApiDetail(apiMessage)}";

        if ((int)statusCode == 404)
            return $"Seçili model bulunamadı. appsettings.json içinde Ai:Model değerini güncelleyin (ör. gemini-2.5-flash).{FormatApiDetail(apiMessage)}";

        if (providerLabel == "Ollama")
            return "Ollama'ya bağlanılamadı. Ollama uygulamasının açık olduğundan emin olun.";

        return $"Yapay zeka servisi hata döndürdü ({(int)statusCode}).{FormatApiDetail(apiMessage)}";
    }

    private static string? TryReadApiErrorMessage(string responseText)
    {
        try
        {
            using var doc = JsonDocument.Parse(responseText);
            if (doc.RootElement.TryGetProperty("error", out var error)
                && error.TryGetProperty("message", out var message))
            {
                return message.GetString();
            }
        }
        catch
        {
            // plain text response
        }

        return null;
    }

    private static string FormatApiDetail(string? apiMessage) =>
        string.IsNullOrWhiteSpace(apiMessage) ? "" : $" Detay: {apiMessage}";

    private static bool LooksLikeGeminiApiKey(string apiKey) =>
        apiKey.StartsWith("AIza", StringComparison.Ordinal)
        || apiKey.StartsWith("AQ.", StringComparison.Ordinal);

    private static bool IsTransientNetworkError(Exception ex)
    {
        for (var current = ex; current is not null; current = current.InnerException)
        {
            if (current is HttpRequestException or IOException or SocketException)
                return true;
        }

        return false;
    }

    private static string BuildNetworkErrorMessage(string providerLabel, Exception? error)
    {
        var baseMessage = providerLabel switch
        {
            "Gemini" =>
                "Google Gemini API'ye bağlanılamadı (SSL/ağ hatası). " +
                "İnternet bağlantınızı, antivirüs/firewall ayarlarını kontrol edin. " +
                "Sorun devam ederse appsettings.json içinde Ai:Provider değerini 'Ollama' yapın (tamamen yerel, internet gerektirmez).",
            "Groq" =>
                "Groq API'ye bağlanılamadı. İnternet bağlantınızı veya Ai:ApiKey değerini kontrol edin.",
            "Ollama" =>
                "Ollama'ya bağlanılamadı. Ollama uygulamasının açık olduğundan ve 'ollama pull llama3.2' komutunu çalıştırdığınızdan emin olun.",
            _ => "Yapay zeka servisine bağlanılamadı."
        };

        if (error is null)
            return baseMessage;

        return $"{baseMessage} Teknik detay: {error.Message}";
    }

    private ReviewAnalysisResult ParseAnalysisResult(string jsonContent)
    {
        var parsed = JsonSerializer.Deserialize<AiAnalysisPayload>(jsonContent, JsonOptions)
            ?? throw new InvalidOperationException("Yapay zeka yanıtı işlenemedi.");

        return new ReviewAnalysisResult(
            Summary: parsed.Summary ?? "",
            OverallSentiment: parsed.OverallSentiment ?? "mixed",
            Categories: parsed.Categories?.Select(c => new CategoryAnalysis(
                Name: c.Name ?? "Genel",
                Description: c.Description ?? "",
                Sentiment: c.Sentiment ?? "mixed",
                ReviewCount: c.ReviewIds?.Count ?? 0,
                ReviewIds: c.ReviewIds ?? [],
                Keywords: c.Keywords ?? []
            )).ToList() ?? [],
            Insights: parsed.Insights ?? [],
            Recommendations: parsed.Recommendations ?? [],
            ReviewTags: parsed.ReviewTags?.Select(t => new ReviewTag(
                ReviewId: t.ReviewId,
                Categories: t.Categories ?? [],
                Sentiment: t.Sentiment ?? "mixed",
                BriefAnalysis: t.BriefAnalysis ?? ""
            )).ToList() ?? []
        );
    }

    private string ResolveModel(string fallback) =>
        string.IsNullOrWhiteSpace(_options.Model) ? fallback : _options.Model.Trim();

    private string ResolveBaseUrl(string fallback) =>
        string.IsNullOrWhiteSpace(_options.BaseUrl) ? fallback : _options.BaseUrl.Trim().TrimEnd('/');

    private static string NormalizeProvider(string? provider)
    {
        var value = (provider ?? "Gemini").Trim();
        return value.ToLowerInvariant() switch
        {
            "gemini" or "google" => "Gemini",
            "groq" => "Groq",
            "openai" => "OpenAI",
            "ollama" or "local" => "Ollama",
            _ => value
        };
    }

    private static string ExtractJson(string content)
    {
        content = content.Trim();
        if (!content.StartsWith("```", StringComparison.Ordinal)) return content;

        var start = content.IndexOf('\n') + 1;
        var end = content.LastIndexOf("```", StringComparison.Ordinal);
        return end > start ? content[start..end].Trim() : content;
    }

    private sealed class AiAnalysisPayload
    {
        public string? Summary { get; set; }
        public string? OverallSentiment { get; set; }
        public List<AiCategory>? Categories { get; set; }
        public List<string>? Insights { get; set; }
        public List<string>? Recommendations { get; set; }
        public List<AiReviewTag>? ReviewTags { get; set; }
    }

    private sealed class AiCategory
    {
        public string? Name { get; set; }
        public string? Description { get; set; }
        public string? Sentiment { get; set; }
        public List<int>? ReviewIds { get; set; }
        public List<string>? Keywords { get; set; }
    }

    private sealed class AiReviewTag
    {
        public int ReviewId { get; set; }
        public List<string>? Categories { get; set; }
        public string? Sentiment { get; set; }
        public string? BriefAnalysis { get; set; }
    }
}
