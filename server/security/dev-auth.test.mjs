import test from 'node:test';
import assert from 'node:assert/strict';
import { isLocalSandboxAuthBypassEnabled } from './dev-auth.mjs';

const local={DEV_AUTH_BYPASS:'true',NODE_ENV:'development',MONO_ENV:'sandbox',DATABASE_URL:'postgresql://tcash_app@127.0.0.1/tcash_dev'};
test('auth bypass is available only for explicit local Mono sandbox development',()=>{
  assert.equal(isLocalSandboxAuthBypassEnabled(local),true);
  assert.equal(isLocalSandboxAuthBypassEnabled({...local,NODE_ENV:'production'}),false);
  assert.equal(isLocalSandboxAuthBypassEnabled({...local,MONO_ENV:'production'}),false);
  assert.equal(isLocalSandboxAuthBypassEnabled({...local,DATABASE_URL:'postgresql://db.example.com/tcash'}),false);
  assert.equal(isLocalSandboxAuthBypassEnabled({...local,DEV_AUTH_BYPASS:'false'}),false);
});
