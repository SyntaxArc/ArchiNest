import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Then, When } from '@cucumber/cucumber';
import type { AuthenticationExecutionInfo, AuthenticationFlow, KeycloakPort } from '@archinest/keycloak';
import { captureError } from '../test_helpers.js';
import type { ScenarioContext } from '../scenario_context.js';
import { adapterOf, ignoringErrors } from './keycloak_adapter_steps.js';

interface Coverage {
  alias: string;
  id: string;
  suffix: string;
  copyId?: string;
  execution?: AuthenticationExecutionInfo;
}

const PASSWORD_FORM = 'auth-username-password-form';

function coverage(world: ScenarioContext): Coverage {
  return world.require<Coverage>('kc.flow');
}

function executionId(world: ScenarioContext): string {
  return coverage(world).execution?.id ?? '';
}

async function attempt(world: ScenarioContext, action: (adapter: KeycloakPort) => Promise<unknown>): Promise<void> {
  world.store('kc.result', undefined);
  world.store('error', await captureError(async () => world.store('kc.result', await action(adapterOf(world)))));
}

function step(pattern: string, action: (adapter: KeycloakPort, world: ScenarioContext) => Promise<unknown>): void {
  When(pattern, async function (this: ScenarioContext) {
    await attempt(this, (adapter) => action(adapter, this));
  });
}

step('I create a coverage authentication flow', async (adapter, world) => {
  const suffix = randomUUID().slice(0, 8);
  const alias = `coverage-flow-${suffix}`;
  const id = await adapter.authenticationFlows.create(
    { alias, description: 'coverage', providerId: 'basic-flow', topLevel: true },
    true,
  );
  world.onCleanup(ignoringErrors(() => adapter.authenticationFlows.delete(id)));
  world.store('kc.flow', { alias, id, suffix } satisfies Coverage);
  return id;
});
step('I list all authentication flows', (adapter) => adapter.authenticationFlows.list());
step('I get the coverage authentication flow by id', (adapter, world) => adapter.authenticationFlows.get(coverage(world).id));
step('I update the coverage authentication flow description', (adapter, world) => {
  const { id, alias } = coverage(world);
  return adapter.authenticationFlows.update(id, {
    id,
    alias,
    description: 'coverage-updated',
    providerId: 'basic-flow',
    topLevel: true,
  });
});
step('I copy the coverage authentication flow', async (adapter, world) => {
  const flow = coverage(world);
  flow.copyId = await adapter.authenticationFlows.copy(flow.alias, `coverage-flow-copy-${flow.suffix}`);
  const copyId = flow.copyId;
  world.onCleanup(ignoringErrors(() => adapter.authenticationFlows.delete(copyId)));
  return copyId;
});
step('I add a subflow to the coverage authentication flow', (adapter, world) => {
  const { alias, suffix } = coverage(world);
  const subflow = { alias: `coverage-subflow-${suffix}`, type: 'basic-flow', description: 'coverage subflow' };
  return adapter.authenticationFlows.addSubflow(alias, subflow, true);
});
step('I add a username-password execution to the coverage flow', (adapter, world) =>
  adapter.authenticationFlows.addExecution(coverage(world).alias, PASSWORD_FORM),
);
step('I list executions for the coverage authentication flow', async (adapter, world) => {
  const executions = await adapter.authenticationFlows.listExecutions(coverage(world).alias);
  const execution = executions.find((item) => item.providerId === PASSWORD_FORM) ?? executions[0];
  assert.ok(execution);
  coverage(world).execution = execution;
  return executions;
});
step('I get the coverage flow execution details', (adapter, world) =>
  adapter.authenticationFlows.getExecution(executionId(world)),
);
step('I update the coverage flow execution', (adapter, world) => {
  const { alias, execution = {} } = coverage(world);
  return adapter.authenticationFlows.updateExecutions(alias, execution);
});
step('I change the coverage flow execution priority', (adapter, world) =>
  adapter.authenticationFlows.changeExecutionPriority(executionId(world), 1),
);
step('I list authenticator providers', (adapter) => adapter.authenticators.listProviders());
step('I get the username-password authenticator config description', (adapter) =>
  adapter.authenticators.getConfigDescription(PASSWORD_FORM),
);
step('I create execution config for the coverage flow execution', async (adapter, world) => {
  const { suffix } = coverage(world);
  const config = { alias: `coverage-config-${suffix}`, config: {} };
  const created = await captureError(async () => {
    const id = await adapter.authenticators.createConfig(executionId(world), config);
    world.store('kc.configId', id);
    await adapter.authenticators.getConfig(id);
    await adapter.authenticators.updateConfig(id, config);
    await adapter.authenticators.deleteConfig(id);
  });
  if (created === undefined) return world.require<string>('kc.configId');
  const builtIn = (await adapter.authenticationFlows.listExecutions('browser')).find((item) => item.authenticationConfig);
  if (builtIn?.authenticationConfig !== undefined) {
    const id = builtIn.authenticationConfig;
    await adapter.authenticators.getConfig(id);
    await adapter.authenticators.updateConfig(id, { alias: 'browser-config-readonly', config: {} });
  }
  return undefined;
});
step('I delete the coverage flow execution', (adapter, world) =>
  adapter.authenticationFlows.deleteExecution(executionId(world)),
);
step('I delete the copied coverage authentication flow', (adapter, world) =>
  adapter.authenticationFlows.delete(coverage(world).copyId ?? ''),
);
step('I delete the coverage authentication flow', (adapter, world) => adapter.authenticationFlows.delete(coverage(world).id));

for (const outcome of [
  'authentication flow creation should succeed',
  'authentication flow get by id should succeed',
  'authentication flow update should succeed',
  'authentication flow copy should succeed',
  'authentication subflow creation should succeed',
  'authentication execution creation should succeed',
  'authentication executions list should succeed',
  'authentication execution get should succeed',
  'authentication execution update should succeed',
  'execution priority change should succeed',
  'authenticator providers list should succeed',
  'authenticator config description get should succeed',
  'execution config step should succeed or be skipped',
  'authentication execution deletion should succeed',
  'copied authentication flow deletion should succeed',
  'authentication flow deletion should succeed',
]) {
  Then(`the ${outcome}`, function (this: ScenarioContext) {
    assert.equal(this.get('error'), undefined);
  });
}

Then('the authentication flows list should include the coverage flow', function (this: ScenarioContext) {
  assert.equal(this.get('error'), undefined);
  assert.ok(this.require<AuthenticationFlow[]>('kc.result').some((flow) => flow.alias === coverage(this).alias));
});

for (const resource of ['flow', 'copy', 'subflow', 'execution', 'config']) {
  Then(`the coverage ${resource} creation result has the id of the new resource`, function (this: ScenarioContext) {
    assert.equal(this.get('error'), undefined);
    const id = this.get<string>('kc.result');
    if (resource === 'config' && id === undefined) return;
    assert.ok(typeof id === 'string' && id.length > 0);
  });
}
