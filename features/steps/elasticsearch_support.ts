import { ElasticsearchConfigSection } from '@archinest/core';
import { ElasticsearchAdapter } from '@archinest/elasticsearch';
import type { ScenarioContext } from '../scenario_context.js';
import { ContainerManager, ElasticsearchTestContainer } from '../test_containers.js';

export function elasticConfig(): ElasticsearchConfigSection {
  const config = new ElasticsearchConfigSection();
  config.HOSTS = [ContainerManager.get('elasticsearch').url];
  config.AUTH.USER_NAME = ElasticsearchTestContainer.username;
  config.AUTH.PASSWORD = ElasticsearchTestContainer.password;
  config.REQUEST_TIMEOUT = 30;
  return config;
}

export function scenarioConfig(world: ScenarioContext): ElasticsearchConfigSection {
  const existing = world.get<ElasticsearchConfigSection>('elastic_config');
  if (existing !== undefined) return existing;
  const config = elasticConfig();
  world.store('elastic_config', config);
  return config;
}

export function createElastic(world: ScenarioContext, config = elasticConfig()): ElasticsearchAdapter {
  const adapter = new ElasticsearchAdapter(config);
  world.store('elastic_adapter', adapter);
  world.onCleanup(() => adapter.close());
  return adapter;
}

export function elastic(world: ScenarioContext): ElasticsearchAdapter {
  return world.get<ElasticsearchAdapter>('elastic_adapter') ?? createElastic(world);
}

export async function ensureIndex(world: ScenarioContext, index: string): Promise<void> {
  const adapter = elastic(world);
  if (!(await adapter.indexExists(index))) await adapter.createIndex(index);
}
