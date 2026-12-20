import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateBudgetUsage, calculateCashFlow, calculateSafeToSpend, filterTransactionsByDate, groupCashFlowByMonth, parseStatementCsv, summarize } from './finance.ts';

test('imports common signed amount statement rows and summarizes income and expenses', () => {
  const rows = parseStatementCsv('Date,Description,Amount\n2026-11-01,Salary,250000\n2026-11-02,Shoprite,-12000');
  assert.equal(rows.length, 2);
  assert.equal(rows[1].category, 'Groceries');
  assert.deepEqual(summarize(rows), { income: 250000, expenses: 12000, net: 238000, count: 2, transfers:0, refunds:0, savingsContributions:0 });
});

test('rejects a statement without recognizable columns', () => {
  assert.throws(() => parseStatementCsv('foo,bar\na,b'), /Required columns/);
});

test('safe-to-spend requires a balance and subtracts bills and reserve without going negative', () => {
  assert.equal(calculateSafeToSpend(null, 100, 50), null);
  assert.equal(calculateSafeToSpend(250000, 90000, 35000), 125000);
  assert.equal(calculateSafeToSpend(100, 200, 50), 0);
});

test('budget usage is bounded and unset budgets are not reported as zero percent', () => {
  assert.equal(calculateBudgetUsage(50, 0), null);
  assert.equal(calculateBudgetUsage(125, 100), 100);
  assert.equal(calculateBudgetUsage(35, 100), 35);
});

const row=(id,overrides={})=>({id,date:'2026-12-10',description:'Entry',merchant:'Entry',amount:0,currency:'NGN',direction:'expense',category:'Other',status:'posted',source:'manual entry',...overrides});

test('matched own-account transfers are excluded and savings contributions remain distinct',()=>{
  const flow=calculateCashFlow([
    row('salary',{description:'Salary',amount:100,direction:'income',category:'Income',account:'checking'}),
    row('food',{description:'Food',amount:20,category:'Groceries',account:'checking'}),
    row('move-out',{description:'Transfer to savings',amount:30,category:'Transfers',account:'checking',date:'2026-12-10'}),
    row('move-in',{description:'Transfer from checking',amount:30,direction:'income',category:'Income',account:'savings',accountType:'savings',date:'2026-12-11'})
  ]);
  assert.equal(flow.income,100);assert.equal(flow.expenses,20);assert.equal(flow.net,80);assert.equal(flow.transfers,0);assert.equal(flow.savingsContributions,30);
  assert.deepEqual(flow.categories,{Groceries:20});
});

test('refunds and reversals are tracked separately from income and spending',()=>{
  const flow=calculateCashFlow([
    row('salary',{amount:50,direction:'income',category:'Income'}),
    row('purchase',{amount:12,category:'Groceries'}),
    row('refund',{description:'Shoprite refund',merchant:'Shoprite refund',amount:2,direction:'income',category:'Other'})
  ]);
  assert.equal(flow.income,50);assert.equal(flow.expenses,12);assert.equal(flow.refunds,2);assert.equal(flow.net,40);assert.deepEqual(flow.categories,{Groceries:12});
});

test('duplicate transaction ids are counted once and mixed currencies cannot be aggregated',()=>{
  const a=row('same',{amount:10,direction:'income',currency:'USD'});
  assert.equal(calculateCashFlow([a,{...a}]).income,10);
  assert.throws(()=>calculateCashFlow([a,row('eur',{amount:2,currency:'EUR'})]),/separately for each currency/);
  for(const currency of ['NGN','USD','GBP','EUR'])assert.equal(calculateCashFlow([row(currency,{currency,amount:1.25,direction:'income'})]).income,1.25);
  assert.equal(calculateCashFlow([row('yen',{currency:'JPY',amount:100,direction:'income'})]).income,100);
});

test('date ranges include both boundary dates and reject invalid ranges',()=>{
  const rows=[row('before',{date:'2026-11-30'}),row('start',{date:'2026-12-01'}),row('end',{date:'2026-12-31'}),row('after',{date:'2027-01-01'})];
  assert.deepEqual(filterTransactionsByDate(rows,'2026-12-01','2026-12-31').map(x=>x.id),['start','end']);
  assert.throws(()=>filterTransactionsByDate(rows,'2026-12-31','2026-12-01'),/valid date range/);
  assert.throws(()=>filterTransactionsByDate(rows,'2026-02-30','2026-03-01'),/valid date range/);
});

test('empty periods return zero totals and no categories',()=>{
  assert.deepEqual(calculateCashFlow([]),{income:0,expenses:0,refunds:0,transfers:0,savingsContributions:0,internalTransferIds:new Set(),refundIds:new Set(),net:0,categories:{}});
});

test('six and twelve month buckets include the current month and respect month boundaries',()=>{
  const rows=[row('jun',{date:'2026-06-30',amount:1,direction:'income'}),row('jul',{date:'2026-07-01',amount:2,direction:'income'}),row('dec',{date:'2026-12-31',amount:3,direction:'income'})];
  const six=groupCashFlowByMonth(rows,6,{anchorDate:'2026-12-13'}),twelve=groupCashFlowByMonth(rows,12,{anchorDate:'2026-12-13'});
  assert.equal(six.length,6);assert.equal(six[0].key,'2026-07');assert.equal(six[0].income,2);assert.equal(six.at(-1).income,3);
  assert.equal(twelve.length,12);assert.equal(twelve[0].key,'2026-01');assert.equal(twelve[5].income,1);
});

test('custom month buckets retain inclusive bounds and use full history to exclude transfer counterpart',()=>{
  const outgoing=row('out',{date:'2026-11-30',amount:25,category:'Transfers',account:'checking'});
  const incoming=row('in',{date:'2026-12-01',amount:25,direction:'income',category:'Income',account:'savings',accountType:'savings'});
  const grouped=groupCashFlowByMonth([incoming],6,{startDate:'2026-12-01',endDate:'2026-12-31',transferContextTransactions:[outgoing,incoming]});
  assert.deepEqual(grouped,[{key:'2026-12',income:0,spending:0,refunds:0}]);
});

test('edited and deleted transaction sets immediately recalculate totals, and categories reconcile',()=>{
  const original=[row('food',{amount:10,category:'Groceries'}),row('rent',{amount:20,category:'Housing'})];
  assert.equal(calculateCashFlow(original).expenses,30);
  const edited=[{...original[0],amount:12},original[1]];assert.equal(calculateCashFlow(edited).expenses,32);
  const deleted=edited.filter(t=>t.id!=='rent'),result=calculateCashFlow(deleted);assert.equal(result.expenses,12);assert.equal(Object.values(result.categories).reduce((a,b)=>a+b,0),result.expenses);
});
