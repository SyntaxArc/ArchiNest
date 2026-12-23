import assert from 'node:assert/strict';
import { Then, When } from '@cucumber/cucumber';
import type { SslMode } from '@archinest/core';
import { queryOnce } from '../test_entity_factory.js';
import type { ScenarioContext } from '../scenario_context.js';

const ENCRYPTION_QUERY =
  "SELECT CASE WHEN ssl THEN 'encrypted' ELSE 'unencrypted' END FROM pg_stat_ssl WHERE pid = pg_backend_pid()";

When(
  'I connect to postgres through the {word} driver with TLS mode {word}',
  async function (this: ScenarioContext, kind: string, mode: string) {
    const settings = mode === 'none' ? {} : { SSL_MODE: mode as SslMode };
    this.store('tls-outcome', await queryOnce(kind, ENCRYPTION_QUERY, settings).catch(() => 'rejected'));
  },
);

Then('the connection should be {word}', function (this: ScenarioContext, outcome: string) {
  assert.equal(this.require<string>('tls-outcome'), outcome);
});
