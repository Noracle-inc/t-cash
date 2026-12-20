export const PROVIDER_IDS = Object.freeze(['plaid','mono','saltedge','tink','truelayer']);

export class ProviderError extends Error {
  constructor(provider, code, message, retryable = false) {
    super(message); this.name = 'ProviderError'; this.provider = provider; this.code = code; this.retryable = retryable;
  }
}

export class FinancialDataProvider {
  constructor(id) { this.id = id; }
  async listInstitutions(_country) { throw new ProviderError(this.id,'not_implemented','Institution discovery is not implemented.'); }
  async createConnectionSession(_input) { throw new ProviderError(this.id,'not_configured','Connection flow is not configured.'); }
  async exchangeAuthorization(_input) { throw new ProviderError(this.id,'not_configured','Authorization exchange is not configured.'); }
  async getAccounts(_connection) { throw new ProviderError(this.id,'not_configured','Account retrieval is not configured.'); }
  async syncTransactions(_connection,_account,_cursor) { throw new ProviderError(this.id,'not_configured','Transaction sync is not configured.'); }
  async refresh(_connection) { throw new ProviderError(this.id,'not_configured','Refresh is not configured.'); }
  async revoke(_connection) { throw new ProviderError(this.id,'not_configured','Disconnect is not configured.'); }
}

export const connectionCapabilities = Object.freeze({
  accountInformation: true, balances: true, transactions: true,
  paymentInitiation: false, transfers: false, withdrawals: false
});
