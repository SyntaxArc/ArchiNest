import assert from 'node:assert/strict';
import { Then, When } from '@cucumber/cucumber';
import type { PostgresConfigSection } from '@archinest/core';
import { queryOnce } from '../test_entity_factory.js';
import type { ScenarioContext } from '../scenario_context.js';

const SETTING_QUERIES: Readonly<Record<string, string>> = {
  statement_timeout: 'SHOW statement_timeout',
  lock_timeout: 'SHOW lock_timeout',
  application_name: 'SHOW application_name',
};

When(
  'I read {word} from a {word} postgres connection configured with {word} {}',
  async function (this: ScenarioContext, setting: string, kind: string, field: string, value: string) {
    const query = SETTING_QUERIES[setting];
    assert.ok(query, `unknown setting ${setting}`);
    const settings = { [field]: JSON.parse(value) as unknown } as Partial<PostgresConfigSection>;
    this.store('session-setting', await queryOnce(kind, query, settings));
  },
);

Then('the session setting should be {}', function (this: ScenarioContext, expected: string) {
  assert.equal(this.require<string>('session-setting'), expected);
});
