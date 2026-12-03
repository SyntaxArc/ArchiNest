import assert from 'node:assert/strict';
import { Then, When } from '@cucumber/cucumber';
import { adapterOf, currentTokens } from './keycloak_adapter_steps.js';
import type { ScenarioContext } from '../scenario_context.js';

When('I set the access token lifespan of the realm to {int} seconds', async function (this: ScenarioContext, seconds: number) {
  const adapter = adapterOf(this);
  const original = (await adapter.realms.get()).accessTokenLifespan ?? 300;
  this.onCleanup(() => adapter.realms.update({ accessTokenLifespan: original }));
  await adapter.realms.update({ accessTokenLifespan: seconds });
});

Then('the token should expire in at most {int} seconds', function (this: ScenarioContext, seconds: number) {
  assert.ok(currentTokens(this).expiresIn <= seconds);
  assert.ok(currentTokens(this).expiresIn > 0);
});
