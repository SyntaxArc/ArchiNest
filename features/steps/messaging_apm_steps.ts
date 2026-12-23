import { Then } from '@cucumber/cucumber';
import type { ScenarioContext } from '../scenario_context.js';
import { storedEvent, storedEvents } from '../test_apm.js';

Then('Elastic APM Server should store a transaction of type {string}', async function (this: ScenarioContext, type: string) {
  await storedEvent(
    this,
    (event) => event.processor?.event === 'transaction' && event.transaction?.type === type,
    `a ${type} transaction`,
  );
});

Then('Elastic APM Server should store a {string} transaction named {string}', async function (this: ScenarioContext, type: string, name: string) {
  await storedEvent(
    this,
    (event) => event.processor?.event === 'transaction' && event.transaction?.name === name && event.transaction.type === type,
    `a ${type} transaction named ${name}`,
  );
});

Then(
  'Elastic APM Server should store {int} {string} transactions named {string}',
  async function (this: ScenarioContext, count: number, type: string, name: string) {
    await storedEvents(
      this,
      count,
      (event) => event.processor?.event === 'transaction' && event.transaction?.name === name && event.transaction.type === type,
      `${count} ${type} transactions named ${name}`,
    );
  },
);
