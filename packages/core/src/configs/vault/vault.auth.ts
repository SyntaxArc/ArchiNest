import { readFile } from 'node:fs/promises';
import { ConfigurationError } from '../../models/errors/system.errors.js';
import { VaultAuthMethod } from '../sections/vault.section.js';
import type { VaultConfigSection } from '../sections/vault.section.js';
import { awsLoginBody } from './vault.aws.js';

export interface VaultLogin {
  path: string;
  body: Record<string, string>;
}

export function vaultError(operation: string, reason: string, cause?: unknown): ConfigurationError {
  return new ConfigurationError({ operation, reason }, cause === undefined ? {} : { cause });
}

async function readSecretFile(path: string): Promise<string> {
  try {
    return (await readFile(path, 'utf8')).trim();
  } catch (error) {
    throw vaultError('vault_read_secret_file', 'Failed to read secret file', error);
  }
}

async function fileOrValue(file: string, value: string): Promise<string> {
  return file === '' ? value : readSecretFile(file);
}

function required(value: string, reason: string): string {
  if (value === '') throw vaultError('vault_auth', reason);
  return value;
}

function loginPath(mountPoint: string): string {
  return `auth/${mountPoint.split('/').filter(Boolean).map(encodeURIComponent).join('/')}/login`;
}

async function appRoleLogin({ APPROLE }: VaultConfigSection): Promise<VaultLogin> {
  const roleId = required(APPROLE.ROLE_ID, 'APPROLE.ROLE_ID is required for approle auth');
  const secretId = required(
    await fileOrValue(APPROLE.SECRET_ID_FILE, APPROLE.SECRET_ID),
    'APPROLE.SECRET_ID or APPROLE.SECRET_ID_FILE is required for approle auth',
  );
  return { path: loginPath(APPROLE.MOUNT_POINT), body: { role_id: roleId, secret_id: secretId } };
}

async function kubernetesLogin({ KUBERNETES }: VaultConfigSection): Promise<VaultLogin> {
  const role = required(KUBERNETES.ROLE, 'KUBERNETES.ROLE is required for kubernetes auth');
  const jwt = await readSecretFile(KUBERNETES.JWT_PATH);
  return { path: loginPath(KUBERNETES.MOUNT_POINT), body: { role, jwt } };
}

async function passwordLogin(config: VaultConfigSection, mountPoint: string): Promise<VaultLogin> {
  const username = required(config.USERNAME, 'USERNAME is required for userpass/ldap/okta auth');
  const password = required(
    await fileOrValue(config.PASSWORD_FILE, config.PASSWORD),
    'PASSWORD or PASSWORD_FILE is required for userpass/ldap/okta auth',
  );
  return { path: `${loginPath(mountPoint)}/${encodeURIComponent(username)}`, body: { password } };
}

async function assertionLogin(
  group: 'JWT_AUTH' | 'AZURE' | 'GCP',
  method: VaultAuthMethod,
  section: { ROLE: string; JWT: string; JWT_FILE: string; MOUNT_POINT: string },
): Promise<VaultLogin> {
  const role = required(section.ROLE, `${group}.ROLE is required for ${method} auth`);
  const jwt = required(
    await fileOrValue(section.JWT_FILE, section.JWT),
    `${group}.JWT or ${group}.JWT_FILE is required for ${method} auth`,
  );
  return { path: loginPath(section.MOUNT_POINT), body: { role, jwt } };
}

async function azureLogin({ AZURE }: VaultConfigSection): Promise<VaultLogin> {
  const login = await assertionLogin('AZURE', VaultAuthMethod.Azure, AZURE);
  const optional = {
    subscription_id: AZURE.SUBSCRIPTION_ID,
    resource_group_name: AZURE.RESOURCE_GROUP_NAME,
    vm_name: AZURE.VM_NAME,
    vmss_name: AZURE.VMSS_NAME,
  };
  Object.assign(login.body, Object.fromEntries(Object.entries(optional).filter(([, value]) => value !== '')));
  return login;
}

async function githubLogin({ GITHUB }: VaultConfigSection): Promise<VaultLogin> {
  const token = required(
    await fileOrValue(GITHUB.TOKEN_FILE, GITHUB.TOKEN),
    'GITHUB.TOKEN or GITHUB.TOKEN_FILE is required for github auth',
  );
  return { path: loginPath(GITHUB.MOUNT_POINT), body: { token } };
}

function awsLogin({ AWS }: VaultConfigSection): VaultLogin {
  if (AWS.ACCESS_KEY === '' || AWS.SECRET_KEY === '') {
    throw vaultError('vault_auth', 'AWS.ACCESS_KEY and AWS.SECRET_KEY are required for aws auth');
  }
  return { path: loginPath(AWS.MOUNT_POINT), body: awsLoginBody(AWS) };
}

export async function staticToken(config: VaultConfigSection): Promise<string> {
  return required(await fileOrValue(config.TOKEN_FILE, config.TOKEN), 'TOKEN or TOKEN_FILE is required for token auth');
}

export async function vaultLogin(config: VaultConfigSection): Promise<VaultLogin> {
  switch (config.AUTH_METHOD) {
    case VaultAuthMethod.AppRole:
      return appRoleLogin(config);
    case VaultAuthMethod.Kubernetes:
      return kubernetesLogin(config);
    case VaultAuthMethod.Userpass:
      return passwordLogin(config, config.USERPASS.MOUNT_POINT);
    case VaultAuthMethod.Ldap:
      return passwordLogin(config, config.LDAP.MOUNT_POINT);
    case VaultAuthMethod.Okta:
      return passwordLogin(config, config.OKTA.MOUNT_POINT);
    case VaultAuthMethod.Jwt:
      return assertionLogin('JWT_AUTH', VaultAuthMethod.Jwt, config.JWT_AUTH);
    case VaultAuthMethod.Azure:
      return azureLogin(config);
    case VaultAuthMethod.Gcp:
      return assertionLogin('GCP', VaultAuthMethod.Gcp, config.GCP);
    case VaultAuthMethod.Github:
      return githubLogin(config);
    case VaultAuthMethod.Aws:
      return awsLogin(config);
    case VaultAuthMethod.Cert:
      return { path: loginPath(config.CERT.MOUNT_POINT), body: config.CERT.NAME === '' ? {} : { name: config.CERT.NAME } };
    default:
      throw vaultError('vault_auth', `Unsupported AUTH_METHOD: ${String(config.AUTH_METHOD)}`);
  }
}
