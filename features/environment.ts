import { After, AfterAll, Before, BeforeAll, setDefaultTimeout } from '@cucumber/cucumber';
import { ContainerManager } from './test_containers.js';
import type { ScenarioContext } from './scenario_context.js';

setDefaultTimeout(60_000);

BeforeAll(() => {
  process.env['NODE_ENV'] = 'test';
});

Before({ timeout: 300_000 }, async function (this: ScenarioContext, scenario) {
  const tags = scenario.pickle.tags.map((tag) => tag.name);
  await ContainerManager.startContainers(ContainerManager.extractContainersFromTags(tags));
});

After(async function (this: ScenarioContext) {
  await this.cleanup();
});

AfterAll({ timeout: 120_000 }, async () => {
  await ContainerManager.stopAll();
});
