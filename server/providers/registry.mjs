import { PlaidProvider } from './plaid.mjs';
import { MonoProvider } from './mono.mjs';
import { SaltEdgeProvider } from './saltedge.mjs';
import { TinkProvider } from './tink.mjs';
import { TrueLayerProvider } from './truelayer.mjs';

export function createProviderRegistry(env=process.env){return new Map([
 ['plaid',new PlaidProvider({clientId:env.PLAID_CLIENT_ID,secret:env.PLAID_SECRET,env:env.PLAID_ENV||'sandbox'})],
 ['mono',new MonoProvider({secretKey:env.MONO_API_KEY})],
 ['saltedge',new SaltEdgeProvider({appId:env.SALTEDGE_APP_ID,secret:env.SALTEDGE_SECRET})],
 ['tink',new TinkProvider({clientId:env.TINK_CLIENT_ID,clientSecret:env.TINK_CLIENT_SECRET})],
 ['truelayer',new TrueLayerProvider({clientId:env.TRUELAYER_CLIENT_ID,clientSecret:env.TRUELAYER_CLIENT_SECRET,environment:env.TRUELAYER_ENV||'sandbox'})]
]);}
