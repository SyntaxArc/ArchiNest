import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { Given, Then, When } from '@cucumber/cucumber';
import type { OtlpReceiver } from '../../packages/observability/test/support/receiver.js';
import type { ScenarioContext } from '../scenario_context.js';
import { ContainerManager, VaultTestContainer } from '../test_containers.js';
import { fakeGateway } from '../test_payment_gateway.js';

const run = promisify(execFile);
const PROBE = fileURLToPath(new URL('../fixtures/vault-span-probe.mjs', import.meta.url));
const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const STAND_IN_TOKEN = 'stand-in-token';

Given('the span probe targets the Vault container', function (this: ScenarioContext) {
  this.store('vault.probe', { url: ContainerManager.get('vault').url, token: VaultTestContainer.rootToken });
});

Given('the span probe targets a stand-in Vault server', async function (this: ScenarioContext) {
  const server = await fakeGateway(this, () => ({ status: 200, body: JSON.stringify({ data: { data: { key: 'secret-value' } } }) }));
  this.store('vault.probe', { url: server.url, token: STAND_IN_TOKEN });
});

When('an application process writes and reads a secret through the Vault adapter', async function (this: ScenarioContext) {
  const probe = this.require<{ url: string; token: string }>('vault.probe');
  const { stdout } = await run(process.execPath, [PROBE], {
    cwd: ROOT,
    timeout: 90_000,
    env: {
      PATH: process.env['PATH'] ?? '',
      PROBE_VAULT_URL: probe.url,
      PROBE_VAULT_TOKEN: probe.token,
      OTEL__IS_ENABLED: 'true',
      OTEL__SERVICE_NAME: 'vault-span-probe',
      OTEL__PROTOCOL: 'http/json',
      OTEL__OTLP_ENDPOINT: this.require<OtlpReceiver>('kc.receiver').origin,
      OTEL__TRACES_SAMPLER: 'always_on',
      OTEL__RESOURCE_DETECTORS: '',
    },
  });
  assert.equal(stdout.trim().split('\n').at(-1), 'key');
});

Then('no exported span should contain the Vault token or the secret value', function (this: ScenarioContext) {
  const exported = JSON.stringify(this.require<OtlpReceiver>('kc.receiver').json('/v1/traces'));
  assert.ok(!exported.includes(STAND_IN_TOKEN) && !exported.includes('secret-value'));
});
