import '@archinest/observability/register';

const { KeycloakConfigSection } = await import('@archinest/core');
const { KeycloakAdapter } = await import('@archinest/keycloak');
const { shutdownObservability } = await import('@archinest/observability');

const config = new KeycloakConfigSection();
config.SERVER_URL = process.env.PROBE_KEYCLOAK_URL;
config.REALM_NAME = 'archinest';
config.CLIENT_ID = 'archinest-app';
config.ADMIN.IS_ENABLED = true;
config.ADMIN.REALM_NAME = 'archinest';
config.ADMIN.CLIENT_ID = 'archinest-admin';
config.ADMIN.CLIENT_SECRET_KEY = 'admin-secret';
config.MAX_RETRIES = 0;
const realm = await new KeycloakAdapter(config).realms.get();
await shutdownObservability();
console.log(realm.realm);
