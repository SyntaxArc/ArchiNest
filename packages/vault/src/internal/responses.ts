import { ConfigurationError, VaultLeaseDto } from '@archinest/core';

type Node = Record<string, unknown>;

export function nodeOf(value: unknown): Node {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Node) : {};
}

export function textOf(data: Node, key: string): string {
  const value = data[key];
  if (typeof value !== 'string') {
    throw new ConfigurationError({ operation: key, reason: 'Vault returned an unexpected response' });
  }
  return value;
}

export function leaseOf(response: unknown, fallbackId: string, includeData: boolean): VaultLeaseDto {
  const body = nodeOf(response);
  const source = 'lease_id' in body ? body : nodeOf(body['data']);
  const id = source['lease_id'];
  return Object.assign(new VaultLeaseDto(), {
    leaseId: typeof id === 'string' ? id : fallbackId,
    leaseDuration: Number(source['lease_duration'] ?? 0),
    renewable: source['renewable'] === true,
    data: includeData ? { ...nodeOf(body['data']) } : {},
  });
}
