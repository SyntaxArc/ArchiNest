import type { CreateClientInput } from './clients.types.js';

export function withClientDefaults(input: CreateClientInput): CreateClientInput {
  const publicClient = input.publicClient ?? false;
  return {
    enabled: true,
    protocol: 'openid-connect',
    name: input.clientId,
    publicClient,
    ...(publicClient ? {} : { serviceAccountsEnabled: true, clientAuthenticatorType: 'client-secret' }),
    ...input,
  };
}
