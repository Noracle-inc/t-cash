import { FinancialDataProvider, ProviderError } from './contracts.mjs';
import { providerFetch } from './http.mjs';

const API='https://www.saltedge.com/api/v6';
export class SaltEdgeProvider extends FinancialDataProvider {
  constructor(config){super('saltedge');this.config=config;}
  get configured(){return Boolean(this.config.appId&&this.config.secret);}
  async listInstitutions(country){if(!this.configured)throw new ProviderError(this.id,'not_configured','Salt Edge service API credentials are not configured.');const rows=[];let fromId=null;for(let page=0;page<100;page++){const u=new URL(`${API}/providers`);u.searchParams.set('country_code',country);u.searchParams.set('include_ais_fields','true');u.searchParams.set('exclude_inactive','true');u.searchParams.set('include_sandboxes','false');u.searchParams.set('supported_product','ais');u.searchParams.set('per_page','100');if(fromId)u.searchParams.set('from_id',fromId);const {body}=await providerFetch(this.id,u,{headers:{accept:'application/json','App-id':this.config.appId,'Secret':this.config.secret}});const batch=body.data||[];rows.push(...batch.map(i=>({provider:this.id,providerInstitutionId:String(i.code),name:i.name,countryCodes:[i.country_code],logo:i.logo_url||null,capabilities:(i.supported_fetch_scopes||[]).filter(x=>['accounts','balance','transactions'].includes(x)),directoryListed:true,connectable:false,connectionAvailability:i.status||'PROVIDER_LISTED_NOT_VERIFIED'})));fromId=body.meta?.next_id;if(!fromId||batch.length===0)break;if(page===99)throw new ProviderError(this.id,'pagination_limit','Salt Edge directory pagination exceeded its safety limit.',true);}return rows;}
}
