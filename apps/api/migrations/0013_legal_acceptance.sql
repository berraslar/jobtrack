-- FR-28 (ADR-0014): Kullanım Koşulları ve Aydınlatma Metni'nin okunduğu onayı ve kayıt saklama.

-- Onay anı ve metin sürümü. Kayıtta önce bekleyen kayda, e-posta doğrulanınca hesaba yazılır.
-- Hesapta sürüm güncel değilse (mevcut kullanıcılar dahil: NULL) girişte yeniden onay istenir.
ALTER TABLE pending_registrations
  ADD COLUMN terms_accepted_at timestamptz,
  ADD COLUMN terms_version text CHECK (length(terms_version) <= 20);
ALTER TABLE users
  ADD COLUMN terms_accepted_at timestamptz,
  ADD COLUMN terms_version text CHECK (length(terms_version) <= 20);

-- Güvenlik olay kayıtları 1 yıl saklanır. Uygulama rolünün audit_log üzerinde DELETE yetkisi yoktur
-- (ADR-0002); eski kayıtlar yalnızca bu fonksiyonla silinir. Satır döndürmez.
CREATE INDEX audit_log_created_idx ON audit_log (created_at);
CREATE FUNCTION audit_log_purge(p_before timestamptz)
  RETURNS void
  LANGUAGE sql VOLATILE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$ DELETE FROM audit_log WHERE created_at < p_before $$;
GRANT EXECUTE ON FUNCTION audit_log_purge(timestamptz) TO jobtrack_app;
