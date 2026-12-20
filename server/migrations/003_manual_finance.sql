BEGIN;
ALTER TABLE financial_account DROP CONSTRAINT IF EXISTS financial_account_user_id_connection_id_fkey;
ALTER TABLE financial_account ALTER COLUMN connection_id DROP NOT NULL;
ALTER TABLE financial_account ALTER COLUMN provider_account_id DROP NOT NULL;
ALTER TABLE financial_account ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'provider' CHECK (source IN ('provider','manual'));
ALTER TABLE financial_account ADD COLUMN IF NOT EXISTS institution_name text;
ALTER TABLE financial_account ADD CONSTRAINT financial_account_source_connection_check CHECK ((source='manual' AND connection_id IS NULL) OR (source='provider' AND connection_id IS NOT NULL));
ALTER TABLE financial_account ADD CONSTRAINT financial_account_connection_owner_fkey FOREIGN KEY(user_id,connection_id) REFERENCES financial_connection(user_id,id) ON DELETE CASCADE;
COMMIT;
