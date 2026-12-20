# T-Cash

T-Cash is an early personal-finance app. The current increment provides a responsive dashboard, in-session CSV transaction review and edits, CSV export, date and currency filters, monthly budget tracking, manual accounts and a transparent Safe-to-Spend calculation. A provider API discovers institutions from configured provider directories; it does not imply that a user account is connected.

## Run locally

Requires Node.js 22 or newer and npm.

```sh
npm install
npm run dev
```

In a second terminal, start the local provider API with `npm run api`. Copy `.env.example` to `.env` and add approved test credentials for the provider directory you are testing. Without credentials, the app reports providers as unavailable and does not fabricate directory data. Do not use production credentials for local development.

### PostgreSQL development

Install and start [Postgres.app](https://postgresapp.com/), create the local database, then configure the ignored `.env` file:

```sh
createdb tcash_dev
```

Use a restricted, non-superuser role for `DATABASE_URL`. Use `MIGRATION_DATABASE_URL` only for a schema-owner role when running migrations. `TEST_DATABASE_URL` can point to a restricted local role for PostgreSQL integration tests; when omitted, the tests use `DATABASE_URL`.

For local Mono sandbox UI work only, `DEV_AUTH_BYPASS=true` is accepted only when `NODE_ENV` is not production, `MONO_ENV=sandbox`, and `DATABASE_URL` points to localhost. It maps requests to a dedicated synthetic development user; it cannot access registered users' rows. Keep it `false` in `.env.example` and never enable it in deployed environments. Session login remains available when the flag is off.

```sh
npm run db:migrate
npm test
```

The migration command loads `.env`, applies files in numeric order, and records completed migrations in `schema_migration`; a repeat run skips applied files. Keep `.env` private and do not commit local credentials. The verified local database used PostgreSQL 18.7. Integration tests must use a role without superuser or `BYPASSRLS` privileges.

Run the calculation/import tests with `npm test`. Create a production frontend build with `npm run build`.

## Current data behavior

- Cash flow calculations are isolated by transaction currency and use that currency's minor unit; there is no implicit FX conversion. Income refunds/reversals are displayed separately from ordinary income and spending. Opposite entries are excluded as internal transfers only when both identify different owned accounts, currency and amount match to the currency minor unit, dates are within three days, and at least one row is transfer-labelled. An incoming matched transfer to a savings account is reported as a savings contribution; transfers without a reliable pair remain in recorded inflow/outflow totals.
- The overview supports fixed and custom inclusive date ranges, six and twelve month comparisons, and category totals derived from the same filtered records. The API's paginated transaction list is loaded before charting; provider event IDs are deduplicated in storage and repeated transaction IDs are counted once in analysis. Re-importing the exact same CSV is blocked for the current tab session. Overlapping or modified CSV statements cannot be safely deduplicated without source transaction IDs, so review them before relying on totals.

- Manual investment portfolios are stored in PostgreSQL and scoped to the signed-in user. The current investment section supports portfolios and purchase, sale, dividend, and interest entries, plus transaction deletion. Market value and returns are deliberately shown as unavailable until a permitted market-price feed is configured. No trading, payments, withdrawals, or transfers are available.
- Investment transaction values use PostgreSQL `numeric`; purchase and sale totals are computed in SQL decimal arithmetic. The current release does not yet calculate realized/unrealized return, portfolio snapshots, currency conversion, declared assets, or liabilities outside the existing account model.

- CSV rows are parsed in the browser and held in application memory. They are lost on reload or when the tab is closed; there is no server upload or persistent store.
- Supported CSV columns: `Date`, `Description` (or Details/Memo/Merchant/Narration), and `Amount`, or `Debit` and `Credit`.
- Amounts should be signed for the single Amount column: positive for inflows, negative for outflows. Debit/Credit columns are interpreted as positive values in their respective columns.
- Imported rows are labelled as statement imports and are not verified bank data.
- CSV-imported records and planning values remain in app memory only. Reloading clears imported rows; use CSV export before closing if you need a copy.
- Manually created accounts, their balance snapshots, and manually entered transactions persist in PostgreSQL under the signed-in user's account. Account and manual transaction edits/deletions are owner-scoped. Manual records are user-entered and are not verified bank data.
- Imported CSV transaction edits remain in the current tab; manually entered transaction categories are persisted when changed.
- Transfer labels are candidates only. They remain in cash-flow totals unless the user verifies matching owned accounts; no paired-account transfer engine exists yet.
- Currency selection filters the current totals by code. The importer currently assigns the selected code, defaulting to NGN; it does not read currency fields from CSV or convert currencies.
- Monthly budget progress is calculated from this calendar month's imported outflows in the chosen currency. Safe-to-Spend is `manually entered available balance - upcoming bills - reserve`, floored at zero; it displays no number until a balance is provided.
- Institution discovery is live through Plaid `/institutions/get` for the countries currently listed by its API, and Mono `/v3/institutions?scope=financial_data` for its current financial-data directory. Results are filtered to account-information product availability. No static list is represented as a live bank connection.
- Institution discovery adapters are present for Plaid, Mono, Salt Edge, Tink and TrueLayer. The API merges exact normalized institution-name/country duplicates while preserving each provider's directory and availability status. Results are cached in process memory for up to six hours with stale-cache fallback. A provider directory listing is not a verified production connection.
- Plaid adapter operations include transaction-only Link token creation, public token exchange, accounts, transaction sync cursors, refresh and item removal. Mono operations include hosted-link initiation, authorization-code exchange, account details, paginated transactions, real-time balance refresh and unlink. Salt Edge/Tink/TrueLayer adapters currently implement directory discovery; Tink and TrueLayer include authorization URL/token helpers. These provider classes are not exposed as authenticated user API routes yet.
- The UI supports persistent manual account and transaction CRUD, manual-input Safe-to-Spend, CSV import/export, and transaction search/date/category/account filters. CSV imports and planning values remain in browser memory.

## Banking and security status

The local API provides registration/login/logout/current-session routes and authenticated account, balance and transaction reads plus manual account/transaction CRUD backed by PostgreSQL. Financial queries run in transactions with a transaction-local user identity and row-level security. Provider connection creation/callback routes, encrypted-token repository wiring, webhooks, and a durable worker scheduler are not complete. CSV imports and planning values remain in browser memory. Do not treat the implementation as production-ready or connect a personal account.

Before any live connection, complete the remaining authenticated connection and callback routes, persist one-time OAuth state and consent, wire encrypted provider material to storage, connect callbacks to account/transaction persistence and sync-history writes, verify webhooks, implement reconnection/disconnection/deletion, and test each approved sandbox. Credentials and provider/business approvals are not present in this repository/environment. No provider connection route is enabled.

## Provider notes

- Plaid directory and Link docs: [institution API](https://plaid.com/docs/api/institutions/), [Link API](https://plaid.com/docs/api/link/). Sandbox listings are test fixtures and are never labeled live-connectable.
- Mono docs: [financial-data directory](https://docs.mono.co/api/miscellaneous/bank-coverage), [Connect integration](https://docs.mono.co/docs/financial-data/integration-guide). The app does not collect institution passwords or identity numbers.
- Salt Edge docs: [v6 provider directory](https://docs.saltedge.com/v6/api_reference/). A service key and provider/customer approval are required for customer connections.
- Tink docs: [provider scopes](https://docs.tink.com/enterprise/api/connector), [Tink Link web flow](https://docs.tink.com/entries/articles/setup-and-integrate-transactions). Market/product access is account-dependent.
- TrueLayer docs: [provider directory](https://docs.truelayer.com/reference/getproviders), [Data API](https://docs.truelayer.com/docs/data-api-basics). Coverage and enabled providers depend on client/market access.

These notes are implementation pointers, not claims of provider approval, regional coverage, production readiness or pricing.

### Investment market-data research

Kobo Terminal documents NGX equities, ETFs, delayed pricing, history tiers and API limits; it also states that public endpoint access does not itself grant commercial redistribution rights. Its free Personal tier is described for personal use, so T-Cash has not integrated it or redistributed prices. Confirm written commercial use and redistribution terms before choosing a tier. See [Kobo API](https://koboterminal.com/api) and [Kobo plans](https://koboterminal.com/docs/plans).

NGN Market advertises NGX and US market-data APIs, including equities and FX. Coverage, accuracy, service levels, pricing and redistribution rights for T-Cash's specific use still require direct review. No credentials or successful integration test are present, so it is not integrated. See [NGN Market API](https://ngnmarket.com/features/api) and [API pricing](https://ngnmarket.com/pricing/api).

The current database schema and adapter direction leave room for price and FX providers, but no exchange rate is assumed and no placeholder price is generated.
