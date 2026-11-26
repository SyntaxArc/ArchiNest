import { randomUUID } from 'node:crypto';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import type { JSONWebKeySet, JWK, JWTPayload } from 'jose';
import { JwksProvider, TokenVerifier } from '../protocols/oidc/token-verifier.js';
import type { MockStore } from './mock-store.js';

export interface IssueTokenOptions {
  sub?: string;
  username?: string;
  email?: string;
  emailVerified?: boolean;
  name?: string;
  givenName?: string;
  familyName?: string;
  realmRoles?: string[];
  clientRoles?: Record<string, string[]>;
  scopes?: string[];
  audience?: string | string[];
  clientId?: string;
  sessionId?: string;
  expiresInSeconds?: number;
  omitSubject?: boolean;
  issuer?: string;
  type?: string;
  claims?: Record<string, unknown>;
}

export class MockTokens {
  readonly verifier: TokenVerifier;
  private readonly keys = generateKeyPair('ES256').then(async ({ publicKey, privateKey }) => {
    const jwk: JWK = { ...(await exportJWK(publicKey)), kid: 'mock-key', alg: 'ES256', use: 'sig' };
    return { privateKey, jwk };
  });

  constructor(private readonly store: MockStore) {
    this.verifier = new TokenVerifier(
      new JwksProvider(() => this.getJwks(), 3600, 0),
      { issuer: store.issuer, audience: undefined, leewaySeconds: 0 },
    );
  }

  async getJwks(): Promise<JSONWebKeySet> {
    const { jwk } = await this.keys;
    return { keys: [jwk] };
  }

  async issueToken(options: IssueTokenOptions = {}): Promise<string> {
    const { privateKey } = await this.keys;
    const sub = options.sub ?? randomUUID();
    const claims: JWTPayload = {
      typ: options.type ?? 'Bearer',
      azp: options.clientId ?? this.store.clientId,
      sid: options.sessionId ?? randomUUID(),
      ...(options.username === undefined ? {} : { preferred_username: options.username }),
      ...(options.email === undefined ? {} : { email: options.email, email_verified: options.emailVerified ?? true }),
      ...(options.name === undefined ? {} : { name: options.name }),
      ...(options.givenName === undefined ? {} : { given_name: options.givenName }),
      ...(options.familyName === undefined ? {} : { family_name: options.familyName }),
      realm_access: { roles: options.realmRoles ?? [] },
      resource_access: Object.fromEntries(
        Object.entries(options.clientRoles ?? {}).map(([client, roles]) => [client, { roles }]),
      ),
      scope: (options.scopes ?? ['openid']).join(' '),
      ...options.claims,
    };
    const builder = new SignJWT(claims)
      .setProtectedHeader({ alg: 'ES256', kid: 'mock-key', typ: 'JWT' })
      .setIssuer(options.issuer ?? this.store.issuer)
      .setJti(randomUUID())
      .setIssuedAt()
      .setExpirationTime(Math.floor(Date.now() / 1000) + (options.expiresInSeconds ?? this.store.lifespan));
    if (options.omitSubject !== true) builder.setSubject(sub);
    if (options.audience !== undefined) builder.setAudience(options.audience);
    return builder.sign(privateKey);
  }
}
