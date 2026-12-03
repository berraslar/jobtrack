# ADR-0014: Yasal metinler, kullanım onayı ve kayıt saklama süreleri

- Durum: Kabul edildi
- Tarih: 2026-12-02
- İlgili: FR-28, FR-14, NFR-14, A09, ADR-0002, ADR-0007, ADR-0011, ADR-0013

## Bağlam

Hizmet tek sunucuda SaaS olarak yayına alınacak. KVKK m. 10 aydınlatma yükümlülüğü, kullanım koşulları ve çerez bilgilendirmesi gerekiyor. Sunucu kayıtları (açık IP içerir) Docker'da süresiz tutuluyordu; güvenlik olay kayıtları (`audit_log`) için de bir saklama süresi yoktu.

## Karar

1. **Metinler uygulamanın içindedir.** `apps/web/src/legal/*.md`; güvenli Markdown okuyucusuyla (`lib/markdown.tsx`, HTML yok) giriş gerektirmeyen sayfalarda gösterilir. Tek kaynak budur; `docs/gizlilik.md` buraya işaret eder.
2. **Yalnızca Türkçe.** İngilizce arayüzde "Bu metinler yalnızca Türkçedir" notu gösterilir; çeviri hukuki incelemeden sonra.
3. **Sürüm.** `LEGAL_VERSION` (shared, örn. `2026-12-02`) her sayfada görünür. Kayıtta `acceptTerms: true` zorunludur (sunucuda da); onay anı ve sürüm önce bekleyen kayda, e-posta doğrulanınca hesaba yazılır. Kullanıcının kabul ettiği sürüm güncel değilse (mevcut kullanıcılar dahil) giriş sonrası bir kez onay ekranı gösterilir (`POST /api/account/terms`); ekranda çıkış düğmesi vardır. Bu kural sunucuda da uygulanır: oturum araması (`auth_find_session`) kabul edilen sürümü de döndürür ve sürüm güncel değilse onay, çıkış, oturum bilgisi (`/auth/me`; onay ekranı ve CSRF token'ı için), dışa aktarma ve hesap silme dışındaki her tam oturum isteği 403 `terms_reaccept_required` alır (rota yapılandırmasında `termsExempt`).
4. **Onay ile rıza ayrıdır.** "Okudum" onayı bilgilendirmenin alındığını kaydeder; açık rıza değildir. Açık rızalar (İlan Nabzı, Gemini'ye gönderim) ayrı ve ayrıca geri alınabilir kalır.
5. **Sunucu kayıtları 30 gün.** API kayıtları stdout'a ve `pino-roll` ile günlük dosyalara (`LOG_DIR`, `api-logs` birimi) yazılır; en fazla 30 dosya tutulur, eskisi kendiliğinden silinir. Docker'ın stdout kopyası 3 × 10 MB ile sınırlıdır. `LOG_DIR` yoksa (geliştirme, test) yalnızca stdout kullanılır; dizin yazılamıyorsa açılışta uyarı verilir ve yalnızca stdout kullanılır. Caddy erişim kaydı tutmaz.
6. **Güvenlik olay kayıtları 1 yıl.** Uygulama rolünün `audit_log` üzerinde DELETE yetkisi yoktur (ADR-0002); 1 yıldan eski kayıtlar dar kapsamlı `audit_log_purge()` (`SECURITY DEFINER`) ile, API açılışında ve günde bir kez silinir. Giriş kilidi gibi güvenlik kararları için 1 yıllık geçmiş yeterlidir.

## Sonuçlar

- Son kayıtlar `docker compose logs api` ile, 30 günlük arşiv `api-logs` biriminde okunur (`docs/kurulum.md`).
- Metinlerdeki `[DOLDURULACAK]` alanları ve hukuki sorular `docs/hukuki-inceleme.md`'de listelenir; avukat onayı olmadan yayına alınmamalıdır.
