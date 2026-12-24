export class VaultStatusError extends Error {
  constructor(
    readonly status: number,
    readonly location?: string,
  ) {
    super(`Vault answered with status ${status}`);
    this.name = 'VaultStatusError';
  }
}

export class VaultRequestError extends Error {
  constructor(
    readonly sent: boolean,
    cause: unknown,
  ) {
    super('The request to Vault failed', { cause });
    this.name = 'VaultRequestError';
  }
}
