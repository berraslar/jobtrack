# Hukuki inceleme listesi (FR-28)

Yayına almadan önce avukata gösterilecek metinler, doldurulacak bilgiler ve sorulacak sorular. Tüm metinler şu an taslaktır ve uygulamada "Hukuki inceleme bekliyor" notuyla görünür. Metin sürümü: `LEGAL_VERSION` (`packages/shared/src/legal.ts`); metin değişince sürüm artırılır ve kullanıcılardan yeniden onay istenir.

## 1. İncelenecek metinler

| Metin                 | Dosya                                      | Sayfa                 |
| --------------------- | ------------------------------------------ | --------------------- |
| Gizlilik Politikası   | `apps/web/src/legal/gizlilik.md`           | `/gizlilik`           |
| KVKK Aydınlatma Metni | `apps/web/src/legal/kvkk.md`               | `/kvkk`               |
| Kullanım Koşulları    | `apps/web/src/legal/kullanim-kosullari.md` | `/kullanim-kosullari` |
| Çerez Politikası      | `apps/web/src/legal/cerezler.md`           | `/cerezler`           |

## 2. Uygulama içi onay ve rıza metinleri

- **Kayıt onayı (bilgilendirme, rıza değil):** "Kullanım Koşulları'nı ve KVKK Aydınlatma Metni'ni okudum." Onay anı ve metin sürümü saklanır; sürüm değişince girişte yeniden sorulur.
- **Yapay zekâ ile CV uyarlama, her istekte açık rıza:** "Maskelenmiş CV'min ve ilan metninin Google'a (Gemini) gönderilmesini onaylıyorum." Açıklaması: "Ad, e-posta, telefon, adres ve bağlantılar gönderilmeden önce yer tutucularla değiştirilir, yanıt gelince geri yerleştirilir. Ücretsiz katmanda Google gönderilen içeriği ürünlerini geliştirmek için kullanabilir." (`apps/web/src/i18n/tr.ts`, `cvTailor.ai.consent`)
- **İlan Nabzı, açık rıza (Ayarlar):** "İlan Nabzı'na katıl" ve açıklaması (`apps/web/src/i18n/tr.ts`, `settings.pulse`). Rıza anı saklanır, kapatınca silinir.

## 3. Doldurulacak bilgiler (`[DOLDURULACAK]`)

- Veri sorumlusu: şirket unvanı, adres, MERSİS veya vergi numarası, iletişim e-postası, KEP adresi
- Barındırma sağlayıcısı ve sunucunun bulunduğu ülke
- E-posta gönderim sağlayıcısı ve ülkesi (şu an Gmail SMTP yapılandırılmış)
- Yurt dışına aktarımın dayanağı
- Yaş sınırı
- Sorumluluğun sınırlandırılması maddesi
- Yetkili mahkeme ve icra daireleri
- Ücretsiz plan hakkı (şu an ayda 3 uyarlama; `.env`'den değişebilir)

## 4. Sorulacak sorular

1. **VERBİS:** Hizmet için VERBİS kaydı gerekiyor mu?
2. **Yurt dışına aktarım (KVKK m. 9):** Google Gemini (ABD), e-posta sağlayıcısı ve sunucu yurt dışındaysa barındırma için hangi mekanizma uygun: standart sözleşme ve Kurul'a 5 iş günü içinde bildirim mi, açık rıza mı? Gemini için her istekte alınan onay yeterli mi?
3. **Gemini ücretsiz katman:** Google'ın içeriği ürün geliştirme ve insan incelemesi için kullanabilmesi, açık rıza metninde yeterince açık mı? Ücretli katmana geçince metin değişmeli mi?
4. **Saklama süreleri:** sunucu kayıtları (açık IP) 30 gün, güvenlik olay kayıtları (IP özeti) 1 yıl, şifreli yedekler 30 gün, oturum 7 gün, güvenilen cihaz 30 gün, doğrulanmamış kayıt 1 saat. Bu süreler uygun mu? 5651 sayılı Kanun kapsamında ayrıca bir trafik kaydı yükümlülüğü var mı?
5. **İlan Nabzı:** en az 3 kişi eşiği, 1–2 kişilik hücrelerde "az sayıda" maskesi ve 24 saat gecikme, verinin anonim sayılması için yeterli mi? Küçük gruplardaki kalan risk yazıldığı gibi açıklanabilir mi?
6. **Çerezler:** yalnızca zorunlu çerez ve tarayıcı depolaması kullanıldığı için (Kurul'un 2022 Çerez Rehberi) çerez onayı ve banner gerekmediği doğru mu?
7. **Kayıt onayı:** "okudum" kutusu ile aydınlatmanın alındığını kaydetmek uygun mu; aydınlatma ile açık rızanın ayrı tutulması yeterli mi?
8. **Kullanım Koşulları:** yapay zekâ çıktısının doğruluğunun garanti edilmemesi, sorumluluk sınırı, yaş sınırı ve yetki maddesi tüketici mevzuatına uygun mu?
9. **Başkalarının verisi:** kullanıcıların notlarına ve etkinliklerine görüştükleri kişilerin (mülakatçı adı vb.) bilgilerini girmesi için ayrıca bir düzenleme gerekiyor mu?

## 5. Sonraya kalanlar (ücretli plan)

Premium plan ücretli satıldığında: mesafeli satış sözleşmesi, ön bilgilendirme formu, cayma hakkı ve iade koşulları, abonelik yenileme ve iptal, fatura bilgileri, ETBİS kaydı gerekip gerekmediği, ödeme hizmet sağlayıcısının aydınlatma metnine eklenmesi.
