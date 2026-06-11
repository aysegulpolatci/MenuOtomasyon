# Menü Otomasyon

Restoran ve kafeler için geliştirilmiş, web tabanlı dijital menü ve sipariş yönetim sistemi. Müşteriler masadaki QR kodu okutarak menüyü görüntüler ve sipariş verir; işletme personeli yönetim panelinden menü, sipariş ve değerlendirmeleri takip eder.

## Özellikler

- **QR kod ile masa erişimi** — Her masaya özel token; müşteri `menu.html` üzerinden doğrudan menüye ulaşır
- **Dijital menü ve sepet** — Kategori / alt kategori yapısı, ürün görselleri, filtreleme ve sipariş oluşturma
- **Yönetim paneli** — Menü, kategori, masa ve sipariş yönetimi; sipariş durumu güncelleme
- **QR kod üretimi** — Masalar için yazdırılabilir QR kod listesi
- **Müşteri değerlendirmeleri** — Restoran, servis ve yemek puanları ile yorum toplama
- **Yapay zeka destekli yorum analizi** — Google Gemini API ile özet, duygu analizi ve öneriler
- **Otomatik sipariş temizliği** — Gün sonunda eski sipariş kayıtlarını arka planda temizleyen servis
- **Örnek veri** — İlk çalıştırmada veritabanı migrate edilir ve örnek menü verisi yüklenir

## Teknoloji Yığını

| Alan | Teknoloji |
|------|-----------|
| Backend | ASP.NET Core 9.0 (C#) |
| ORM | Entity Framework Core 9.0 |
| Veritabanı | SQLite |
| Frontend | HTML5, CSS3, Vanilla JavaScript |
| API | REST (JSON) |
| Yapay zeka | Google Gemini API (Groq, OpenAI, Ollama da desteklenir) |
| Dosya depolama | Yerel dosya sistemi (`wwwroot/uploads`) |

## Gereksinimler

- [.NET 9 SDK](https://dotnet.microsoft.com/download/dotnet/9.0)
- (İsteğe bağlı) [Google Gemini API](https://aistudio.google.com/apikey) anahtarı — yorum analizi için

## Kurulum

Depoyu klonlayın ve API projesine geçin:

```bash
git clone https://github.com/aysegulpolatci/MenuOtomasyon.git
cd MenuOtomasyon/MenuOtomasyon.Api
```

Geliştirme ortamı ayarlarını oluşturun (API anahtarı gibi hassas bilgiler için):

```bash
# Windows (PowerShell)
Copy-Item appsettings.Development.example.json appsettings.Development.json

# Linux / macOS
cp appsettings.Development.example.json appsettings.Development.json
```

`appsettings.Development.json` dosyasında `Ai.ApiKey` alanına Gemini API anahtarınızı yazın. Yorum analizi kullanmayacaksanız bu adımı atlayabilirsiniz; diğer özellikler API anahtarı olmadan da çalışır.

Uygulamayı başlatın:

```bash
dotnet run
```

Varsayılan adresler:

| Ortam | URL |
|-------|-----|
| HTTP | http://localhost:5103 |
| HTTPS | https://localhost:7219 |

İlk çalıştırmada EF Core migration'ları otomatik uygulanır ve `menuotomasyon.db` SQLite dosyası oluşturulur.

## Kullanım

Uygulama çalışırken aşağıdaki sayfalara tarayıcıdan erişebilirsiniz:

| Sayfa | Adres | Açıklama |
|-------|-------|----------|
| Yönetim paneli | `/index.html` | Menü, sipariş, masa ve değerlendirme yönetimi |
| Dijital menü | `/menu.html?t={masa-token}` | Müşteri menü ve sipariş ekranı |
| QR kodlar | `/qr.html` | Masalar için QR kod listesi |

**Örnek akış**

1. Yönetim panelinden masaları ve menü ürünlerini düzenleyin.
2. `qr.html` sayfasından masaların QR kodlarını yazdırın veya paylaşın.
3. Müşteri QR kodu okutunca dijital menü açılır; sipariş verildiğinde panelde görünür.
4. Personel sipariş durumunu günceller (Beklemede, Hazırlanıyor, Tamamlandı vb.).
5. Müşteri değerlendirme bırakır; panelden AI analizi çalıştırılabilir.

## Yapılandırma

### Veritabanı

`appsettings.json` içindeki bağlantı dizesi:

```json
"ConnectionStrings": {
  "DefaultConnection": "Data Source=menuotomasyon.db"
}
```

### Yapay zeka (yorum analizi)

`appsettings.Development.json` veya `appsettings.json` içindeki `Ai` bölümü:

```json
"Ai": {
  "Provider": "Gemini",
  "ApiKey": "BURAYA_API_ANAHTARINIZ",
  "Model": "gemini-2.5-flash",
  "BaseUrl": ""
}
```

Desteklenen sağlayıcılar: `Gemini`, `Groq`, `OpenAI`, `Ollama`. `appsettings.Development.json` dosyası `.gitignore` içinde olduğundan API anahtarınız repoya gönderilmez.

## API Özeti

| Controller | Temel endpoint'ler | Görev |
|------------|-------------------|-------|
| `CategoriesController` | `/api/categories` | Kategori CRUD |
| `SubCategoriesController` | `/api/subcategories` | Alt kategori CRUD |
| `TablesController` | `/api/tables`, `/api/tables/resolve`, `/api/tables/qr` | Masa yönetimi, token çözümleme, QR listesi |
| `OrdersController` | `/api/orders` | Sipariş oluşturma, listeleme, durum güncelleme |
| `ReviewsController` | `/api/reviews`, `/api/reviews/analyze` | Değerlendirmeler ve AI analizi |

Geliştirme ortamında OpenAPI şeması `/openapi/v1.json` adresinde sunulur.

## Proje Yapısı

```
MenüOtomasyon/
├── MenuOtomasyon.sln
├── docs/
│   └── SISTEM_MIMARISI.md      # Detaylı mimari dokümantasyonu
└── MenuOtomasyon.Api/
    ├── Program.cs               # Uygulama giriş noktası
    ├── Controllers/               # REST API denetleyicileri
    ├── Models/                    # Veri modelleri (entity)
    ├── Data/                      # DbContext, seeder
    ├── Services/                  # AI analizi, arka plan görevleri
    ├── Migrations/                # Veritabanı şema geçişleri
    └── wwwroot/                   # Statik web arayüzleri
        ├── index.html             # Yönetim paneli
        ├── menu.html              # Müşteri menüsü
        ├── qr.html                # QR kod sayfası
        └── uploads/menu-items/    # Ürün görselleri
```

Detaylı mimari diyagramlar, veri modeli ve iş akışları için [docs/SISTEM_MIMARISI.md](docs/SISTEM_MIMARISI.md) dosyasına bakın.

## Geliştirme

```bash
# Projeyi derle
dotnet build

# HTTPS profili ile çalıştır
dotnet run --launch-profile https

# Yeni migration ekle (şema değişikliği sonrası)
dotnet ef migrations add MigrationAdi --project MenuOtomasyon.Api
```

## Katkıda Bulunma

1. Bu depoyu fork edin
2. Özellik dalı oluşturun (`git checkout -b ozellik/yeni-ozellik`)
3. Değişikliklerinizi commit edin
4. Dalınızı push edip Pull Request açın

## Lisans

Bu proje için henüz bir lisans dosyası tanımlanmamıştır. Kullanım koşullarını proje sahibiyle netleştirmeniz önerilir.
