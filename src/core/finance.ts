export type Transaction = {
  id: string; date: string; description: string; merchant: string; amount: number;
  currency: string; direction: 'income' | 'expense'; category: string;
  status: 'posted' | 'pending'; source: 'statement import' | 'manual entry' | 'provider connection'; account?: string; accountType?:string;
};

const rules: Array<[string, RegExp]> = [
  ['Housing', /rent|landlord|property/i], ['Utilities', /electric|power|water|internet|airtime|utility/i],
  ['Groceries', /grocery|market|supermarket|foodco|shoprite/i], ['Transport', /uber|bolt|fuel|transport|bus|taxi/i],
  ['Dining', /restaurant|cafe|eatery|food|pizza/i], ['Healthcare', /pharmacy|hospital|clinic|medical/i],
  ['Education', /school|tuition|university|course/i], ['Subscriptions', /netflix|spotify|subscription|icloud/i],
  ['Bank charges', /bank charge|maintenance fee|commission|stamp duty/i],
  ['Transfers', /transfer|xfer|top.?up/i], ['Income', /salary|payroll|wages/i]
];

export function categorise(description: string, amount: number): string {
  for (const [category, pattern] of rules) if (pattern.test(description)) return category;
  return amount < 0 ? 'Other' : 'Other';
}

function parseDate(value: string): string | null {
  const text = value.trim();
  if (!text) return null;
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
}

function parseCsvLine(line: string): string[] {
  const out: string[] = []; let cell = ''; let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"' && quoted && line[i + 1] === '"') { cell += '"'; i++; }
    else if (c === '"') quoted = !quoted;
    else if (c === ',' && !quoted) { out.push(cell.trim()); cell = ''; }
    else cell += c;
  }
  out.push(cell.trim()); return out;
}

export function parseStatementCsv(csv: string, currency = 'NGN'): Transaction[] {
  const lines = csv.replace(/^\uFEFF/, '').split(/\r?\n/).filter(line => line.trim());
  if (lines.length < 2) throw new Error('The CSV needs a header and at least one transaction.');
  const headers = parseCsvLine(lines[0]).map(h => h.toLowerCase().replace(/[^a-z0-9]/g, ''));
  const find = (...names: string[]) => headers.findIndex(h => names.includes(h));
  const dateCol = find('date', 'transactiondate', 'posteddate');
  const descCol = find('description', 'details', 'memo', 'merchant', 'narration');
  const amountCol = find('amount', 'transactionamount');
  const debitCol = find('debit', 'withdrawal', 'moneyout');
  const creditCol = find('credit', 'deposit', 'moneyin');
  if (dateCol < 0 || descCol < 0 || (amountCol < 0 && debitCol < 0 && creditCol < 0))
    throw new Error('Required columns: Date, Description, and Amount (or Debit and Credit).');
  const rows: Transaction[] = [];
  for (const [index, line] of lines.slice(1).entries()) {
    const cols = parseCsvLine(line);
    const date = parseDate(cols[dateCol] ?? '');
    const description = (cols[descCol] ?? '').trim();
    const number = (s: string | undefined) => {
      const raw = (s ?? '').replace(/[₦$\s]/g, '').replace(/,/g, '').trim();
      if (!raw) return 0;
      const parsed = Number(raw);
      return Number.isFinite(parsed) ? parsed : null;
    };
    const signed = amountCol >= 0 ? number(cols[amountCol]) : (() => {
      const credit = number(cols[creditCol]); const debit = number(cols[debitCol]);
      return credit === null || debit === null ? null : credit - debit;
    })();
    if (!date || !description || signed === null) continue;
    const amount = signed;
    rows.push({ id: `csv-${index}-${date}-${Math.abs(amount)}`, date, description, merchant: description,
      amount: Math.abs(amount), currency, direction: amount >= 0 ? 'income' : 'expense',
      category: categorise(description, amount), status: 'posted', source: 'statement import' });
  }
  if (!rows.length) throw new Error('No valid transaction rows found. Check the date and amount columns.');
  return rows;
}

export function summarize(transactions: Transaction[],knownInternalTransferIds:ReadonlySet<string>=new Set()) {
  const flows = calculateCashFlow(transactions,knownInternalTransferIds);
  return { income:flows.income, expenses:flows.expenses, net:flows.net, count:new Set(transactions.map(t=>t.id)).size, transfers:flows.transfers, refunds:flows.refunds, savingsContributions:flows.savingsContributions };
}

export type CashFlowRow = { id:string; date:string; currency:string; amount:number; direction:'income'|'expense'; category:string; account?:string; description:string };
const transferPattern=/\b(transfer|xfer|own account|between accounts|savings contribution)\b/i;
const refundPattern=/\b(refund|reversal|chargeback|reimburs(?:e|ement|ed))\b/i;
const minorUnitFactor=(currency:string)=>10**(new Intl.NumberFormat('en',{style:'currency',currency}).resolvedOptions().maximumFractionDigits??2);
const minorUnits=(value:number,currency:string)=>Math.round(Math.abs(value)*minorUnitFactor(currency));
const dayNumber=(date:string)=>{const n=Date.parse(`${date}T00:00:00Z`);return Number.isFinite(n)?Math.floor(n/86_400_000):NaN;};

/** Aggregate one currency at a time. Only matched opposite entries on distinct owned accounts
 * are excluded as internal transfers; unpaired transfer candidates remain ordinary cash flow. */
