BEGIN;

ALTER TABLE investment_transaction ADD COLUMN IF NOT EXISTS gross_amount numeric(24,8) NOT NULL DEFAULT 0;
ALTER TABLE investment_transaction ADD COLUMN IF NOT EXISTS net_proceeds numeric(24,8);
ALTER TABLE investment_transaction ADD COLUMN IF NOT EXISTS cost_basis numeric(24,8);
ALTER TABLE investment_transaction ADD COLUMN IF NOT EXISTS realized_gain_loss numeric(24,8);
ALTER TABLE investment_transaction ADD COLUMN IF NOT EXISTS income_category text;
ALTER TABLE investment_transaction ADD COLUMN IF NOT EXISTS withholding_tax numeric(24,8) NOT NULL DEFAULT 0 CHECK(withholding_tax>=0);
ALTER TABLE investment_transaction ADD COLUMN IF NOT EXISTS principal_return numeric(24,8);
ALTER TABLE investment_transaction ADD COLUMN IF NOT EXISTS income_amount numeric(24,8);
ALTER TABLE investment_transaction ADD COLUMN IF NOT EXISTS idempotency_key text;
ALTER TABLE investment_transaction DROP CONSTRAINT IF EXISTS investment_transaction_transaction_type_check;
ALTER TABLE investment_transaction ADD CONSTRAINT investment_transaction_transaction_type_check
 CHECK(transaction_type IN ('purchase','sale','dividend','interest','maturity'));
ALTER TABLE investment_transaction ADD CONSTRAINT investment_income_category_check
 CHECK(income_category IS NULL OR income_category IN ('stock_dividend','etf_distribution','bond_coupon','treasury_bill_discount','other_investment_income'));
CREATE UNIQUE INDEX IF NOT EXISTS investment_transaction_owner_id_uidx ON investment_transaction(user_id,id);
CREATE UNIQUE INDEX IF NOT EXISTS investment_transaction_idempotency_uidx ON investment_transaction(user_id,idempotency_key) WHERE idempotency_key IS NOT NULL;

CREATE TABLE investment_lot (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, portfolio_id uuid NOT NULL, security_id uuid NOT NULL,
 purchase_transaction_id uuid NOT NULL, acquired_date date NOT NULL,
 quantity numeric(30,10) NOT NULL CHECK(quantity>0), remaining_quantity numeric(30,10) NOT NULL CHECK(remaining_quantity>=0),
 unit_price numeric(24,8) NOT NULL CHECK(unit_price>=0), acquisition_fees numeric(24,8) NOT NULL CHECK(acquisition_fees>=0),
 acquisition_cost numeric(24,8) NOT NULL CHECK(acquisition_cost>=0), remaining_cost_basis numeric(24,8) NOT NULL CHECK(remaining_cost_basis>=0),
 currency char(3) NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(user_id,id), UNIQUE(user_id,purchase_transaction_id),
 FOREIGN KEY(user_id,portfolio_id) REFERENCES investment_portfolio(user_id,id) ON DELETE CASCADE,
 FOREIGN KEY(user_id,security_id) REFERENCES security(user_id,id) ON DELETE CASCADE,
 FOREIGN KEY(user_id,purchase_transaction_id) REFERENCES investment_transaction(user_id,id) ON DELETE CASCADE,
 CHECK(remaining_quantity<=quantity), CHECK(remaining_cost_basis<=acquisition_cost)
);
CREATE INDEX investment_lot_fifo_idx ON investment_lot(user_id,portfolio_id,security_id,acquired_date,created_at,id) WHERE remaining_quantity>0;

CREATE TABLE investment_lot_disposal (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, sale_transaction_id uuid NOT NULL, lot_id uuid NOT NULL,
 quantity numeric(30,10) NOT NULL CHECK(quantity>0), cost_basis numeric(24,8) NOT NULL CHECK(cost_basis>=0),
 gross_proceeds numeric(24,8) NOT NULL CHECK(gross_proceeds>=0), selling_fees numeric(24,8) NOT NULL CHECK(selling_fees>=0),
 realized_gain_loss numeric(24,8) NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(user_id,sale_transaction_id,lot_id),
 FOREIGN KEY(user_id,sale_transaction_id) REFERENCES investment_transaction(user_id,id) ON DELETE CASCADE,
 FOREIGN KEY(user_id,lot_id) REFERENCES investment_lot(user_id,id) ON DELETE CASCADE
);
CREATE INDEX investment_disposal_sale_idx ON investment_lot_disposal(user_id,sale_transaction_id);

