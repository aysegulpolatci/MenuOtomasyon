using MenuOtomasyon.Api.Models;

namespace MenuOtomasyon.Api.Data;

public static class DbSeeder
{
    public static void Seed(MenuContext db, string webRootPath)
    {
        if (!db.Categories.Any())
        {
            var icecekler = new Category { Name = "İçecekler" };
            var yemekler = new Category { Name = "Yemekler" };
            var tatlilar = new Category { Name = "Tatlılar" };

            db.Categories.AddRange(icecekler, yemekler, tatlilar);
            db.SaveChanges();

            var sicak = new SubCategory { Name = "Sıcak", CategoryId = icecekler.Id };
            var soguk = new SubCategory { Name = "Soğuk", CategoryId = icecekler.Id };
            var anaYemek = new SubCategory { Name = "Ana Yemek", CategoryId = yemekler.Id };
            var corba = new SubCategory { Name = "Çorba", CategoryId = yemekler.Id };
            var salata = new SubCategory { Name = "Salata", CategoryId = yemekler.Id };
            var tatli = new SubCategory { Name = "Tatlı", CategoryId = tatlilar.Id };

            db.SubCategories.AddRange(sicak, soguk, anaYemek, corba, salata, tatli);
            db.SaveChanges();

            db.MenuItems.AddRange(
                new MenuItem { SubCategoryId = sicak.Id, Name = "Türk Kahvesi", Description = "Geleneksel cezve kahvesi", Price = 45, IsActive = true },
                new MenuItem { SubCategoryId = sicak.Id, Name = "Çay", Description = "Demlik çay", Price = 20, IsActive = true },
                new MenuItem { SubCategoryId = sicak.Id, Name = "Latte", Description = "Espresso ve süt köpüğü", Price = 75, IsActive = true },

                new MenuItem { SubCategoryId = soguk.Id, Name = "Ayran", Description = "Ev yapımı ayran", Price = 35, IsActive = true },
                new MenuItem { SubCategoryId = soguk.Id, Name = "Kola", Description = "330 ml", Price = 45, IsActive = true },
                new MenuItem { SubCategoryId = soguk.Id, Name = "Limonata", Description = "Taze sıkılmış", Price = 55, IsActive = true },

                new MenuItem { SubCategoryId = anaYemek.Id, Name = "Izgara Köfte", Description = "Pilav ve salata ile", Price = 220, IsActive = true },
                new MenuItem { SubCategoryId = anaYemek.Id, Name = "Tavuk Şiş", Description = "Izgara tavuk, pilav ile", Price = 210, IsActive = true },
                new MenuItem { SubCategoryId = anaYemek.Id, Name = "Lahmacun", Description = "Fırından sıcak", Price = 95, IsActive = true },

                new MenuItem { SubCategoryId = corba.Id, Name = "Mercimek Çorbası", Description = "Limon ve kruton ile", Price = 65, IsActive = true },
                new MenuItem { SubCategoryId = corba.Id, Name = "Ezogelin", Description = "Geleneksel tarif", Price = 70, IsActive = true },

                new MenuItem { SubCategoryId = salata.Id, Name = "Çoban Salata", Description = "Domates, salatalık, biber", Price = 80, IsActive = true },
                new MenuItem { SubCategoryId = salata.Id, Name = "Mevsim Salata", Description = "Zeytinyağlı sos ile", Price = 90, IsActive = true },

                new MenuItem { SubCategoryId = tatli.Id, Name = "Künefe", Description = "Antep fıstıklı", Price = 120, IsActive = true },
                new MenuItem { SubCategoryId = tatli.Id, Name = "Sütlaç", Description = "Fırında karamelize", Price = 85, IsActive = true },
                new MenuItem { SubCategoryId = tatli.Id, Name = "Baklava", Description = "4 dilim", Price = 110, IsActive = true }
            );
        }

        BackfillMenuItemImages(db, webRootPath);

        if (!db.Tables.Any())
        {
            db.Tables.AddRange(
                new Table { Name = "Masa 1", Token = CreateToken() },
                new Table { Name = "Masa 2", Token = CreateToken() },
                new Table { Name = "Masa 3", Token = CreateToken() },
                new Table { Name = "Masa 4", Token = CreateToken() },
                new Table { Name = "Masa 5", Token = CreateToken() }
            );
        }

        var allTables = db.Tables.ToList();
        var changed = false;
        foreach (var table in allTables)
        {
            if (string.IsNullOrWhiteSpace(table.Token))
            {
                table.Token = CreateToken();
                changed = true;
            }
        }

        if (changed)
        {
            db.Tables.UpdateRange(allTables);
        }

        db.SaveChanges();
    }

    private static void BackfillMenuItemImages(MenuContext db, string webRootPath)
    {
        var uploadsDir = Path.Combine(webRootPath, "uploads", "menu-items");
        if (!Directory.Exists(uploadsDir))
            return;

        var candidates = db.MenuItems
            .Where(m => m.ImageUrl == null)
            .ToList();

        var changed = false;
        foreach (var item in candidates)
        {
            var prefix = item.Id.ToString() + ".";
            var file = Directory.EnumerateFiles(uploadsDir)
                .Select(Path.GetFileName)
                .FirstOrDefault(f => f != null && f.StartsWith(prefix, StringComparison.OrdinalIgnoreCase));

            if (file is null)
                continue;

            item.ImageUrl = $"/uploads/menu-items/{file}";
            changed = true;
        }

        if (changed)
            db.SaveChanges();
    }

    private static string CreateToken()
    {
        return Convert.ToHexString(Guid.NewGuid().ToByteArray()).ToLowerInvariant();
    }
}