export function calculateCashFlow(transactions:Transaction[],knownInternalTransferIds:ReadonlySet<string>=new Set()) {
  transactions=[...new Map(transactions.map(t=>[t.id,t])).values()];
  const currencies=new Set(transactions.map(t=>t.currency));
  if(currencies.size>1)throw new Error('Cash flow must be calculated separately for each currency.');
  const transferCandidates=transactions.filter(t=>['Transfers','Savings'].includes(t.category)||transferPattern.test(`${t.description} ${t.merchant}`));
  const excludedTransfers=new Set<string>(knownInternalTransferIds); let transferTotalCents=0,savingsCents=0;
  for(const a of transferCandidates){if(excludedTransfers.has(a.id)||!a.account)continue;const match=transactions.find(b=>!excludedTransfers.has(b.id)&&a.id!==b.id&&b.account&&b.account!==a.account&&a.currency===b.currency&&a.direction!==b.direction&&minorUnits(a.amount,a.currency)===minorUnits(b.amount,b.currency)&&Math.abs(dayNumber(a.date)-dayNumber(b.date))<=3);if(match){excludedTransfers.add(a.id);excludedTransfers.add(match.id);const contribution=match.direction==='income'&&match.accountType==='savings'?match:a.direction==='income'&&a.accountType==='savings'?a:null;if(contribution)savingsCents+=minorUnits(contribution.amount,contribution.currency);else transferTotalCents+=minorUnits(a.amount,a.currency);}}
  let incomeCents=0,expenseCents=0,refundCents=0;const categoriesCents=new Map<string,number>();
  const currency=transactions[0]?.currency||'NGN',factor=minorUnitFactor(currency);
  for(const t of transactions){if(excludedTransfers.has(t.id))continue;const amount=minorUnits(t.amount,t.currency);if(t.direction==='income'&&refundPattern.test(`${t.description} ${t.merchant}`)){refundCents+=amount;continue;}if(t.direction==='income')incomeCents+=amount;else{expenseCents+=amount;categoriesCents.set(t.category,(categoriesCents.get(t.category)||0)+amount);}}
  return {income:incomeCents/factor,expenses:expenseCents/factor,refunds:refundCents/factor,transfers:transferTotalCents/factor,savingsContributions:savingsCents/factor,internalTransferIds:excludedTransfers,refundIds:new Set(transactions.filter(t=>t.direction==='income'&&refundPattern.test(`${t.description} ${t.merchant}`)).map(t=>t.id)),net:(incomeCents+refundCents-expenseCents)/factor,categories:Object.fromEntries([...categoriesCents].map(([key,value])=>[key,value/factor]))};
}

export function filterTransactionsByDate(transactions:Transaction[],startDate:string,endDate:string){
  const validDate=(value:string)=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;const parsed=new Date(`${value}T00:00:00Z`);return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===value;};
  if(!validDate(startDate)||!validDate(endDate)||startDate>endDate)throw new Error('Enter a valid date range.');
  return transactions.filter(t=>t.date>=startDate&&t.date<=endDate);
}

export function groupCashFlowByMonth(transactions:Transaction[],monthsToShow:6|12,options:{startDate?:string;endDate?:string;transferContextTransactions?:Transaction[];anchorDate?:string}={}){
  const unique=[...new Map(transactions.map(t=>[t.id,t])).values()];
  const custom=Boolean(options.startDate&&options.endDate);
  const anchor=options.anchorDate?new Date(`${options.anchorDate}T00:00:00`):new Date();
  const first=custom?new Date(`${options.startDate}T00:00:00`):new Date(anchor.getFullYear(),anchor.getMonth()-monthsToShow+1,1);
  const last=custom?new Date(`${options.endDate}T00:00:00`):anchor;
  const count=custom?Math.max(1,Math.min(36,(last.getFullYear()-first.getFullYear())*12+last.getMonth()-first.getMonth()+1)):monthsToShow;
  const buckets=Array.from({length:count},(_,i)=>{const d=new Date(first.getFullYear(),first.getMonth()+i,1);return{key:`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`,incomeCents:0,spendingCents:0,refundCents:0};});
  const index=new Map(buckets.map((b,i)=>[b.key,i]));
  const context=calculateCashFlow(options.transferContextTransactions||unique);
  const factor=minorUnitFactor(unique[0]?.currency||'NGN');
  for(const t of unique){if(context.internalTransferIds.has(t.id))continue;const i=index.get(t.date.slice(0,7));if(i===undefined)continue;const amount=minorUnits(t.amount,t.currency);if(context.refundIds.has(t.id))buckets[i].refundCents+=amount;else if(t.direction==='income')buckets[i].incomeCents+=amount;else buckets[i].spendingCents+=amount;}
  return buckets.map(({key,incomeCents,spendingCents,refundCents})=>({key,income:incomeCents/factor,spending:spendingCents/factor,refunds:refundCents/factor}));
}

export function calculateSafeToSpend(available: number | null, upcomingBills: number, reserve: number): number | null {
  if (available === null || !Number.isFinite(available) || available < 0) return null;
  const bills = Number.isFinite(upcomingBills) && upcomingBills > 0 ? upcomingBills : 0;
  const plannedReserve = Number.isFinite(reserve) && reserve > 0 ? reserve : 0;
  return Math.max(0, available - bills - plannedReserve);
}

export function calculateBudgetUsage(spending: number, limit: number): number | null {
  if (!Number.isFinite(limit) || limit <= 0) return null;
  return Math.min(100, Math.max(0, spending / limit * 100));
}

export function likelyInternalTransfers(transactions: Transaction[]) {
  // Candidate detection only: without account ownership/paired records, never silently exclude a transfer.
  return transactions.filter(t => t.category === 'Transfers').map(t => t.id);
}
