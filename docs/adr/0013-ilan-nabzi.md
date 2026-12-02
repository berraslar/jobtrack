# ADR-0013: İlan Nabzı — aynı ilana başvuranların anonim toplu aşamaları

- Durum: Kabul edildi
- Tarih: 2026-12-02
- İlgili: FR-27, FR-14, NFR-14, A01, A09, ADR-0002, ADR-0012

## Bağlam

Kullanıcılar aynı ilana başvuran diğer kişilerin genel olarak ne yaşadığını görmek istiyor ("12 kişi başvurdu, 4 kişiye İngilizce testi geldi"). Bu, başka kullanıcıların başvuru verisinin bir kişiye gösterilmesi demektir: KVKK kapsamında açık rıza, veri minimizasyonu ve yeniden tanımlamaya karşı önlem gerekir.

**Kapsam: tek sunucu.** JobTrack tek bir sunucuda SaaS olarak yayınlanacak; tüm kullanıcılar aynı veritabanındadır. İlan Nabzı yalnızca bu sunucudaki kullanıcıları eşleştirir. Farklı kurulumlar arasında veri paylaşımı (merkezi servis) kapsam dışıdır; istenirse ayrı bir ADR gerekir.

## Karar

1. **Ayrı bir paylaşım tablosu yok.** İstatistik, görüntülendiği anda mevcut `applications` ve `stage_history` satırlarından hesaplanır. Bu satırlar RLS altında kalır; yalnızca toplam döndüren dar bir `SECURITY DEFINER` fonksiyon (`job_pulse`) satırları okur. Böylece ikinci bir kopya yoktur: rıza geri alınınca, başvuru ya da hesap silinince katkı anında kaybolur.
2. **İlan anahtarı veritabanında türetilir.** `applications.job_key`, `job_url`'den `job_key_of()` ile hesaplanan saklanan sütundur (elle girilmiş, temizlenmemiş bağlantılar ve mevcut kayıtlar da kapsanır): LinkedIn `li:<ilan kimliği>`, Kariyer.net `kn:<ilan numarası>`, Youthall `yh:<şirket>/<ilan>`, diğer siteler `url:<alan adı><yol>` (www, sorgu ve adres parçası atılır; bilinen ilan kimliği parametreleri korunur). Bağlantısız başvuru katılmaz; şirket/pozisyon metniyle eşleştirme yapılmaz.
3. **Aşamalar mevcut aşamalardan eşlenir, Kanban değişmez.** Başvuruldu `applied`; test geldi `screening`/`assignment` (+ `test_type`); test tamamlandı `test_completed_at` ("Testi tamamladım", zamanı sunucu yazar); mülakat `technical`/`final`; teklif `offer`/`accepted`; red `rejected`; yanıt yok `no_response` ya da başvuru/test tamamlandıktan sonra 10+ gün değişiklik olmaması. `saved` ve `withdrawn` sayılmaz. Eşleme tek yerdedir: `pulse_step_of()` SQL fonksiyonu.
4. **Anonimlik kuralları (fonksiyonda uygulanır):**
   - Yalnızca rıza vermiş (`users.pulse_opt_in_at`) kullanıcılar sayılır; **istatistiği de yalnızca rıza vermiş kullanıcılar görür** (göster-katıl).
   - En az 3 farklı katılımcı yoksa fonksiyon hiçbir şey döndürmez (sayı da dahil).
   - 1–2 kişilik her hücre ve yüzde "az sayıda" olarak döner.
   - Her kullanıcı bir ilana bir kez sayılır (aynı ilana birden fazla başvurusu varsa en son güncelleneni).
   - Kesin tarih yok: aralıklar ("bu hafta", "1–2 hafta", "2–4 hafta", "1+ ay", "10+ gün yanıt yok").
   - Son 24 saatteki değişiklikler sayılmaz (tanıdığın birinin anlık değişikliğini istatistikte görme saldırısına karşı).
   - Çıktıda kimlik, e-posta, kullanıcı/başvuru kimliği, CV, not, maaş yoktur.
5. **İstatistik yalnızca kendi başvurun üzerinden istenir** (`GET /applications/:id/pulse`): anahtar o başvurudan gelir; rastgele bir bağlantı için istatistik sorulamaz, başkasının başvurusu 404 döner.
6. **Kötüye kullanım:** katkı yalnızca kullanıcının kendi başvurusudur (ilanı kaydetmiş olmak zorunlu). 60 saniyede 3 ve daha fazla aşama değişikliği olan başvuru işaretlenir ve İlan Nabzı'ndan çıkarılır (kullanıcının kendi kaydı etkilenmez); işaretli başvuru sayısı yönetici sayfasında `pulse_flagged_count()` ile görünür.

## Sonuçlar

- Küçük gruplarda, başvuranları tanıyan biri toplu bilgiden kişisel bir durumu tahmin edebilir; eşik, "az sayıda" maskesi ve 24 saat gecikme bu riski azaltır ama sıfırlamaz. Gizlilik metninde açıkça yazılır (`docs/gizlilik.md`).
- Hukuki dayanak açık rızadır (KVKK m. 5/1); rıza zamanı `pulse_opt_in_at`'te saklanır, geri alındığında `NULL` olur.
- İstatistik her görüntülemede hesaplanır; ilan başına katılımcı sayısı küçük olduğundan maliyeti düşüktür, `applications(job_key)` indeksiyle bulunur.
