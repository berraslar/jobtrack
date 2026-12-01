# ADR-0012: Yapay zekâ kotası, maliyet kaydı ve yönetici erişimi

- Durum: Kabul edildi
- Tarih: 2026-12-01
- İlgili: FR-24, FR-25, FR-26, A01, A04, A09, ADR-0002, ADR-0010

## Bağlam

CV uyarlama şimdilik Gemini'nin ücretsiz katmanında çalışıyor, ileride ücretli katmana geçilecek. Geçişten önce her kullanıcının ne kadar kullandığı sınırlanmalı ve maliyet görülebilmeli. Ödeme entegrasyonu yok; tek yönetici kurulumun sahibi.

## Karar

1. **Plan bir sütundur.** `users.plan` (`free`, `premium`), varsayılan `free`. Hiçbir uç nokta yazmaz; yalnızca veritabanından değişir. Plan başına aylık hak `.env`'dedir (`FREE_MONTHLY_LIMIT`, `PREMIUM_MONTHLY_LIMIT`).
2. **Ay İstanbul saatine göredir.** Sınır sorguda `date_trunc('month', … AT TIME ZONE 'Europe/Istanbul')` ile hesaplanır; sıfırlama işi yoktur. Bu, `APP_TIMEZONE`'dan bağımsızdır.
3. **Kota önce ayrılır, sonra kullanılır.** İstek `pg_advisory_xact_lock` altında bu ayın `succeeded` ve süresi dolmamış `pending` kayıtlarını sayar, hak varsa `pending` bir kayıt ekler. Böylece eşzamanlı iki istek son hakkı birlikte kullanamaz. Sonuç `succeeded` ya da `failed` olarak yazılır; başarısız uyarlama haktan düşmez. 5 dakikadan eski `pending` kayıtlar (süreç çökmesi, kesilen istek) hem kota sayımında hem yönetici sayfasında `failed` yapılır.
4. **Her çağrı ayrı kaydedilir, içerik kaydedilmez.** `ai_calls`: aşama, model, yedek model kullanıldı mı, girdi, çıktı ve düşünme token'ları (Gemini `usageMetadata`) ve tahmini maliyet. Geçersiz yanıt ve yeniden deneme de kaydedilir; maliyet gerçekleşmiştir. CV, ilan ve model çıktısı hiçbir tabloya ve loga girmez (A09).
5. **Fiyat tablosu koddadır, tarihlidir.** `apps/api/src/modules/ai/pricing.ts`: model başına girdi ve çıktı fiyatı ve geçerlilik başlangıcı. Düşünme token'ları çıktı fiyatından hesaplanır. Ücretsiz katmanda gerçek ödeme 0'dır; tablo "ücretli olsaydı" tahminidir. Fiyatı bilinmeyen modelde maliyet `NULL` olur.
6. **Yönetici rolü veritabanında değil yapılandırmadadır.** Yönetici, `ADMIN_EMAILS` listesindeki, e-postası doğrulanmış **ve** iki adımlı doğrulaması açık kullanıcıdır. Veritabanına yazabilen biri kendini yönetici yapamaz; çalınan bir parola tek başına yetmez. Yönetici olmayan için `/api/admin/ai-usage` 404 döner (sayfanın varlığı belli olmaz).
7. **RLS yalnızca toplamlar için aşılır.** `ai_usage_summary(from, to)` ve `ai_tailorings_expire_pending(before)` dar kapsamlı `SECURITY DEFINER` fonksiyonlardır; ilki yalnızca sayı döndürür (kimlik, e-posta, içerik yok), ikincisi hiçbir şey döndürmez.
8. **Dakikalık sınır bellektedir.** Kullanıcı başına dakikada 2 istek (`AttemptLimiter`). Tek API süreci için doğrudur; birden fazla süreç çalıştırılırsa sınır süreç başına olur, kota ise veritabanında olduğu için yine doğrudur.
9. **Gönderim sınırı kayıt sınırından ayrıdır.** Yapay zekâya en fazla 8.000 karakter ilan ve 15.000 karakter Ana CV gider; kayıt sınırları (20.000 ve 30.000) değişmez, mevcut veriler bozulmaz.

## Sonuçlar

- Ücretli katmana geçiş yalnızca `GEMINI_API_KEY` değişikliğidir; model, kota ve yönetici ayarları zaten `.env`'dedir.
- Hesap silinince uyarlama ve çağrı kayıtları da silinir (`ON DELETE CASCADE`, KVKK). Bu yüzden silinen kullanıcıların geçmiş maliyeti yönetici toplamından düşer.
- Fiyat değiştiğinde `pricing.ts`'e yeni tarihli satır eklenir; eski çağrıların kayıtlı maliyeti değişmez.
