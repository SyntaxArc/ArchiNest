import { describe, expect, it } from 'vitest';
import { parsePeer } from './peer.js';

describe('parsePeer', () => {
  it.each([
    ['127.0.0.1:50051', '127.0.0.1'],
    ['::ffff:10.0.0.1:443', '10.0.0.1'],
    ['2001:db8::1:443', '2001:db8::1'],
    ['unknown', 'unknown'],
  ])('reads the peer %s grpc-js reports', (peer, host) => {
    expect(parsePeer(peer)).toBe(host);
  });
});
