-- FR-28 (ADR-0014): yeniden onay sunucuda da zorunlu. Oturum araması, kullanıcının kabul ettiği metin
-- sürümünü de döner; böylece her istekte ek sorgu gerekmez. Dönüş tipi değiştiği için yeniden oluşturulur.
DROP FUNCTION auth_find_session(bytea);
CREATE FUNCTION auth_find_session(p_token_hash bytea)
  RETURNS TABLE (
    id uuid,
    user_id uuid,
    mfa_pending boolean,
    last_seen_at timestamptz,
    expires_at timestamptz,
    terms_version text
  )
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT s.id, s.user_id, s.mfa_pending, s.last_seen_at, s.expires_at, u.terms_version
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = p_token_hash
  $$;
GRANT EXECUTE ON FUNCTION auth_find_session(bytea) TO jobtrack_app;
