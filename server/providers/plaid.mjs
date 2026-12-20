import { FinancialDataProvider, ProviderError } from './contracts.mjs';
import { providerFetch, jsonPost } from './http.mjs';

const HOSTS = {sandbox:'https://sandbox.plaid.com',development:'https://development.plaid.com',production:'https://production.plaid.com'};
export const PLAID_COUNTRIES = ['US','GB','ES','NL','FR','IE','CA','DE','IT','PL','DK','NO','SE','EE','LT','LV','PT','BE','AT','FI'];

export class PlaidProvider extends FinancialDataProvider {
  constructor(config) { super('plaid'); this.config = config; this.host = HOSTS[config.env]; }
  get configured() { return Boolean(this.host && this.config.clientId && this.config.secret); }
  credentials() { if (!this.config.clientId || !this.config.secret || !this.host) throw new ProviderError(this.id,'not_configured','Plaid credentials or environment are not configured.'); return {client_id:this.config.clientId,secret:this.config.secret}; }
  async listInstitutions(country) {
    if (!PLAID_COUNTRIES.includes(country)) return [];
    const results=[]; const page=500;
    for(let offset=0;offset<10000;offset+=page){
      const {body}=await providerFetch(this.id,`${this.host}/institutions/get`,jsonPost({...this.credentials(),country_codes:[country],count:page,offset,options:{products:['transactions'],include_optional_metadata:true}}));
      const batch=Array.isArray(body.institutions)?body.institutions:[];
      results.push(...batch.filter(i=>Array.isArray(i.products)&&i.products.includes('transactions')).map(i=>({provider:this.id,providerInstitutionId:i.institution_id,name:i.name,countryCodes:i.country_codes||[],logo:i.logo||null,capabilities:['accounts','balances','transactions'],directoryListed:true,connectable:this.config.env!=='sandbox'&&i.connection_availability==='SUPPORTED',connectionAvailability:this.config.env==='sandbox'?'SANDBOX_TEST_FIXTURE':i.connection_availability||'UNKNOWN'})));
      if(batch.length<page||results.length>=body.total)break;
    }
    return results;
  }
  async createConnectionSession({userId,country,webhook}) {
    if(!userId||!country)throw new ProviderError(this.id,'invalid_input','User and country are required.');
    const {body}=await providerFetch(this.id,`${this.host}/link/token/create`,jsonPost({...this.credentials(),client_name:'T-Cash',language:'en',country_codes:[country],user:{client_user_id:String(userId)},products:['transactions'],webhook}));
    return {provider:this.id,launchToken:body.link_token,expiresAt:body.expiration};
  }
  async exchangeAuthorization({publicToken}) {
    if(!publicToken)throw new ProviderError(this.id,'invalid_input','Plaid public token is required.');
    const {body}=await providerFetch(this.id,`${this.host}/item/public_token/exchange`,jsonPost({...this.credentials(),public_token:publicToken}));
    return {providerConnectionId:body.item_id,secret:body.access_token};
  }
  async getAccounts({secret}) {
    const {body}=await providerFetch(this.id,`${this.host}/accounts/get`,jsonPost({...this.credentials(),access_token:secret}));
    return (body.accounts||[]).map(a=>({providerAccountId:a.account_id,name:a.name,officialName:a.official_name||null,type:a.type,subtype:a.subtype,currency:a.balances?.iso_currency_code||a.balances?.unofficial_currency_code||null,currentBalance:a.balances?.current??null,availableBalance:a.balances?.available??null,mask:a.mask||null}));
  }
  async syncTransactions({secret},_account,cursor=null) {
    let next=cursor,hasMore=true; const added=[],modified=[],removed=[]; let pages=0;
    while(hasMore&&pages++<100){
      const {body}=await providerFetch(this.id,`${this.host}/transactions/sync`,jsonPost({...this.credentials(),access_token:secret,cursor:next||undefined,options:{include_personal_finance_category:true}}));
      added.push(...(body.added||[]));modified.push(...(body.modified||[]));removed.push(...(body.removed||[]));next=body.next_cursor;hasMore=Boolean(body.has_more);
    }
    if(hasMore)throw new ProviderError(this.id,'pagination_limit','Transaction sync exceeded the safety page limit.',true);
    return {added:added.map(mapPlaidTransaction),modified:modified.map(mapPlaidTransaction),removed:removed.map(t=>t.transaction_id),cursor:next};
  }
  async refresh({secret}) { await providerFetch(this.id,`${this.host}/transactions/refresh`,jsonPost({...this.credentials(),access_token:secret})); return {requested:true}; }
  async revoke({secret}) { await providerFetch(this.id,`${this.host}/item/remove`,jsonPost({...this.credentials(),access_token:secret})); return {revoked:true}; }
}

function mapPlaidTransaction(t){return {providerTransactionId:t.transaction_id,accountId:t.account_id,date:t.date,authorizedDate:t.authorized_date||null,name:t.merchant_name||t.name,description:t.original_description||t.name,amount:Math.abs(Number(t.amount)),direction:Number(t.amount)<0?'income':'expense',currency:t.iso_currency_code||t.unofficial_currency_code||null,pending:Boolean(t.pending),pendingTransactionId:t.pending_transaction_id||null,category:t.personal_finance_category?.primary||null};}
