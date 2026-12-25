import '@archinest/observability/register';
import 'reflect-metadata';

const { shutdownObservability } = await import('@archinest/observability');
const request = JSON.parse(process.env.ADAPTER_REQUEST);

async function probe(module, adapter) {
  const { NestFactory } = await import('@nestjs/core');
  const app = await NestFactory.createApplicationContext(module, { logger: false, abortOnError: false });
  await app.get(adapter).execute('SELECT 1 AS span_probe');
  await app.close();
}

const operations = {
  async redis({ host, port }) {
    const { RedisConfigSection } = await import('@archinest/core');
    const { RedisAdapter } = await import('@archinest/redis');
    const adapter = new RedisAdapter(Object.assign(new RedisConfigSection(), { MASTER_HOST: host, PORT: port }));
    await adapter.connect();
    await adapter.strings.set('span-probe', 'value');
    await adapter.strings.get('span-probe');
    await adapter.close();
  },
  async redisSearch({ host, port }) {
    const { IndexSchemaDto, RedisConfigSection, SearchQueryDto } = await import('@archinest/core');
    const { RedisAdapter } = await import('@archinest/redis');
    const adapter = new RedisAdapter(Object.assign(new RedisConfigSection(), { MASTER_HOST: host, PORT: port }));
    await adapter.connect();
    const index = adapter.searchIndex('otel-search');
    await index.createIndex(IndexSchemaDto.validate({ fields: [{ fieldType: 'text', name: 'title' }] }), 'otelsrch:');
    await index.upsertHash('otelsrch:1', { title: 'Redis Guide' });
    await index.search(SearchQueryDto.fromText('guide'));
    await index.dropIndex(true);
    await adapter.close();
  },
  async postgres(settings) {
    const { PostgresConfigSection } = await import('@archinest/core');
    const { TypeOrmAdapter, TypeOrmModule } = await import('@archinest/postgres-typeorm');
    const { NestFactory } = await import('@nestjs/core');
    const config = Object.assign(new PostgresConfigSection(), settings);
    const app = await NestFactory.createApplicationContext(TypeOrmModule.forRoot({ config }), { logger: false, abortOnError: false });
    await app.get(TypeOrmAdapter).execute('SELECT 1 AS span_probe');
    await app.close();
  },
  async scylladb(settings) {
    const { ScyllaDBConfigSection } = await import('@archinest/core');
    const { ScyllaDBAdapter } = await import('@archinest/scylladb');
    const adapter = await ScyllaDBAdapter.create(Object.assign(new ScyllaDBConfigSection(), settings));
    await adapter.execute('SELECT now() FROM system.local');
    await adapter.close();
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
  async sqlite(settings) {
    const { SQLiteConfigSection } = await import('@archinest/core');
    const { SQLiteModule, TypeOrmAdapter } = await import('@archinest/sqlite');
    const config = Object.assign(new SQLiteConfigSection(), settings);
    await probe(SQLiteModule.forRoot({ config }), TypeOrmAdapter);
  },
  async elasticsearch(settings) {
    const { ElasticsearchConfigSection } = await import('@archinest/core');
    const { ElasticsearchAdapter } = await import('@archinest/elasticsearch');
    const { AUTH, ...rest } = settings;
    const config = Object.assign(new ElasticsearchConfigSection(), rest);
    Object.assign(config.AUTH, AUTH);
    const adapter = new ElasticsearchAdapter(config);
    await adapter.index('span-index', { title: 'span' }, '1', { refresh: true });
    await adapter.search('span-index', { query: { match: { title: 'span' } } });
    await adapter.close();
  },
  async mailpit({ url }) {
    await (await fetch(`${url}/api/v1/info`)).json();
  },
  async kafka({ topic, ...settings }) {
    const { KafkaConfigSection } = await import('@archinest/core');
    const { KafkaAdminAdapter, KafkaConsumerAdapter, KafkaProducerAdapter } = await import('@archinest/kafka');
    const config = Object.assign(new KafkaConfigSection(), settings);
    const admin = new KafkaAdminAdapter(config);
    if (!(await admin.listTopics()).topics.has(topic)) await admin.createTopic(topic);
    await admin.close();
    const producer = new KafkaProducerAdapter(topic, config);
    await producer.produce('apm-message');
    await producer.close();
    const consumer = new KafkaConsumerAdapter({ groupId: `apm-${Date.now()}`, topicList: [topic] }, config);
    const deadline = Date.now() + 45_000;
    let message;
    while (message === undefined && Date.now() < deadline) message = await consumer.poll(1);
    if (message === undefined) throw new Error('no Kafka message was received');
    await consumer.commit(message, false);
    await consumer.close();
  },
  async minio(settings) {
    const { MinioConfigSection } = await import('@archinest/core');
    const { MinioAdapter } = await import('@archinest/minio');
    const adapter = new MinioAdapter(Object.assign(new MinioConfigSection(), settings));
    const { randomUUID } = await import('node:crypto');
    const bucket = `apm-${randomUUID()}`;
    await adapter.makeBucket(bucket);
    await adapter.putObjectStream(bucket, 'apm-object', Buffer.from('apm'));
    await adapter.getObjectStream(bucket, 'apm-object');
    await adapter.close();
  },
  async keycloakRealm({ realm, displayName, ...settings }) {
    const { KeycloakConfigSection } = await import('@archinest/core');
    const { KeycloakAdapter } = await import('@archinest/keycloak');
    const adapter = new KeycloakAdapter(Object.assign(new KeycloakConfigSection(), settings));
    await adapter.realms.create({ realm, displayName });
    adapter.onModuleDestroy();
  },
  async http() {
    const { createServer, get } = await import('node:http');
    const server = createServer((_request, response) => response.end('ok'));
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    await new Promise((resolve, reject) => {
      get(`http://127.0.0.1:${server.address().port}/otel-ping`, (response) => {
        response.resume();
        response.on('end', resolve);
      }).on('error', reject);
    });
    await new Promise((resolve) => server.close(resolve));
  },
  async keycloak(settings) {
    const { KeycloakConfigSection } = await import('@archinest/core');
    const { KeycloakAdapter } = await import('@archinest/keycloak');
    const adapter = new KeycloakAdapter(Object.assign(new KeycloakConfigSection(), settings));
    await adapter.oidc.getWellKnownConfiguration();
  },
};

const { trace } = await import('@opentelemetry/api');

await trace.getTracer('adapter-spans').startActiveSpan('adapter-probe', { attributes: {} }, async (span) => {
  try {
    await operations[request.operation](request.settings);
  } finally {
    span.end();
  }
});
await shutdownObservability();
console.log('done');
