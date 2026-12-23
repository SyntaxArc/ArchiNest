import '@archinest/observability/register';

const { VaultConfigSection } = await import('@archinest/core');
const { VaultAdapter } = await import('@archinest/vault');
const { shutdownObservability } = await import('@archinest/observability');

const config = Object.assign(new VaultConfigSection(), {
  ADDR: process.env.PROBE_VAULT_URL,
  TOKEN: process.env.PROBE_VAULT_TOKEN,
});
const adapter = new VaultAdapter(config);
await adapter.connect();
await adapter.writeSecret('app/span-probe', { key: 'secret-value' });
const secret = await adapter.readSecret('app/span-probe');
adapter.close();
await shutdownObservability();
console.log(Object.keys(secret).join(','));