-- Backfill existing manually entered investment activity without deleting or rewriting its history.
UPDATE investment_transaction SET gross_amount=quantity*unit_price,
 cost_basis=CASE WHEN transaction_type='purchase' THEN amount ELSE cost_basis END,
 net_proceeds=CASE WHEN transaction_type='sale' THEN amount ELSE net_proceeds END
WHERE transaction_type IN ('purchase','sale');
UPDATE investment_transaction t SET gross_amount=t.amount,net_proceeds=t.amount-t.fees,income_amount=t.amount,
 income_category=CASE WHEN t.transaction_type='dividend' AND s.asset_type='etf' THEN 'etf_distribution'
 WHEN t.transaction_type='dividend' AND s.asset_type='stock' THEN 'stock_dividend'
 WHEN t.transaction_type='interest' AND s.asset_type='bond' THEN 'bond_coupon'
 WHEN t.transaction_type='interest' AND s.asset_type='treasury_bill' THEN 'treasury_bill_discount'
 ELSE 'other_investment_income' END
FROM security s WHERE t.security_id=s.id AND t.user_id=s.user_id AND t.transaction_type IN ('dividend','interest');
INSERT INTO investment_lot(user_id,portfolio_id,security_id,purchase_transaction_id,acquired_date,quantity,remaining_quantity,unit_price,acquisition_fees,acquisition_cost,remaining_cost_basis,currency)
SELECT user_id,portfolio_id,security_id,id,transaction_date,quantity,quantity,unit_price,fees,amount,amount,currency
FROM investment_transaction WHERE transaction_type='purchase';

DO $$ DECLARE sale RECORD; lot RECORD; available numeric; gross_total numeric; cost_total numeric; fee_total numeric; net_amount numeric; sale_qty_total numeric; gross_remaining numeric; fees_remaining numeric; BEGIN
 FOR sale IN SELECT * FROM investment_transaction WHERE transaction_type='sale' ORDER BY transaction_date,created_at,id LOOP
  SELECT COALESCE(SUM(remaining_quantity),0) INTO available FROM investment_lot l JOIN investment_transaction p ON p.id=l.purchase_transaction_id AND p.user_id=l.user_id
   WHERE l.user_id=sale.user_id AND l.portfolio_id=sale.portfolio_id AND l.security_id=sale.security_id AND l.remaining_quantity>0
   AND (p.transaction_date<sale.transaction_date OR (p.transaction_date=sale.transaction_date AND p.created_at<sale.created_at));
  IF available<sale.quantity THEN RAISE EXCEPTION 'Existing investment sale % predates or exceeds its FIFO purchase lots; migration 006 stopped without changing data.',sale.id; END IF;
  sale_qty_total:=sale.quantity; gross_total:=sale_qty_total*sale.unit_price; cost_total:=0; fee_total:=0; net_amount:=gross_total-sale.fees; gross_remaining:=gross_total; fees_remaining:=sale.fees;
  FOR lot IN SELECT l.*,p.transaction_date purchase_date,p.created_at purchase_created_at FROM investment_lot l JOIN investment_transaction p ON p.id=l.purchase_transaction_id AND p.user_id=l.user_id
    WHERE l.user_id=sale.user_id AND l.portfolio_id=sale.portfolio_id AND l.security_id=sale.security_id AND l.remaining_quantity>0
    AND (p.transaction_date<sale.transaction_date OR (p.transaction_date=sale.transaction_date AND p.created_at<sale.created_at))
    ORDER BY p.transaction_date,p.created_at,l.id FOR UPDATE OF l LOOP
    DECLARE allocated_qty numeric; allocated_cost numeric; allocated_gross numeric; allocated_fees numeric;
    BEGIN
      EXIT WHEN sale.quantity<=0;
      allocated_qty:=LEAST(sale.quantity,lot.remaining_quantity);
      allocated_cost:=CASE WHEN allocated_qty=lot.remaining_quantity THEN lot.remaining_cost_basis ELSE round(lot.remaining_cost_basis*allocated_qty/lot.remaining_quantity,8) END;
      IF allocated_qty=sale.quantity THEN allocated_gross:=gross_remaining; allocated_fees:=fees_remaining;
      ELSE allocated_gross:=round(gross_total*allocated_qty/sale_qty_total,8); allocated_fees:=round(sale.fees*allocated_qty/sale_qty_total,8); END IF;
      UPDATE investment_lot SET remaining_quantity=remaining_quantity-allocated_qty,remaining_cost_basis=remaining_cost_basis-allocated_cost,updated_at=now() WHERE user_id=sale.user_id AND id=lot.id;
      INSERT INTO investment_lot_disposal(user_id,sale_transaction_id,lot_id,quantity,cost_basis,gross_proceeds,selling_fees,realized_gain_loss)
       VALUES(sale.user_id,sale.id,lot.id,allocated_qty,allocated_cost,allocated_gross,allocated_fees,allocated_gross-allocated_fees-allocated_cost);
      cost_total:=cost_total+allocated_cost; fee_total:=fee_total+allocated_fees; sale.quantity:=sale.quantity-allocated_qty; gross_remaining:=gross_remaining-allocated_gross; fees_remaining:=fees_remaining-allocated_fees;
    END;
  END LOOP;
  UPDATE investment_transaction SET cost_basis=cost_total,realized_gain_loss=gross_total-sale.fees-cost_total,gross_amount=gross_total,net_proceeds=net_amount
   WHERE user_id=sale.user_id AND id=sale.id;
 END LOOP;
