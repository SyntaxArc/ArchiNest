import type { VaultLeaseDto } from '@archinest/core';

export abstract class VaultPort {
  abstract readSecret(path: string, mountPoint?: string): Promise<Record<string, unknown>>;
  abstract writeSecret(path: string, secret: Readonly<Record<string, unknown>>, mountPoint?: string): Promise<void>;
  abstract deleteSecret(path: string, mountPoint?: string): Promise<void>;
  abstract listSecrets(path: string, mountPoint?: string): Promise<string[]>;
  abstract getDynamicCredentials(
    mountPoint: string,
    role: string,
    parameters?: Readonly<Record<string, unknown>>,
  ): Promise<VaultLeaseDto>;
  abstract renewLease(leaseId: string, increment?: number): Promise<VaultLeaseDto>;
  abstract revokeLease(leaseId: string): Promise<void>;
  abstract encrypt(keyName: string, plaintext: string, mountPoint?: string): Promise<string>;
  abstract decrypt(keyName: string, ciphertext: string, mountPoint?: string): Promise<string>;
}
