-- FR-25: kullanıcı planı ve aylık CV uyarlama kotası. FR-26: her yapay zekâ çağrısının token
-- kullanımı ve tahmini maliyeti; yöneticiye yalnızca toplamlar gösterilir (ADR-0012).

-- Plan yalnızca veritabanından değiştirilir (ödeme entegrasyonu yok); hiçbir uç nokta yazmaz.
ALTER TABLE users ADD COLUMN plan text NOT NULL DEFAULT 'free' CHECK (plan IN ('free', 'premium'));

-- Her uyarlama isteği. Kota "succeeded" ve süresi dolmamış "pending" kayıtları sayar; başarısız
-- uyarlama kullanıcının hakkından düşmez. Ay, Europe/Istanbul saat dilimine göre hesaplanır.
CREATE TABLE ai_tailorings (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  user_id     uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'succeeded', 'failed')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, user_id)
);
CREATE INDEX ai_tailorings_user_created_idx ON ai_tailorings (user_id, created_at);
CREATE INDEX ai_tailorings_pending_idx ON ai_tailorings (created_at) WHERE status = 'pending';

-- Her model çağrısı (1. aşama analiz, 2. aşama uyarlama; yeniden denemeler ayrı satır). İçerik
-- saklanmaz: yalnızca model adı ve token sayıları. Maliyet çağrı anındaki fiyat tablosuyla
-- hesaplanır; fiyatı bilinmeyen modelde NULL.
CREATE TABLE ai_calls (
  id               uuid PRIMARY KEY DEFAULT uuidv7(),
  user_id          uuid NOT NULL,
  tailoring_id     uuid NOT NULL,
  stage            text NOT NULL CHECK (stage IN ('analyze', 'tailor')),
  model            text NOT NULL CHECK (length(model) <= 100),
  fallback         boolean NOT NULL,
  input_tokens     integer NOT NULL CHECK (input_tokens >= 0),
  output_tokens    integer NOT NULL CHECK (output_tokens >= 0),
  thinking_tokens  integer NOT NULL CHECK (thinking_tokens >= 0),
  cost_usd         numeric(12, 6) CHECK (cost_usd >= 0),
  created_at       timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tailoring_id, user_id) REFERENCES ai_tailorings (id, user_id) ON DELETE CASCADE
);
CREATE INDEX ai_calls_tailoring_idx ON ai_calls (tailoring_id);
CREATE INDEX ai_calls_created_idx ON ai_calls (created_at);

-- A01: kullanıcı yalnızca kendi kayıtlarını görür ve yazar.
ALTER TABLE ai_tailorings ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_tailorings FORCE ROW LEVEL SECURITY;
CREATE POLICY ai_tailorings_owner ON ai_tailorings
  USING (user_id = app_current_user_id()) WITH CHECK (user_id = app_current_user_id());

ALTER TABLE ai_calls ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_calls FORCE ROW LEVEL SECURITY;
CREATE POLICY ai_calls_owner ON ai_calls
  USING (user_id = app_current_user_id()) WITH CHECK (user_id = app_current_user_id());

-- Süresi dolmuş (süreç çöktüğü ya da istek yarıda kesildiği için kapanmamış) bekleyen kayıtları
-- tüm kullanıcılar için "failed" yapar; yönetici istatistikleri doğru kalır. Satır döndürmez.
CREATE FUNCTION ai_tailorings_expire_pending(p_before timestamptz)
  RETURNS void
  LANGUAGE sql VOLATILE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$ UPDATE ai_tailorings SET status = 'failed' WHERE status = 'pending' AND created_at < p_before $$;
GRANT EXECUTE ON FUNCTION ai_tailorings_expire_pending(timestamptz) TO jobtrack_app;

-- FR-26: dönem toplamları. Yalnızca sayılar döner; kullanıcı kimliği, e-posta ya da içerik dönmez.
-- Yetki kontrolü (yönetici) uygulamadadır; fonksiyon kimseye satır göstermez.
CREATE FUNCTION ai_usage_summary(p_from timestamptz, p_to timestamptz)
  RETURNS TABLE (
    tailorings bigint,
    users bigint,
    calls bigint,
    input_tokens bigint,
    output_tokens bigint,
    thinking_tokens bigint,
    cost_usd numeric
  )
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT
      (SELECT count(*) FROM ai_tailorings t
        WHERE t.status = 'succeeded' AND t.created_at >= p_from AND t.created_at < p_to),
      count(DISTINCT c.user_id),
      count(c.id),
      coalesce(sum(c.input_tokens), 0)::bigint,
      coalesce(sum(c.output_tokens), 0)::bigint,
      coalesce(sum(c.thinking_tokens), 0)::bigint,
      coalesce(sum(c.cost_usd), 0)
    FROM ai_calls c
    WHERE c.created_at >= p_from AND c.created_at < p_to
  $$;
GRANT EXECUTE ON FUNCTION ai_usage_summary(timestamptz, timestamptz) TO jobtrack_app;