END $$;

CREATE TABLE investment_fixed_income_terms (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, security_id uuid NOT NULL,
 instrument_type text NOT NULL CHECK(instrument_type IN ('government_bond','corporate_bond','treasury_bill')),
 issuer text NOT NULL CHECK(length(issuer) BETWEEN 1 AND 180), principal numeric(24,8) NOT NULL CHECK(principal>0),
 purchase_price numeric(24,8) CHECK(purchase_price>=0), coupon_rate numeric(12,8) CHECK(coupon_rate>=0),
 coupon_frequency text CHECK(coupon_frequency IN ('annual','semiannual','quarterly','monthly','at_maturity','none')),
 issue_date date, maturity_date date NOT NULL, currency char(3) NOT NULL,
 interest_convention text NOT NULL CHECK(interest_convention IN ('actual_365','actual_360','30_360','discount_yield','simple_interest','unspecified')),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(user_id,security_id), UNIQUE(user_id,id),
 FOREIGN KEY(user_id,security_id) REFERENCES security(user_id,id) ON DELETE CASCADE,
 CHECK(issue_date IS NULL OR issue_date<=maturity_date)
);
CREATE TABLE investment_payment_schedule (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, terms_id uuid NOT NULL,
 payment_date date NOT NULL, expected_amount numeric(24,8) CHECK(expected_amount>=0), currency char(3) NOT NULL,
 payment_type text NOT NULL CHECK(payment_type IN ('coupon','principal','maturity','other')),
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(user_id,terms_id) REFERENCES investment_fixed_income_terms(user_id,id) ON DELETE CASCADE,
 UNIQUE(user_id,terms_id,payment_date,payment_type)
);

CREATE TABLE investment_corporate_action (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, portfolio_id uuid NOT NULL, security_id uuid NOT NULL,
 idempotency_key text NOT NULL CHECK(length(idempotency_key) BETWEEN 8 AND 160),
 action_type text NOT NULL CHECK(action_type IN ('stock_split','reverse_split','bonus_issue','rights_issue','symbol_change')),
 effective_date date NOT NULL, shares_multiplier numeric(24,10) CHECK(shares_multiplier>0), new_symbol text,
 notes text, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(user_id,idempotency_key), UNIQUE(user_id,id),
 FOREIGN KEY(user_id,portfolio_id) REFERENCES investment_portfolio(user_id,id) ON DELETE CASCADE,
 FOREIGN KEY(user_id,security_id) REFERENCES security(user_id,id) ON DELETE CASCADE,
 CHECK((action_type IN ('stock_split','reverse_split','bonus_issue') AND shares_multiplier IS NOT NULL) OR action_type NOT IN ('stock_split','reverse_split','bonus_issue')),
 CHECK(action_type<>'symbol_change' OR (new_symbol IS NOT NULL AND length(new_symbol) BETWEEN 1 AND 24))
);

DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['investment_lot','investment_lot_disposal','investment_fixed_income_terms','investment_payment_schedule','investment_corporate_action'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY %I ON %I USING(user_id=nullif(current_setting(''app.user_id'',true),'''')::uuid) WITH CHECK(user_id=nullif(current_setting(''app.user_id'',true),'''')::uuid)',t||'_owner',t);
 END LOOP;
END $$;
COMMIT;
