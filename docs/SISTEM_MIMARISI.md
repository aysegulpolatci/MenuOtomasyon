# Menü Otomasyon — Sistem Mimarisi

## 1. Genel Bakış

**Menü Otomasyon**, restoran ve kafeler için geliştirilmiş web tabanlı bir dijital menü ve sipariş yönetim sistemidir. Müşteriler masadaki QR kodu okutarak menüyü görüntüler ve sipariş verir; işletme personeli ise yönetim panelinden menü, sipariş ve değerlendirmeleri takip eder.

Sistem **tek sunuculu (monolitik)** bir mimariye sahiptir: ASP.NET Core backend hem REST API hem de statik web arayüzlerini aynı uygulama içinde sunar.

---

## 2. Yüksek Seviye Sistem Mimarisi

```mermaid
flowchart TB
    subgraph Kullanicilar["Kullanıcılar"]
        Musteri["Müşteri<br/>(QR ile masa erişimi)"]
        Personel["İşletme Personeli<br/>(Yönetim paneli)"]
    end

    subgraph Istemci["İstemci Katmanı (wwwroot)"]
        MenuUI["menu.html / menu.js<br/>Dijital Menü & Sipariş"]
        AdminUI["index.html / admin.js<br/>Yönetim Paneli"]
        QrUI["qr.html / qr.js<br/>QR Kod Üretimi"]
    end

    subgraph Sunucu["Sunucu Katmanı (MenuOtomasyon.Api)"]
        API["REST API Controllers"]
        Svc["Servisler"]
        BG["Arka Plan Görevi<br/>DailyOrderCleanupService"]
    end

    subgraph Veri["Veri Katmanı"]
        EF["Entity Framework Core<br/>MenuContext"]
        DB[("SQLite<br/>menuotomasyon.db")]
        Dosya["Statik Dosyalar<br/>uploads/menu-items/"]
    end

    subgraph Dis["Dış Servis"]
        AI["Google Gemini API<br/>Yorum Analizi"]
    end

    Musteri --> MenuUI
    Personel --> AdminUI
    Personel --> QrUI

    MenuUI -->|HTTP / JSON| API
    AdminUI -->|HTTP / JSON| API
    QrUI -->|HTTP / JSON| API

    API --> Svc
    API --> EF
    Svc --> EF
    Svc --> AI
    BG --> EF
    EF --> DB
    API --> Dosya
```

---

## 3. Katmanlı Mimari

| Katman | Bileşenler | Sorumluluk |
|--------|-----------|------------|
| **Sunum (Presentation)** | `menu.html`, `index.html`, `qr.html` ve ilgili JS/CSS dosyaları | Kullanıcı arayüzü, API çağrıları |
| **Uygulama (Application)** | `Controllers/`, `Services/` | İş kuralları, HTTP istek yönetimi, AI analizi |
| **Veri Erişim (Data Access)** | `Data/MenuContext`, EF Core Migrations | Veritabanı işlemleri, şema yönetimi |
| **Veri (Data)** | SQLite veritabanı, görsel dosyaları | Kalıcı veri saklama |

```mermaid
flowchart LR
    subgraph Sunum
        UI["Web Arayüzleri"]
    end
    subgraph Uygulama
        C["Controllers"]
        S["Services"]
    end
    subgraph VeriErisim
        MC["MenuContext"]
    end
    subgraph Veri
        SQL[("SQLite")]
    end

    UI -->|REST API| C
    C --> S
    C --> MC
    S --> MC
    MC --> SQL
```

---

## 4. Backend Bileşenleri

### 4.1 API Denetleyicileri (Controllers)

| Controller | Temel Endpoint'ler | Görev |
|------------|-------------------|-------|
| `CategoriesController` | `/api/categories` | Kategori CRUD |
| `SubCategoriesController` | `/api/subcategories` | Alt kategori CRUD |
| `TablesController` | `/api/tables` | Masa yönetimi, QR token çözümleme |
| `OrdersController` | `/api/orders` | Sipariş oluşturma, listeleme, durum güncelleme |
| `ReviewsController` | `/api/reviews` | Müşteri değerlendirmeleri, AI analiz |

### 4.2 Servisler

| Servis | Görev |
|--------|-------|
| `ReviewAnalysisService` | Müşteri yorumlarını Google Gemini API ile analiz eder |
| `DailyOrderCleanupService` | Her gün eski sipariş kayıtlarını otomatik temizler |
| `DbSeeder` | Uygulama başlangıcında örnek veri yükler |

