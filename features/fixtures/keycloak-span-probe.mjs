import '@archinest/observability/register';

const { KeycloakConfigSection } = await import('@archinest/core');
const { KeycloakAdapter } = await import('@archinest/keycloak');
const { shutdownObservability } = await import('@archinest/observability');

const config = Object.assign(new KeycloakConfigSection(), {
  SERVER_URL: process.env.PROBE_KEYCLOAK_URL,
  REALM: 'archinest',
  CLIENT_ID: 'archinest-app',
  ADMIN_REALM: 'archinest',
  ADMIN_CLIENT_ID: 'archinest-admin',
  ADMIN_CLIENT_SECRET: 'admin-secret',
  MAX_RETRIES: 0,
});
const realm = await new KeycloakAdapter(config).realms.get();
await shutdownObservability();
console.log(realm.realm);
