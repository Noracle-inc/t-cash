BEGIN;
CREATE OR REPLACE FUNCTION consume_mono_oauth_state(p_state_hash bytea,p_now timestamptz)
RETURNS TABLE(user_id uuid,provider text,institution_id text,redirect_uri text,consent_version text,expires_at timestamptz)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
  DELETE FROM public.oauth_state s
  WHERE s.state_hash=p_state_hash AND s.provider='mono' AND s.expires_at>p_now
  RETURNING s.user_id,s.provider,s.institution_id,s.redirect_uri,s.consent_version,s.expires_at;
$$;
REVOKE ALL ON FUNCTION consume_mono_oauth_state(bytea,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION consume_mono_oauth_state(bytea,timestamptz) TO tcash_app;
COMMIT;
