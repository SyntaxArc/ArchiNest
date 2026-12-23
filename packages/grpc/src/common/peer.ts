import { isIP } from 'node:net';

const MAPPED_IPV4 = /^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/i;

function withoutPort(hostPort: string): string {
  if (hostPort.startsWith('[')) return hostPort.slice(1, hostPort.indexOf(']'));
  const separator = hostPort.lastIndexOf(':');
  return separator === -1 ? hostPort : hostPort.slice(0, separator);
}

export function parsePeer(peer: string | undefined): string {
  if (peer === undefined || peer === '') return 'unknown';
  if (peer.startsWith('unix:')) return peer.slice('unix:'.length);
  if (peer.startsWith('ipv4:') || peer.startsWith('ipv6:')) return withoutPort(peer.slice('ipv4:'.length));
  const host = withoutPort(peer);
  return isIP(host) === 0 ? peer : host.replace(MAPPED_IPV4, '');
}
