CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS app_user (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE TABLE IF NOT EXISTS app_session (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  token_hash bytea NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS app_session_user_idx ON app_session(user_id);

CREATE TABLE IF NOT EXISTS provider_institution (
  provider text NOT NULL CHECK (provider IN ('plaid','mono','saltedge','tink','truelayer')),
  provider_institution_id text NOT NULL,
  name text NOT NULL,
  normalized_name text NOT NULL,
  country_code char(2) NOT NULL,
  logo_url text,
  capabilities jsonb NOT NULL DEFAULT '[]'::jsonb,
  directory_listed boolean NOT NULL DEFAULT true,
  connectable boolean NOT NULL DEFAULT false,
  checked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(provider,provider_institution_id)
);
CREATE INDEX IF NOT EXISTS institution_country_name_idx ON provider_institution(country_code,normalized_name);

CREATE TABLE IF NOT EXISTS financial_connection (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('plaid','mono','saltedge','tink','truelayer')),
  institution_id text,
  provider_connection_id text NOT NULL,
  encrypted_secret text NOT NULL,
  status text NOT NULL DEFAULT 'connected' CHECK (status IN ('connected','needs_authentication','refreshing','failed','disconnected')),
  provider_cursor text,
  connected_at timestamptz NOT NULL DEFAULT now(),
  last_successful_sync timestamptz,
  disconnected_at timestamptz,
  UNIQUE(user_id,provider,provider_connection_id),
  UNIQUE(user_id,id)
);
CREATE INDEX IF NOT EXISTS financial_connection_user_idx ON financial_connection(user_id,status);

CREATE TABLE IF NOT EXISTS financial_consent (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  connection_id uuid NOT NULL,
  granted_scopes jsonb NOT NULL,
  consent_text_version text NOT NULL,
  granted_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  FOREIGN KEY(user_id,connection_id) REFERENCES financial_connection(user_id,id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS financial_account (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  connection_id uuid NOT NULL,
  provider_account_id text NOT NULL,
  name text NOT NULL,
  official_name text,
  account_type text,
  subtype text,
  currency char(3),
  mask text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','closed','removed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(user_id,connection_id,provider_account_id),
  UNIQUE(user_id,id),
  FOREIGN KEY(user_id,connection_id) REFERENCES financial_connection(user_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS financial_account_user_idx ON financial_account(user_id,status);

CREATE TABLE IF NOT EXISTS account_balance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  account_id uuid NOT NULL,
  current_balance numeric(24,8),
  available_balance numeric(24,8),
  currency char(3) NOT NULL,
  observed_at timestamptz NOT NULL,
  FOREIGN KEY(user_id,account_id) REFERENCES financial_account(user_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS balance_account_date_idx ON account_balance(user_id,account_id,observed_at DESC);

CREATE TABLE IF NOT EXISTS financial_transaction (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  account_id uuid NOT NULL,
  provider_transaction_id text NOT NULL,
  pending_transaction_id text,
  transaction_date date NOT NULL,
  authorized_date date,
  description text NOT NULL,
  merchant text,
  amount numeric(24,8) NOT NULL CHECK (amount >= 0),
  direction text NOT NULL CHECK (direction IN ('income','expense')),
  currency char(3) NOT NULL,
  category text,
  pending boolean NOT NULL DEFAULT false,
  removed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(user_id,account_id,provider_transaction_id),
  FOREIGN KEY(user_id,account_id) REFERENCES financial_account(user_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS transaction_user_date_idx ON financial_transaction(user_id,transaction_date DESC);
CREATE UNIQUE INDEX IF NOT EXISTS posted_pending_replacement_unique ON financial_transaction(user_id,account_id,pending_transaction_id) WHERE pending_transaction_id IS NOT NULL AND pending = false AND removed_at IS NULL;

CREATE TABLE IF NOT EXISTS sync_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  connection_id uuid NOT NULL,
  status text NOT NULL CHECK (status IN ('running','success','failed')),
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  records_added integer NOT NULL DEFAULT 0,
  records_updated integer NOT NULL DEFAULT 0,
  safe_error_code text,
  FOREIGN KEY(user_id,connection_id) REFERENCES financial_connection(user_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS sync_history_connection_idx ON sync_history(user_id,connection_id,started_at DESC);

CREATE TABLE IF NOT EXISTS audit_event (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES app_user(id) ON DELETE SET NULL,
  event_type text NOT NULL,
  target_type text,
  target_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  details jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS audit_user_date_idx ON audit_event(user_id,created_at DESC);

ALTER TABLE financial_connection ENABLE ROW LEVEL SECURITY;
ALTER TABLE financial_consent ENABLE ROW LEVEL SECURITY;
ALTER TABLE financial_account ENABLE ROW LEVEL SECURITY;
ALTER TABLE account_balance ENABLE ROW LEVEL SECURITY;
ALTER TABLE financial_transaction ENABLE ROW LEVEL SECURITY;
ALTER TABLE sync_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE financial_connection FORCE ROW LEVEL SECURITY;
ALTER TABLE financial_consent FORCE ROW LEVEL SECURITY;
ALTER TABLE financial_account FORCE ROW LEVEL SECURITY;
ALTER TABLE account_balance FORCE ROW LEVEL SECURITY;
ALTER TABLE financial_transaction FORCE ROW LEVEL SECURITY;
ALTER TABLE sync_history FORCE ROW LEVEL SECURITY;
ALTER TABLE audit_event FORCE ROW LEVEL SECURITY;
CREATE POLICY connection_owner ON financial_connection USING (user_id = nullif(current_setting('app.user_id',true),'')::uuid) WITH CHECK (user_id = nullif(current_setting('app.user_id',true),'')::uuid);
CREATE POLICY consent_owner ON financial_consent USING (user_id = nullif(current_setting('app.user_id',true),'')::uuid) WITH CHECK (user_id = nullif(current_setting('app.user_id',true),'')::uuid);
CREATE POLICY account_owner ON financial_account USING (user_id = nullif(current_setting('app.user_id',true),'')::uuid) WITH CHECK (user_id = nullif(current_setting('app.user_id',true),'')::uuid);
CREATE POLICY balance_owner ON account_balance USING (user_id = nullif(current_setting('app.user_id',true),'')::uuid) WITH CHECK (user_id = nullif(current_setting('app.user_id',true),'')::uuid);
CREATE POLICY transaction_owner ON financial_transaction USING (user_id = nullif(current_setting('app.user_id',true),'')::uuid) WITH CHECK (user_id = nullif(current_setting('app.user_id',true),'')::uuid);
CREATE POLICY sync_owner ON sync_history USING (user_id = nullif(current_setting('app.user_id',true),'')::uuid) WITH CHECK (user_id = nullif(current_setting('app.user_id',true),'')::uuid);
CREATE POLICY audit_read_owner ON audit_event FOR SELECT USING (user_id = nullif(current_setting('app.user_id',true),'')::uuid);
CREATE POLICY audit_insert_owner ON audit_event FOR INSERT WITH CHECK (user_id = nullif(current_setting('app.user_id',true),'')::uuid);
