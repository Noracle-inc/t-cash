export function normalizeAccount(input) {
  if (!input?.providerAccountId || !input?.name) throw new TypeError('Provider account id and name are required.');
  return { providerAccountId: String(input.providerAccountId), name: String(input.name), officialName: input.officialName ?? null, type: input.type ?? null, subtype: input.subtype ?? null, currency: input.currency ? String(input.currency).toUpperCase() : null, mask: input.mask ? String(input.mask).slice(-4) : null, institutionName: input.institutionName??null, balances: Array.isArray(input.balances) ? input.balances.filter((b) => b && /^[A-Z]{3}$/.test(String(b.currency).toUpperCase()) && (b.current == null || Number.isFinite(Number(b.current))) && (b.available == null || Number.isFinite(Number(b.available)))).map((b) => ({ current: b.current == null ? null : Number(b.current), available: b.available == null ? null : Number(b.available), currency: String(b.currency).toUpperCase() })) : [] };
}
export function normalizeTransaction(input) {
  if (!input?.providerTransactionId || !input?.date || !Number.isFinite(Number(input.amount)) || !input?.currency) throw new TypeError('Transaction id, date, amount and currency are required.');
  const amount = Math.abs(Number(input.amount));
  return { providerTransactionId: String(input.providerTransactionId), pendingTransactionId: input.pendingTransactionId ?? null, date: String(input.date), authorizedDate: input.authorizedDate ?? null, description: String(input.description ?? ''), merchant: input.merchant ?? null, amount, direction: input.direction === 'income' || (!input.direction && Number(input.amount) > 0) ? 'income' : 'expense', currency: String(input.currency).toUpperCase(), category: input.category ?? null, pending: Boolean(input.pending) };
}
export function transactionIdempotencyKey(userId, accountId, providerTransactionId) { return `${userId}:${accountId}:${providerTransactionId}`; }
