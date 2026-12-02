-- FR-27 (ADR-0013): İlan Nabzı. Ayrı bir paylaşım tablosu yoktur: istatistik RLS altındaki
-- applications ve stage_history satırlarından, yalnızca toplam döndüren job_pulse() ile hesaplanır.

-- Açık rıza: NULL = kapalı (varsayılan). Tarih, rızanın verildiği andır; geri alınınca NULL olur.
ALTER TABLE users ADD COLUMN pulse_opt_in_at timestamptz;

-- İlan anahtarı: aynı ilanı farklı kullanıcılarda tanır. Elle girilmiş, temizlenmemiş bağlantılar ve
-- mevcut kayıtlar da kapsanır. Eşleşmeyen LinkedIn/Kariyer.net bağlantısı NULL olur (katılmaz).
--   LinkedIn:    li:<ilan kimliği>      (/jobs/view/<başlık>-<id>, ?currentJobId=<id>)
--   Kariyer.net: kn:<ilan numarası>     (/is-ilani/<başlık>-<numara>)
--   Youthall:    yh:<şirket>/<ilan>     (/tr/<şirket>/<ilan>/)
--   Diğer:       url:<alan adı><yol>[?id=<ilan kimliği>]  (www, sorgu ve # atılır)
CREATE FUNCTION job_key_of(url text) RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE
  AS $$
    WITH parts AS (
      SELECT
        regexp_replace(lower(substring(url FROM '^https?://([^/?#:]+)')), '^www\.', '') AS host,
        coalesce(substring(url FROM '^https?://[^/?#]+([^?#]*)'), '') AS path,
        coalesce(substring(url FROM '\?([^#]*)'), '') AS query
    )
    SELECT CASE
      WHEN host IS NULL OR host = '' THEN NULL
      WHEN host = 'linkedin.com' OR host LIKE '%.linkedin.com' THEN 'li:' || coalesce(
        substring(query FROM '(?:^|&)currentJobId=([0-9]{6,20})(?:&|$)'),
        substring(path FROM '^/jobs/view/(?:[^/]*-)?([0-9]{6,20})/?$'))
      WHEN host = 'kariyer.net' OR host LIKE '%.kariyer.net' THEN
        'kn:' || substring(path FROM '^/is-ilani/(?:[^/]*-)?([0-9]{4,12})/?$')
      WHEN host = 'youthall.com' THEN
        'yh:' || lower(substring(path FROM '^/(?:[a-z]{2}/)?([^/]+/[^/]+)/?$'))
      ELSE 'url:' || host || lower(rtrim(path, '/')) || coalesce('?id=' || substring(lower(query)
        FROM '(?:^|&)(?:gh_jid|jobid|job_id|jk|id)=([a-z0-9_-]{1,64})(?:&|$)'), '')
    END
    FROM parts
  $$;
-- Saklanan sütun eklenirken ve güncellenirken uygulama rolünün yetkisiyle çalışır.
GRANT EXECUTE ON FUNCTION job_key_of(text) TO jobtrack_app;

ALTER TABLE applications
  ADD COLUMN job_key text GENERATED ALWAYS AS (job_key_of(job_url)) STORED,
  -- "Ön eleme/test geldi" aşamasının türü (Kanban aşamaları değişmez).
  ADD COLUMN test_type text CHECK (test_type IN ('english', 'technical', 'personality', 'other')),
  -- "Testi tamamladım": zamanı sunucu yazar.
  ADD COLUMN test_completed_at timestamptz;
CREATE INDEX applications_job_key_idx ON applications (job_key) WHERE job_key IS NOT NULL;

-- Kanban aşaması → İlan Nabzı adımı. Eşleme yalnızca burada. saved ve withdrawn sayılmaz (NULL);
-- "test tamamlandı" bir aşama değil, test_completed_at'tir.
CREATE FUNCTION pulse_step_of(stage text) RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE
  AS $$
    SELECT CASE stage
      WHEN 'applied' THEN 'applied'
      WHEN 'screening' THEN 'test_received'
      WHEN 'assignment' THEN 'test_received'
      WHEN 'technical' THEN 'interview'
      WHEN 'final' THEN 'interview'
      WHEN 'offer' THEN 'offer'
      WHEN 'accepted' THEN 'offer'
      WHEN 'rejected' THEN 'rejected'
      WHEN 'no_response' THEN 'no_response'
    END
  $$;
GRANT EXECUTE ON FUNCTION pulse_step_of(text) TO jobtrack_app;

-- Kesin tarih yerine aralık.
CREATE FUNCTION pulse_bucket(elapsed interval) RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE
  AS $$
    SELECT CASE
      WHEN elapsed IS NULL THEN NULL
      WHEN elapsed < interval '7 days' THEN 'this_week'
      WHEN elapsed < interval '14 days' THEN 'one_two_weeks'
      WHEN elapsed < interval '28 days' THEN 'two_four_weeks'
      ELSE 'over_month'
    END
  $$;
GRANT EXECUTE ON FUNCTION pulse_bucket(interval) TO jobtrack_app;

-- 1–2 kişilik hücre sayı yerine "few" döner; 0 ve 3+ olduğu gibi.
CREATE FUNCTION pulse_cell(n bigint) RETURNS jsonb
  LANGUAGE sql IMMUTABLE PARALLEL SAFE
  AS $$ SELECT CASE WHEN n IN (1, 2) THEN '"few"'::jsonb ELSE to_jsonb(n) END $$;

-- Oran: tabanı 3'ten küçükse NULL; payı 1–2 kişiyse "few"; değilse yüzde.
CREATE FUNCTION pulse_rate(numerator bigint, base bigint) RETURNS jsonb
  LANGUAGE sql IMMUTABLE PARALLEL SAFE
  AS $$
    SELECT CASE
      WHEN base < 3 THEN NULL
      ELSE jsonb_build_object('base', base, 'percent', CASE
        WHEN numerator IN (1, 2) THEN '"few"'::jsonb
        ELSE to_jsonb(round(100.0 * numerator / base)::int) END)
    END
  $$;

-- Kötüye kullanım: 60 saniye içinde 3 ve daha fazla aşama değişikliği (ilk kayıt sayılmaz).
-- Çağıranın yetkisiyle çalışır: uygulama rolü yalnızca kendi satırlarını görür.
CREATE FUNCTION pulse_flagged(p_application uuid) RETURNS boolean
  LANGUAGE sql STABLE
  AS $$
    SELECT EXISTS (
      SELECT 1 FROM stage_history h1
      WHERE h1.application_id = p_application AND h1.from_stage IS NOT NULL
        AND (SELECT count(*) FROM stage_history h2
             WHERE h2.application_id = p_application AND h2.from_stage IS NOT NULL
               AND h2.changed_at >= h1.changed_at
               AND h2.changed_at < h1.changed_at + interval '60 seconds') >= 3
    )
  $$;

-- FR-27: bir ilanın toplu nabzı. Yalnızca rıza vermiş, işaretlenmemiş katılımcılar; kişi başına en
-- son güncellenen başvuru; son 24 saatteki değişiklikler sayılmaz. 3'ten az katılımcıda NULL.
-- Çıktıda kimlik, tarih, içerik yoktur. Yetki (kendi başvurusu, rıza) uygulamadadır.
CREATE FUNCTION job_pulse(p_job_key text, p_now timestamptz) RETURNS jsonb
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    WITH candidates AS (
      SELECT DISTINCT ON (a.user_id) a.id, a.test_type, a.test_completed_at
      FROM applications a JOIN users u ON u.id = a.user_id
      WHERE a.job_key = p_job_key AND u.pulse_opt_in_at IS NOT NULL AND NOT pulse_flagged(a.id)
      ORDER BY a.user_id, a.updated_at DESC
    ),
    events AS (
      SELECT h.application_id, pulse_step_of(h.to_stage) AS step, h.changed_at
      FROM stage_history h JOIN candidates c ON c.id = h.application_id
      WHERE h.changed_at < p_now - interval '24 hours'
    ),
    people AS (
      SELECT
        c.id,
        c.test_type,
        CASE WHEN c.test_completed_at < p_now - interval '24 hours' THEN c.test_completed_at END AS tested_at,
        min(e.changed_at) FILTER (WHERE e.step IS NOT NULL) AS applied_at,
        min(e.changed_at) FILTER (WHERE e.step IN ('test_received', 'interview', 'offer', 'rejected')) AS first_response_at,
        bool_or(e.step = 'test_received') AS got_test,
        bool_or(e.step = 'interview') AS got_interview,
        bool_or(e.step = 'offer') AS got_offer,
        bool_or(e.step = 'rejected') AS got_rejected,
        max(e.changed_at) AS last_change_at,
        (array_agg(e.step ORDER BY e.changed_at DESC))[1] AS current_step,
        min(e.changed_at) FILTER (WHERE e.step = 'interview') AS interview_at
      FROM candidates c JOIN events e ON e.application_id = c.id
      GROUP BY c.id, c.test_type, c.test_completed_at
    ),
    p AS (
      SELECT *,
        current_step = 'no_response'
          OR (current_step IN ('applied', 'test_received')
              AND greatest(last_change_at, coalesce(tested_at, last_change_at)) < p_now - interval '10 days')
          AS silent
      FROM people WHERE applied_at IS NOT NULL
    )
    SELECT CASE WHEN count(*) < 3 THEN NULL ELSE jsonb_build_object(
      'contributors', count(*),
      'steps', jsonb_build_object(
        'applied', pulse_cell(count(*)),
        'testReceived', pulse_cell(count(*) FILTER (WHERE got_test)),
        'testCompleted', pulse_cell(count(*) FILTER (WHERE tested_at IS NOT NULL)),
        'interview', pulse_cell(count(*) FILTER (WHERE got_interview)),
        'offer', pulse_cell(count(*) FILTER (WHERE got_offer)),
        'rejected', pulse_cell(count(*) FILTER (WHERE got_rejected)),
        'noResponse', pulse_cell(count(*) FILTER (WHERE silent))),
      'testTypes', jsonb_build_object(
        'english', pulse_cell(count(*) FILTER (WHERE got_test AND test_type = 'english')),
        'technical', pulse_cell(count(*) FILTER (WHERE got_test AND test_type = 'technical')),
        'personality', pulse_cell(count(*) FILTER (WHERE got_test AND test_type = 'personality')),
        'other', pulse_cell(count(*) FILTER (WHERE got_test AND test_type = 'other'))),
      'medianResponse', CASE WHEN count(first_response_at) < 3 THEN NULL ELSE to_jsonb(pulse_bucket(
        percentile_cont(0.5) WITHIN GROUP (ORDER BY first_response_at - applied_at))) END,
      'rates', jsonb_build_object(
        'respondedWithinWeek', pulse_rate(
          count(*) FILTER (WHERE first_response_at < applied_at + interval '7 days'), count(*)),
        'interviewWithinWeekAfterTest', pulse_rate(
          count(*) FILTER (WHERE tested_at IS NOT NULL AND interview_at >= tested_at
                             AND interview_at < tested_at + interval '7 days'),
          count(*) FILTER (WHERE tested_at IS NOT NULL)),
        'offerAfterInterview', pulse_rate(
          count(*) FILTER (WHERE got_interview AND got_offer),
          count(*) FILTER (WHERE got_interview)))
    ) END
    FROM p
  $$;
GRANT EXECUTE ON FUNCTION job_pulse(text, timestamptz) TO jobtrack_app;

-- Yönetici: işaretlenen (İlan Nabzı'ndan çıkarılan) başvuru sayısı. Yalnızca sayı döner.
CREATE FUNCTION pulse_flagged_count() RETURNS bigint
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$ SELECT count(*) FROM applications a WHERE a.job_key IS NOT NULL AND pulse_flagged(a.id) $$;
GRANT EXECUTE ON FUNCTION pulse_flagged_count() TO jobtrack_app;
