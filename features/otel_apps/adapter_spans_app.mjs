import '@archinest/observability/register';
import 'reflect-metadata';

const { shutdownObservability } = await import('@archinest/observability');
const request = JSON.parse(process.env.ADAPTER_REQUEST);

async function probe(module, adapter) {
  const { NestFactory } = await import('@nestjs/core');
  const app = await NestFactory.createApplicationContext(module, { logger: false });
  await app.get(adapter).execute('SELECT 1 AS span_probe');
  await app.close();
}

const operations = {
  async redis({ host, port }) {
    const { RedisConfigSection } = await import('@archinest/core');
    const { RedisAdapter } = await import('@archinest/redis');
    const adapter = new RedisAdapter(Object.assign(new RedisConfigSection(), { HOST: host, PORT: port }));
    await adapter.connect();
    await adapter.strings.set('span-probe', 'value');
    await adapter.strings.get('span-probe');
    await adapter.close();
  },
  async redisSearch({ host, port }) {
    const { IndexSchemaDto, RedisConfigSection, SearchQueryDto } = await import('@archinest/core');
    const { RedisAdapter } = await import('@archinest/redis');
    const adapter = new RedisAdapter(Object.assign(new RedisConfigSection(), { HOST: host, PORT: port }));
    await adapter.connect();
    const index = adapter.searchIndex('otel-search');
    await index.createIndex(IndexSchemaDto.validate({ fields: [{ fieldType: 'text', name: 'title' }] }), 'otelsrch:');
    await index.upsertHash('otelsrch:1', { title: 'Redis Guide' });
    await index.search(SearchQueryDto.fromText('guide'));
    await index.dropIndex(true);
    await adapter.close();
  },
  async postgres(settings) {
    const { TypeOrmConfigSection } = await import('@archinest/core');
    const { TypeOrmAdapter, TypeOrmModule } = await import('@archinest/postgres-typeorm');
    const { NestFactory } = await import('@nestjs/core');
    const config = Object.assign(new TypeOrmConfigSection(), settings);
    const app = await NestFactory.createApplicationContext(TypeOrmModule.forRoot({ config }), { logger: false });
    await app.get(TypeOrmAdapter).execute('SELECT 1 AS span_probe');
    await app.close();
  },
  async vault(settings) {
    const { createVaultClient, VaultConfigSection } = await import('@archinest/core');
    const client = await createVaultClient(Object.assign(new VaultConfigSection(), settings));
    await client.request('GET', 'sys/health');
    client.close();
  },
  async mysql(settings) {
    const { MySQLConfigSection } = await import('@archinest/core');
    const { MySQLModule, TypeOrmAdapter } = await import('@archinest/mysql');
    const config = Object.assign(new MySQLConfigSection(), settings);
    await probe(MySQLModule.forRoot({ config }), TypeOrmAdapter);
  },
  async starrocks(settings) {
    const { StarRocksConfigSection } = await import('@archinest/core');
    const { StarRocksModule, TypeOrmAdapter } = await import('@archinest/starrocks');
    const config = Object.assign(new StarRocksConfigSection(), settings);
    await probe(StarRocksModule.forRoot({ config }), TypeOrmAdapter);
  },
  async keycloak(settings) {
    const { KeycloakConfigSection } = await import('@archinest/core');
    const { KeycloakAdapter } = await import('@archinest/keycloak');
    const adapter = new KeycloakAdapter(Object.assign(new KeycloakConfigSection(), settings));
    await adapter.oidc.getWellKnownConfiguration();
  },
};

await operations[request.operation](request.settings);
await shutdownObservability();
console.log('done');
