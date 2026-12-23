import { InvalidTokenError, JwtUtils, TokenExpiredError } from '@archinest/core';
import type { AuthConfigSection } from '@archinest/core';
import type { Metadata } from '@grpc/grpc-js';
import { extractBearerTokenFromMetadata, invocationMetadataToDict } from '../common/metadata.js';
import { parsePeer } from '../common/peer.js';

export async function resolveJwtAccessTokenSubFromMetadata(
  metadata: Metadata | Iterable<unknown>,
  authConfig: AuthConfigSection,
): Promise<string | undefined> {
  const token = extractBearerTokenFromMetadata(metadata);
  if (token === undefined) return undefined;
  try {
    return (await new JwtUtils(authConfig).verifyAccessToken(token)).sub;
  } catch (error) {
    if (error instanceof InvalidTokenError || error instanceof TokenExpiredError) return undefined;
    throw error;
  }
}

export function peerIdentity(peer: string, metadata: Metadata, trustedProxyHosts: ReadonlySet<string>): string {
  const host = parsePeer(peer);
  if (!trustedProxyHosts.has(host)) return host;
  const forwarded = invocationMetadataToDict(metadata)['x-forwarded-for'] ?? '';
  const hops = forwarded
    .split(',')
    .map((hop) => hop.trim())
    .filter((hop) => hop !== '');
  return hops.findLast((hop) => !trustedProxyHosts.has(hop)) ?? hops[0] ?? host;
}
