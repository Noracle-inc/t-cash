import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { decryptSecret, encryptSecret, parseEncryptionKey } from './encryption.mjs';

test('provider secret envelope encrypts and decrypts using AES-GCM',()=>{const key=randomBytes(32);const value=encryptSecret('sandbox-access-token',key);assert.notEqual(value,'sandbox-access-token');assert.equal(decryptSecret(value,key),'sandbox-access-token');});
test('encrypted secret rejects a wrong key and tampering',()=>{const envelope=encryptSecret('private-token',randomBytes(32));assert.throws(()=>decryptSecret(envelope,randomBytes(32)));const pieces=envelope.split('.');pieces[3]=Buffer.from('tampered').toString('base64url');assert.throws(()=>decryptSecret(pieces.join('.'),Buffer.alloc(32)));});
test('encryption key must be 32 bytes',()=>{assert.throws(()=>parseEncryptionKey('not-a-key'),/32-byte/);});
