import '@archinest/observability/register';
import 'reflect-metadata';

const { shutdownObservability } = await import('@archinest/observability');
const request = JSON.parse(process.env.ADAPTER_REQUEST);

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
  async postgres(settings) {
    const { TypeOrmConfigSection } = await import('@archinest/core');
    const { TypeOrmAdapter, TypeOrmModule } = await import('@archinest/postgres-typeorm');
    const { NestFactory } = await import('@nestjs/core');
    const config = Object.assign(new TypeOrmConfigSection(), settings);
    const app = await NestFactory.createApplicationContext(TypeOrmModule.forRoot({ config }), { logger: false });
    await app.get(TypeOrmAdapter).execute('SELECT 1 AS span_probe');
    await app.close();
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
