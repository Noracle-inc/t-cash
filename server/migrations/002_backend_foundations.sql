BEGIN;
ALTER TABLE financial_account ADD COLUMN IF NOT EXISTS provider_cursor text;
CREATE TABLE IF NOT EXISTS oauth_state (
  state_hash bytea PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('plaid','mono','saltedge','tink','truelayer')),
  institution_id text,
  redirect_uri text NOT NULL,
  consent_version text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS oauth_state_expiry_idx ON oauth_state(expires_at);
CREATE TABLE IF NOT EXISTS sync_job (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  connection_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','retry','success','failed')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  available_at timestamptz NOT NULL DEFAULT now(),
  locked_at timestamptz,
  started_at timestamptz,
  finished_at timestamptz,
  safe_error_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(user_id,connection_id) REFERENCES financial_connection(user_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS sync_job_claim_idx ON sync_job(status,available_at,created_at) WHERE status IN ('queued','retry');
CREATE UNIQUE INDEX IF NOT EXISTS sync_job_single_active_idx ON sync_job(user_id,connection_id) WHERE status IN ('queued','running','retry');
ALTER TABLE oauth_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE oauth_state FORCE ROW LEVEL SECURITY;
CREATE POLICY oauth_state_owner ON oauth_state USING (user_id = nullif(current_setting('app.user_id',true),'')::uuid) WITH CHECK (user_id = nullif(current_setting('app.user_id',true),'')::uuid);
ALTER TABLE sync_job ENABLE ROW LEVEL SECURITY;
ALTER TABLE sync_job FORCE ROW LEVEL SECURITY;
CREATE POLICY sync_job_owner ON sync_job USING (user_id = nullif(current_setting('app.user_id',true),'')::uuid) WITH CHECK (user_id = nullif(current_setting('app.user_id',true),'')::uuid);
COMMIT;
