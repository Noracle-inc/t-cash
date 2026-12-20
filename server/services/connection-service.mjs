import { randomBytes, createHash } from 'node:crypto';
import { encryptSecret } from '../security/encryption.mjs';

export class ConnectionService {
  constructor({ repository, encryptionKey, providers, clock = () => new Date() }) { Object.assign(this, { repository, encryptionKey, providers, clock }); }
  async begin({ userId, providerId, institutionId, redirectUri, consent, customer }) {
    if (!userId || !consent?.accepted || consent.version !== '1') throw new Error('Explicit consent is required.');
    const provider = this.providers.get(providerId);
    if (!provider) throw new Error('Unsupported provider.');
    const state = randomBytes(32).toString('base64url');
    const stateHash = createHash('sha256').update(state).digest('hex');
    const expiresAt = new Date(this.clock().getTime() + 10 * 60_000);
    await this.repository.saveOAuthState({ userId, providerId, stateHash, institutionId, redirectUri, expiresAt, consentVersion: consent.version });
    const session = await provider.createConnectionSession({ userId, institutionId, redirectUrl:redirectUri, state, reference:state, customer });
    return { ...session, state };
  }
  async complete({ userId, providerId, state, code, providerConnectionId }) {
    const stateHash = createHash('sha256').update(String(state)).digest('hex');
    const pending = await this.repository.consumeOAuthState({ userId, providerId, stateHash, now: this.clock() });
    if (!pending) throw new Error('OAuth state is invalid, expired or already used.');
    const authorization = providerConnectionId&&providerId==='mono' ? { providerConnectionId, secret:providerConnectionId, scopes:['accounts','balances','transactions'] } : await this.providers.get(providerId).exchangeAuthorization({ code, redirectUri: pending.redirectUri });
    return this.persistConnection(pending,{userId,providerId,authorization});
  }
  async completeMonoWebhook({state,providerConnectionId}) {
    const stateHash=createHash('sha256').update(String(state)).digest('hex');
    const pending=await this.repository.consumeMonoOAuthStateFromWebhook(stateHash,this.clock());
    if(!pending)throw new Error('Mono connection state is invalid, expired or already used.');
    return this.persistConnection(pending,{userId:pending.user_id,providerId:'mono',authorization:{connectionId:providerConnectionId,secret:providerConnectionId,scopes:['accounts','balances','transactions']}});
  }
  async persistConnection(pending,{userId,providerId,authorization}) {
    const secretEnvelope = encryptSecret(JSON.stringify(authorization.secret), this.encryptionKey);
    const connection = await this.repository.createConnection({ userId, providerId, institutionId: pending.institution_id??pending.institutionId, providerConnectionId: authorization.connectionId??authorization.providerConnectionId, encryptedSecret: secretEnvelope, status: 'connected' });
    await this.repository.recordConsent({ userId, connectionId: connection.id, scopes: authorization.scopes ?? [], version: pending.consent_version??pending.consentVersion, grantedAt: this.clock() });
    return {...connection,userId};
  }
  async disconnect({ userId, connectionId }) {
    const connection = await this.repository.getConnectionForUser(userId, connectionId);
    if (!connection) return false;
    const secret = JSON.parse(await this.repository.decryptConnectionSecret(connection));
    await this.providers.get(connection.provider).revoke({ connectionId: connection.providerConnectionId, secret });
    await this.repository.disconnectAndErase({ userId, connectionId, disconnectedAt: this.clock() });
    return true;
  }
}
