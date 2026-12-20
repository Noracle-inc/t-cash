import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterConnectable, normalizePlaidInstitution, PLAID_COUNTRIES } from './providers.ts';

test('institution discovery filters by country, connection health and read-only transaction product', () => {
  const data = [
    normalizePlaidInstitution({institution_id:'a',name:'Available Bank',country_codes:['US'],products:['transactions'],connection_availability:'SUPPORTED'}),
    normalizePlaidInstitution({institution_id:'b',name:'Not Connected',country_codes:['US'],products:['transactions'],connection_availability:'NOT_SUPPORTED'}),
    normalizePlaidInstitution({institution_id:'c',name:'No Transactions',country_codes:['US'],products:['auth'],connection_availability:'SUPPORTED'})
  ];
  assert.deepEqual(filterConnectable(data, 'US').map(x => x.id), ['a']);
  assert.equal(filterConnectable(data, 'GB').length, 0);
});

test('country input allowlist follows currently documented Plaid API codes', () => {
  assert.equal(PLAID_COUNTRIES.has('US'), true);
  assert.equal(PLAID_COUNTRIES.has('NG'), false);
});
