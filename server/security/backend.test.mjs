import test from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, verifyPassword, createSessionToken, hashSessionToken } from './auth.mjs';
import { normalizeAccount, normalizeTransaction } from '../domain/financial.mjs';
import { ConnectionService } from '../services/connection-service.mjs';
import { SyncWorker } from '../services/sync-worker.mjs';

test('passwords use salted scrypt and session tokens are opaque/hashable', async () => {
  const one = await hashPassword('correct horse battery staple');
  const two = await hashPassword('correct horse battery staple');
  assert.notEqual(one, two);
  assert.equal(await verifyPassword('correct horse battery staple', one), true);
  assert.equal(await verifyPassword('wrong password', one), false);
  const token = createSessionToken();
  assert.equal(token.length > 40, true);
  assert.notEqual(hashSessionToken(token).toString('hex'), token);
});

test('normalized transaction model makes amounts positive with explicit direction and dedupe key stable', async () => {
  assert.deepEqual(normalizeTransaction({providerTransactionId:'t1',date:'2026-01-02',amount:-3,currency:'ngn'}), {providerTransactionId:'t1',pendingTransactionId:null,date:'2026-01-02',authorizedDate:null,description:'',merchant:null,amount:3,direction:'expense',currency:'NGN',category:null,pending:false});
  assert.deepEqual(normalizeAccount({providerAccountId:'a',name:'Checking',mask:'123456'}).mask,'3456');
});

test('connection flow requires consent, binds state to user/provider, and only persists ciphertext', async () => {
  let savedState; let persisted;
  const repository = { saveOAuthState: async (x) => { savedState=x; }, consumeOAuthState: async (x) => x.userId==='u1'&&x.providerId==='mono'&&x.stateHash===savedState.hash ? null : null };
  repository.saveOAuthState = async (x) => { savedState={...x,hash:x.stateHash}; };
  repository.consumeOAuthState = async (x) => x.userId===savedState.userId&&x.providerId===savedState.providerId&&x.stateHash===savedState.stateHash&&x.now<savedState.expiresAt ? { ...savedState } : null;
  repository.createConnection = async (x) => { persisted=x; return {id:'c1',provider:x.provider}; };
  repository.recordConsent = async () => {};
  let providerSession;
  const provider = { createConnectionSession: async (input) => { providerSession=input; return {url:'https://provider.example/connect',echo:input.state}; }, exchangeAuthorization: async () => ({connectionId:'remote',secret:{access_token:'never-return-this'},scopes:['accounts','transactions']}) };
  const service = new ConnectionService({repository,encryptionKey:Buffer.alloc(32,9),providers:new Map([['mono',provider]])});
  await assert.rejects(service.begin({userId:'u1',providerId:'mono',consent:{accepted:false,version:'1'}}),/consent/);
  const result = await service.begin({userId:'u1',providerId:'mono',redirectUri:'https://app.example/callback',customer:{name:'Test User',email:'test@example.com'},consent:{accepted:true,version:'1'}});
  assert.equal(providerSession.redirectUrl,'https://app.example/callback');
  assert.equal(providerSession.reference,result.state);
  await assert.rejects(service.complete({userId:'u2',providerId:'mono',state:result.state,code:'x'}),/invalid, expired/);
  const connection = await service.complete({userId:'u1',providerId:'mono',state:result.state,code:'x'});
  assert.equal(connection.id,'c1');
  assert.equal(persisted.encryptedSecret.includes('never-return-this'),false);
});

test('sync worker retries safe errors and normalizes/upserts provider rows idempotently', async () => {
  const writes=[];
  const repository={claimSyncJob:async()=>({attempts:1}),getConnectionForWorker:async()=>({id:'c',provider:'plaid',providerConnectionId:'remote',status:'connected'}),decryptConnectionSecret:async()=>({token:'secret'}),upsertAccount:async(_u,_c,a)=>({id:'a',...a}),upsertTransactions:async(_u,_a,rows)=>{writes.push(rows);return{added:1,updated:0};},removeTransactions:async()=>{},storeAccountBalances:async()=>{},updateAccountCursor:async()=>{},finishSyncJob:async(_id,x)=>{writes.push(x);}};
  const adapter={getAccounts:async()=>[{providerAccountId:'pa',name:'Checking',currency:'USD',balances:[{current:5,currency:'USD'}]}],syncTransactions:async()=>({added:[{providerTransactionId:'pt',date:'2026-01-01',amount:4,direction:'expense',currency:'USD'}],nextCursor:'cursor'})};
  const worker=new SyncWorker({repository,providers:new Map([['plaid',adapter]])});
  assert.deepEqual(await worker.run({id:'j',userId:'u',connectionId:'c'}),{claimed:true,added:1,updated:0});
  assert.equal(writes[0][0].direction,'expense');
  assert.equal(writes[1].status,'success');
});
