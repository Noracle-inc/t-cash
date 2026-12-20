BEGIN;
CREATE TABLE IF NOT EXISTS investment_portfolio (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
 name text NOT NULL CHECK(length(name) BETWEEN 1 AND 120), currency char(3) NOT NULL DEFAULT 'NGN',
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(user_id,id)
);
CREATE TABLE IF NOT EXISTS security (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
 symbol text NOT NULL CHECK(length(symbol) BETWEEN 1 AND 24), name text NOT NULL CHECK(length(name) BETWEEN 1 AND 160),
 asset_type text NOT NULL CHECK(asset_type IN ('stock','etf','index_fund','mutual_fund','bond','treasury_bill','other')),
 exchange text, currency char(3) NOT NULL, sector text, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(user_id,symbol,exchange), UNIQUE(user_id,id)
);
CREATE TABLE IF NOT EXISTS investment_transaction (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, portfolio_id uuid NOT NULL, security_id uuid NOT NULL,
 transaction_type text NOT NULL CHECK(transaction_type IN ('purchase','sale','dividend','interest')),
 transaction_date date NOT NULL, quantity numeric(30,10) NOT NULL DEFAULT 0 CHECK(quantity>=0), unit_price numeric(24,8) NOT NULL DEFAULT 0 CHECK(unit_price>=0),
 fees numeric(24,8) NOT NULL DEFAULT 0 CHECK(fees>=0), amount numeric(24,8) NOT NULL CHECK(amount>=0), currency char(3) NOT NULL,
 notes text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(user_id,portfolio_id) REFERENCES investment_portfolio(user_id,id) ON DELETE CASCADE,
 FOREIGN KEY(user_id,security_id) REFERENCES security(user_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS investment_tx_owner_date_idx ON investment_transaction(user_id,portfolio_id,transaction_date DESC);
CREATE TABLE IF NOT EXISTS market_price (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, security_id uuid NOT NULL,
 price numeric(24,8) NOT NULL CHECK(price>=0), currency char(3) NOT NULL, source text NOT NULL,
 observed_at timestamptz NOT NULL, delayed boolean NOT NULL DEFAULT false,
 FOREIGN KEY(user_id,security_id) REFERENCES security(user_id,id) ON DELETE CASCADE,
 UNIQUE(user_id,security_id,source,observed_at)
);
ALTER TABLE investment_portfolio ENABLE ROW LEVEL SECURITY; ALTER TABLE investment_portfolio FORCE ROW LEVEL SECURITY;
ALTER TABLE security ENABLE ROW LEVEL SECURITY; ALTER TABLE security FORCE ROW LEVEL SECURITY;
ALTER TABLE investment_transaction ENABLE ROW LEVEL SECURITY; ALTER TABLE investment_transaction FORCE ROW LEVEL SECURITY;
ALTER TABLE market_price ENABLE ROW LEVEL SECURITY; ALTER TABLE market_price FORCE ROW LEVEL SECURITY;
CREATE POLICY investment_portfolio_owner ON investment_portfolio USING(user_id=nullif(current_setting('app.user_id',true),'')::uuid) WITH CHECK(user_id=nullif(current_setting('app.user_id',true),'')::uuid);
CREATE POLICY security_owner ON security USING(user_id=nullif(current_setting('app.user_id',true),'')::uuid) WITH CHECK(user_id=nullif(current_setting('app.user_id',true),'')::uuid);
CREATE POLICY investment_transaction_owner ON investment_transaction USING(user_id=nullif(current_setting('app.user_id',true),'')::uuid) WITH CHECK(user_id=nullif(current_setting('app.user_id',true),'')::uuid);
CREATE POLICY market_price_owner ON market_price USING(user_id=nullif(current_setting('app.user_id',true),'')::uuid) WITH CHECK(user_id=nullif(current_setting('app.user_id',true),'')::uuid);
COMMIT;
