import { createRequire } from 'node:module';
import cassandra from 'cassandra-driver';
import type { Client, policies } from 'cassandra-driver';

const require = createRequire(import.meta.url);

interface PrepareHandler {
  getPrepared(client: Client, loadBalancing: policies.loadBalancing.LoadBalancingPolicy, query: string, keyspace: string): Promise<unknown>;
}

export const driver = cassandra;

export async function prepareOnServer(client: Client, loadBalancing: policies.loadBalancing.LoadBalancingPolicy, query: string): Promise<void> {
  const handler = require('cassandra-driver/lib/prepare-handler.js') as PrepareHandler;
  await handler.getPrepared(client, loadBalancing, query, client.keyspace);
}
