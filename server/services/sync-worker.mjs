import { normalizeAccount, normalizeTransaction } from '../domain/financial.mjs';

export class SyncWorker {
  constructor({ repository, providers, maxAttempts = 5, clock = () => new Date() }) { Object.assign(this, { repository, providers, maxAttempts, clock }); }
  async run(job) {
    const lease = await this.repository.claimSyncJob(job.id, this.clock());
    if (!lease) return { claimed: false };
    try {
      const connection = await this.repository.getConnectionForWorker(job.connectionId);
      if (!connection || connection.status !== 'connected') throw Object.assign(new Error('Connection is unavailable.'), { code: 'connection_unavailable', retryable: false });
      const provider = this.providers.get(connection.provider);
      const secret = await this.repository.decryptConnectionSecret(connection);
      const accounts = (await provider.getAccounts({ connectionId: connection.providerConnectionId, secret })).map(normalizeAccount);
      let added = 0; let updated = 0;
      for (const account of accounts) {
        const stored = await this.repository.upsertAccount(job.userId, connection.id, account);
        const result = await provider.syncTransactions({ connectionId: connection.providerConnectionId, secret }, account.providerAccountId, stored.cursor ?? null);
        const rows = (result.added ?? []).concat(result.modified ?? []).map(normalizeTransaction);
        const counts = await this.repository.upsertTransactions(job.userId, stored.id, rows);
        added += counts.added; updated += counts.updated;
        if (result.removed?.length) await this.repository.removeTransactions(job.userId, stored.id, result.removed);
        await this.repository.storeAccountBalances(job.userId, stored.id, account.balances ?? [], this.clock());
        await this.repository.updateAccountCursor(job.userId, stored.id, result.nextCursor ?? stored.cursor ?? null);
      }
      await this.repository.finishSyncJob(job.id, { status: 'success', added, updated, finishedAt: this.clock() });
      return { claimed: true, added, updated };
    } catch (error) {
      const attempts = Number(lease.attempts ?? 1);
      const retryable = error.retryable !== false;
      const retryAt = retryable && attempts < this.maxAttempts ? new Date(this.clock().getTime() + Math.min(3_600_000, 1000 * 2 ** attempts)) : null;
      await this.repository.finishSyncJob(job.id, { status: retryAt ? 'retry' : 'failed', safeErrorCode: String(error.code ?? 'sync_failed').slice(0, 80), retryAt, finishedAt: this.clock() });
      return { claimed: true, status: retryAt ? 'retry' : 'failed', safeErrorCode: String(error.code ?? 'sync_failed').slice(0, 80) };
    }
  }
}
