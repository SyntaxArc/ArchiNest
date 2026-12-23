import { readFile } from 'node:fs/promises';
import { encodePath, vaultRequest } from './vault.http.js';
import { optional, VaultAuthMethod, vaultError } from './vault.settings.js';
import type { VaultSettings } from './vault.settings.js';

const SERVICE_ACCOUNT_TOKEN = '/var/run/secrets/kubernetes.io/serviceaccount/token';

interface Login {
  path: string;
  body: Record<string, string>;
}

async function readSecretFile(path: string): Promise<string> {
  try {
    return (await readFile(path, 'utf8')).trim();
  } catch (error) {
    throw vaultError('vault_read_secret_file', 'Failed to read secret file', error);
  }
}

async function fileOrValue(settings: VaultSettings, name: string): Promise<string | undefined> {
  const file = optional(settings.env, `${name}_FILE`);
  return file === undefined ? optional(settings.env, name) : readSecretFile(file);
}

function required(value: string | undefined, reason: string): string {
  if (value === undefined || value === '') throw vaultError('vault_auth', reason);
  return value;
}

function mount(settings: VaultSettings, group: string, fallback: string): string {
  return `auth/${encodePath(optional(settings.env, `VAULT__${group}__MOUNT_POINT`) ?? fallback)}/login`;
}

async function appRoleLogin(settings: VaultSettings): Promise<Login> {
  const roleId = required(optional(settings.env, 'VAULT__APPROLE__ROLE_ID'), 'APPROLE.ROLE_ID is required for approle auth');
  const secretId = required(
    await fileOrValue(settings, 'VAULT__APPROLE__SECRET_ID'),
    'APPROLE.SECRET_ID or APPROLE.SECRET_ID_FILE is required for approle auth',
  );
  return { path: mount(settings, 'APPROLE', 'approle'), body: { role_id: roleId, secret_id: secretId } };
}

async function kubernetesLogin(settings: VaultSettings): Promise<Login> {
  const role = required(optional(settings.env, 'VAULT__KUBERNETES__ROLE'), 'KUBERNETES.ROLE is required for kubernetes auth');
  const jwt = await readSecretFile(optional(settings.env, 'VAULT__KUBERNETES__JWT_PATH') ?? SERVICE_ACCOUNT_TOKEN);
  return { path: mount(settings, 'KUBERNETES', 'kubernetes'), body: { role, jwt } };
}

async function passwordLogin(settings: VaultSettings): Promise<Login> {
  const username = required(optional(settings.env, 'VAULT__USERNAME'), 'USERNAME is required for userpass/ldap/okta auth');
  const password = required(
    await fileOrValue(settings, 'VAULT__PASSWORD'),
    'PASSWORD or PASSWORD_FILE is required for userpass/ldap/okta auth',
  );
  const path = mount(settings, settings.authMethod.toUpperCase(), settings.authMethod);
  return { path: `${path}/${encodeURIComponent(username)}`, body: { password } };
}

async function jwtLogin(settings: VaultSettings, group: 'JWT_AUTH' | 'AZURE' | 'GCP', fallback: string): Promise<Login> {
  const role = required(optional(settings.env, `VAULT__${group}__ROLE`), `${group}.ROLE is required for ${fallback} auth`);
  const jwt = required(
    await fileOrValue(settings, `VAULT__${group}__JWT`),
    `${group}.JWT or ${group}.JWT_FILE is required for ${fallback} auth`,
  );
  const body: Record<string, string> = { role, jwt };
  if (group === 'AZURE') {
    for (const field of ['SUBSCRIPTION_ID', 'RESOURCE_GROUP_NAME', 'VM_NAME', 'VMSS_NAME']) {
      const value = optional(settings.env, `VAULT__AZURE__${field}`);
      if (value !== undefined) body[field.toLowerCase()] = value;
    }
  }
  return { path: mount(settings, group, fallback), body };
}

async function githubLogin(settings: VaultSettings): Promise<Login> {
  const token = required(
    await fileOrValue(settings, 'VAULT__GITHUB__TOKEN'),
    'GITHUB.TOKEN or GITHUB.TOKEN_FILE is required for github auth',
  );
  return { path: mount(settings, 'GITHUB', 'github'), body: { token } };
}

function loginFor(settings: VaultSettings): Promise<Login> {
  switch (settings.authMethod) {
    case VaultAuthMethod.AppRole:
      return appRoleLogin(settings);
    case VaultAuthMethod.Kubernetes:
      return kubernetesLogin(settings);
    case VaultAuthMethod.Userpass:
    case VaultAuthMethod.Ldap:
    case VaultAuthMethod.Okta:
      return passwordLogin(settings);
    case VaultAuthMethod.Jwt:
      return jwtLogin(settings, 'JWT_AUTH', 'jwt');
    case VaultAuthMethod.Azure:
      return jwtLogin(settings, 'AZURE', 'azure');
    case VaultAuthMethod.Gcp:
      return jwtLogin(settings, 'GCP', 'gcp');
    case VaultAuthMethod.Github:
      return githubLogin(settings);
    default:
      throw vaultError('vault_auth', `Unsupported AUTH_METHOD: ${settings.authMethod}`);
  }
}

export async function vaultToken(settings: VaultSettings): Promise<string> {
  if (settings.authMethod === VaultAuthMethod.Token) {
    return required(await fileOrValue(settings, 'VAULT__TOKEN'), 'TOKEN or TOKEN_FILE is required for token auth');
  }
  const login = await loginFor(settings);
  let response: unknown;
  try {
    response = await vaultRequest(settings, { method: 'POST', ...login });
  } catch (error) {
    throw vaultError('vault_auth', `Vault authentication failed (${settings.authMethod})`, error);
  }
  const token = (response as { auth?: { client_token?: unknown } } | null)?.auth?.client_token;
  return required(typeof token === 'string' ? token : undefined, `Vault returned no token for ${settings.authMethod} auth`);
}
