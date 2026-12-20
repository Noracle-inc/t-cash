BEGIN;
-- Runtime access is still constrained by FORCE ROW LEVEL SECURITY and owner policies.
GRANT SELECT, INSERT, UPDATE, DELETE ON investment_portfolio, security, investment_transaction, market_price,
 investment_lot, investment_lot_disposal, investment_fixed_income_terms, investment_payment_schedule,
 investment_corporate_action TO tcash_app;
COMMIT;
