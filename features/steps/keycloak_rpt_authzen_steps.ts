import assert from 'node:assert/strict';
import { Then } from '@cucumber/cucumber';
import type { AuthzenEvaluationRequest } from '@archinest/keycloak';
import type { ScenarioContext } from '../scenario_context.js';
import { adapterOf } from './keycloak_adapter_steps.js';
import { holdDefaultRole } from './keycloak_authz_steps.js';

Then(
  'the user {string} with password {string} gets a requesting party token for {string}',
  async function (this: ScenarioContext, username: string, password: string, requested: string) {
    const [resource = '', scope = ''] = requested.split('#');
    const { oidc } = adapterOf(this);
    await holdDefaultRole(this);
    const { accessToken } = await oidc.getToken(username, password);
    const rpt = await oidc.requestRpt(accessToken, this.require<string>('kc.clientId'), [requested]);
    assert.notEqual(rpt.accessToken, accessToken);
    const claims = await oidc.getTokenInfo(rpt.accessToken);
    const permissions = (claims['authorization'] as { permissions: { rsname: string; scopes: string[] }[] }).permissions;
    assert.deepEqual(permissions.map((entry) => entry.rsname), [resource]);
    assert.deepEqual(permissions[0]?.scopes, [scope]);
  },
);

Then(
  'AuthZEN decides access to {string} for {string} as granted for {string} and denied for {string}',
  async function (this: ScenarioContext, resource: string, username: string, scope: string, denied: string) {
    const { oidc, authzen } = adapterOf(this);
    const { accessToken } = await oidc.getClientCredentialsToken();
    assert.ok((await authzen.getConfiguration()).access_evaluation_endpoint);
    const subject = { type: 'user', id: username } as const;
    const target = { type: 'document', id: resource };
    const request = (action: string): AuthzenEvaluationRequest => ({ subject, resource: target, action: { name: action } });
    assert.equal((await authzen.evaluate(accessToken, request(scope))).decision, true);
    assert.equal((await authzen.evaluate(accessToken, request(denied))).decision, false);
    const batch = await authzen.evaluateMany(accessToken, {
      subject,
      resource: target,
      evaluations: [{ action: { name: scope } }, { action: { name: denied } }],
    });
    assert.deepEqual(batch.evaluations.map((item) => item.decision), [true, false]);
  },
);
