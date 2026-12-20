import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { createProviderRegistry } from './providers/registry.mjs';
import { ProviderError, connectionCapabilities } from './providers/contracts.mjs';
import { groupDuplicateInstitutions, InstitutionDirectoryCache } from './providers/directory.mjs';
import { parseEncryptionKey } from './security/encryption.mjs';
import { createDatabasePool } from './db/pool.mjs';
import { createAppRoutes } from './http/app-routes.mjs';

try { const data=readFileSync(new URL('../.env',import.meta.url),'utf8');for(const line of data.split(/\r?\n/)){const m=line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);if(m&&process.env[m[1]]===undefined)process.env[m[1]]=m[2].replace(/^(['"])(.*)\1$/,'$2');}} catch { /* optional local env file */ }

const port=Number(process.env.API_PORT||8787);
const providers=createProviderRegistry(process.env);
let encryptionKey=null;try{if(process.env.DATA_ENCRYPTION_KEY)encryptionKey=parseEncryptionKey(process.env.DATA_ENCRYPTION_KEY);}catch{console.error('DATA_ENCRYPTION_KEY is invalid; provider connections are disabled.');}
const directoryCache=new InstitutionDirectoryCache();
const rateLimits=new Map();
let pool=null;
if(process.env.DATABASE_URL){try{pool=await createDatabasePool(process.env);}catch(error){console.error('Database pool unavailable:',error.message);}}
const appRoutes=createAppRoutes(pool,{providers,encryptionKey});

function send(res,status,payload){res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer'});res.end(JSON.stringify(payload));}
async function getDirectory(providerId,country){const key=`${providerId}:${country}`;const fresh=directoryCache.fresh(key);if(fresh)return fresh;const stale=directoryCache.get(key);const provider=providers.get(providerId);if(!provider)throw new ProviderError(providerId,'unsupported_provider','Unknown bank data provider.');if(!provider.configured)throw new ProviderError(providerId,'not_configured',`${providerId} institution discovery is not configured for this server.`);try{const institutions=await provider.listInstitutions(country);const data={provider:providerId,country,institutions,updatedAt:new Date().toISOString(),mode:providerId==='plaid'?(process.env.PLAID_ENV||'sandbox'):'provider-managed'};directoryCache.set(key,data);return {...data,cached:false,stale:false};}catch(error){if(stale)return {...stale,stale:true};throw error;}}

const server=createServer(async(req,res)=>{
  const allowedOrigin=process.env.APP_ORIGIN||'http://localhost:5173';
  const origin=req.headers.origin;
  if(origin&&origin===allowedOrigin){res.setHeader('access-control-allow-origin',allowedOrigin);res.setHeader('vary','Origin');}
  res.setHeader('access-control-allow-methods','GET, POST, DELETE, OPTIONS');
  res.setHeader('access-control-allow-headers','content-type');
  if(req.method==='OPTIONS'){res.writeHead(204);return res.end();}
  const url=new URL(req.url||'/',`http://${req.headers.host||'localhost'}`);
  if(await appRoutes(req,res,url))return;
  if(req.method==='GET'&&url.pathname==='/api/health'){
    const configured=[...providers.entries()].filter(([,p])=>p.configured).map(([id])=>id);
    const monoConnectionConfigured=Boolean(encryptionKey&&providers.get('mono')?.configured&&process.env.MONO_WEBHOOK_SECRET&&process.env.MONO_REDIRECT_URL);
    return send(res,200,{ok:true,configuredProviders:configured,adapterOperations:configured,databaseConfigured:Boolean(process.env.DATABASE_URL),connectionRoutesEnabled:monoConnectionConfigured,productionReady:false});
  }
  if(req.method!=='GET'||url.pathname!=='/api/coverage')return send(res,404,{error:'not_found'});
  const ip=req.socket.remoteAddress||'unknown';const now=Date.now();let quota=rateLimits.get(ip);if(!quota||now-quota.since>60_000){quota={since:now,count:0};rateLimits.set(ip,quota);}if(++quota.count>60)return send(res,429,{error:'rate_limited'});
  const country=(url.searchParams.get('country')||'').toUpperCase();const requested=(url.searchParams.get('provider')||'all').toLowerCase();
  if(!/^[A-Z]{2}$/.test(country))return send(res,400,{error:'invalid_country_code'});
  const ids=requested==='all'?[...providers.keys()]:[requested];if(ids.some(id=>!providers.has(id)))return send(res,400,{error:'unsupported_provider'});
  const enabled=ids.filter(id=>providers.get(id).configured);const unavailable=ids.filter(id=>!providers.get(id).configured);
  const results=await Promise.allSettled(enabled.map(id=>getDirectory(id,country)));
  const successful=results.filter(r=>r.status==='fulfilled').map(r=>r.value);const failures=results.filter(r=>r.status==='rejected').map((r,index)=>({provider:enabled[index],message:r.reason instanceof ProviderError?r.reason.message:'Provider directory unavailable.'}));
  const merged=groupDuplicateInstitutions(successful.flatMap(r=>r.institutions));
  const notices=[...unavailable.map(p=>`${p} is not configured.`),...failures.map(f=>`${f.provider}: ${f.message}`),...successful.filter(r=>r.provider==='plaid'&&r.mode==='sandbox').map(()=>`Plaid Sandbox directory entries are test fixtures, not real banks or live connectable institutions.`)];
  return send(res,200,{country,providers:successful.map(r=>({id:r.provider,mode:r.mode,updatedAt:r.updatedAt,cached:r.cached,stale:Boolean(r.stale)})),institutions:merged,listedCount:merged.length,connectableCount:merged.filter(i=>i.connectableProviders.length).length,capabilities:connectionCapabilities,notices,stale:successful.some(r=>r.stale),updatedAt:successful.length?successful.map(r=>r.updatedAt).sort().at(-1):null});
});

server.listen(port,'127.0.0.1',()=>console.log(`T-Cash provider API listening on 127.0.0.1:${port}`));