---

## 5. Veri Modeli

```mermaid
erDiagram
    Category ||--o{ SubCategory : "içerir"
    SubCategory ||--o{ MenuItem : "içerir"
    Table ||--o{ Order : "alıyor"
    Order ||--o{ OrderItem : "içerir"
    MenuItem ||--o{ OrderItem : "sipariş edilir"
    Table ||--o{ Review : "yazar"

    Category {
        int Id
        string Name
    }
    SubCategory {
        int Id
        string Name
        int CategoryId
    }
    MenuItem {
        int Id
        string Name
        decimal Price
        string ImageUrl
        bool IsActive
    }
    Table {
        int Id
        string Name
        string Token
    }
    Order {
        int Id
        string Status
        decimal TotalPrice
        datetime CreatedAt
    }
    OrderItem {
        int Id
        int Quantity
        decimal UnitPrice
    }
    Review {
        int Id
        int RestaurantScore
        int ServiceScore
        int FoodScore
        string Comment
    }
```

---

## 6. Temel İş Akışları

### 6.1 Müşteri Sipariş Akışı

```mermaid
sequenceDiagram
  participant M as Müşteri
  participant QR as QR Kod
  participant Menu as Dijital Menü
  participant API as REST API
  participant DB as SQLite

  M->>QR: Masadaki QR kodu okutur
  QR->>Menu: menu.html?token=...
  Menu->>API: GET /api/tables/resolve
  API->>DB: Token ile masa doğrula
  DB-->>API: Masa bilgisi
  API-->>Menu: Masa onayı
  Menu->>API: GET /api/categories, /api/menuitems
  API-->>Menu: Menü verileri
  M->>Menu: Ürün seçer, sipariş verir
  Menu->>API: POST /api/orders
  API->>DB: Sipariş kaydet
  DB-->>API: Onay
  API-->>Menu: Sipariş numarası
```

### 6.2 Yönetim Paneli Akışı

```mermaid
sequenceDiagram
  participant P as Personel
  participant Admin as Yönetim Paneli
  participant API as REST API
  participant DB as SQLite
  participant AI as Gemini API

  P->>Admin: index.html açar
  Admin->>API: GET /api/orders
  API->>DB: Aktif siparişleri getir
  DB-->>Admin: Sipariş listesi
  P->>Admin: Sipariş durumunu günceller
  Admin->>API: PUT /api/orders/{id}/status
  API->>DB: Durum güncelle
  P->>Admin: Yorum analizi ister
  Admin->>API: POST /api/reviews/analyze
  API->>AI: Yorumları gönder
  AI-->>API: Analiz sonucu
  API-->>Admin: Özet ve öneriler
```

---

## 7. Teknoloji Yığını

| Alan | Teknoloji |
|------|-----------|
| Backend | ASP.NET Core 9.0 (C#) |
| ORM | Entity Framework Core 9.0 |
| Veritabanı | SQLite |
| Frontend | HTML5, CSS3, Vanilla JavaScript |
| API | REST (JSON) |
| Yapay Zeka | Google Gemini API |
| Dosya Depolama | Yerel dosya sistemi (`wwwroot/uploads`) |

---

## 8. Proje Dizin Yapısı

```
MenüOtomasyon/
├── MenuOtomasyon.sln              # Visual Studio çözüm dosyası
└── MenuOtomasyon.Api/
    ├── Program.cs                 # Uygulama giriş noktası
    ├── Controllers/               # REST API denetleyicileri
    ├── Models/                    # Veri modelleri (entity)
    ├── Data/                      # DbContext, seeder
    ├── Services/                  # İş mantığı servisleri
    ├── Migrations/                # Veritabanı şema geçişleri
    └── wwwroot/                   # Statik web dosyaları
        ├── index.html             # Yönetim paneli
        ├── menu.html              # Müşteri menüsü
        ├── qr.html                # QR kod sayfası
        └── uploads/menu-items/    # Ürün görselleri
```

---

## 9. Özet

Menü Otomasyon sistemi, **istemci–sunucu mimarisi** üzerine kurulmuş, **üç katmanlı (sunum / uygulama / veri)** bir web uygulamasıdır. Tek bir ASP.NET Core projesi hem API hem arayüzü barındırır; SQLite ile hafif ve taşınabilir bir veri katmanı sunar. QR kod tabanlı masa erişimi, gerçek zamanlı sipariş takibi ve yapay zeka destekli yorum analizi sistemin temel işlevlerini oluşturur.
