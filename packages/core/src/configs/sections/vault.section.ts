import { defineNormalized, hideFields } from './section-fields.js';

export enum VaultAuthMethod {
  Token = 'token',
  AppRole = 'approle',
  Kubernetes = 'kubernetes',
  Userpass = 'userpass',
  Ldap = 'ldap',
  Okta = 'okta',
  Jwt = 'jwt',
  Aws = 'aws',
  Azure = 'azure',
  Gcp = 'gcp',
  Github = 'github',
  Cert = 'cert',
}

export class VaultAppRoleConfigSection {
  ROLE_ID = '';
  SECRET_ID = '';
  SECRET_ID_FILE = '';
  MOUNT_POINT = 'approle';

  constructor() {
    hideFields<VaultAppRoleConfigSection>(this, ['SECRET_ID']);
  }
}

export class VaultKubernetesConfigSection {
  ROLE = '';
  JWT_PATH = '/var/run/secrets/kubernetes.io/serviceaccount/token';
  MOUNT_POINT = 'kubernetes';
}

export class VaultUserpassConfigSection {
  MOUNT_POINT = 'userpass';
}

export class VaultLdapConfigSection {
  MOUNT_POINT = 'ldap';
}

export class VaultOktaConfigSection {
  MOUNT_POINT = 'okta';
}

export class VaultJwtConfigSection {
  ROLE = '';
  JWT = '';
  JWT_FILE = '';
  MOUNT_POINT = 'jwt';

  constructor() {
    hideFields<VaultJwtConfigSection>(this, ['JWT']);
  }
}

export class VaultAwsConfigSection {
  ACCESS_KEY = '';
  SECRET_KEY = '';
  SESSION_TOKEN = '';
  ROLE = '';
  REGION = 'us-east-1';
  MOUNT_POINT = 'aws';

  constructor() {
    hideFields<VaultAwsConfigSection>(this, ['SECRET_KEY', 'SESSION_TOKEN']);
  }
}

export class VaultAzureConfigSection {
  ROLE = '';
  JWT = '';
  JWT_FILE = '';
  SUBSCRIPTION_ID = '';
  RESOURCE_GROUP_NAME = '';
  VM_NAME = '';
  VMSS_NAME = '';
  MOUNT_POINT = 'azure';

  constructor() {
    hideFields<VaultAzureConfigSection>(this, ['JWT']);
  }
}

export class VaultGcpConfigSection {
  ROLE = '';
  JWT = '';
  JWT_FILE = '';
  MOUNT_POINT = 'gcp';

  constructor() {
    hideFields<VaultGcpConfigSection>(this, ['JWT']);
  }
}

export class VaultGithubConfigSection {
  TOKEN = '';
  TOKEN_FILE = '';
  MOUNT_POINT = 'github';

  constructor() {
    hideFields<VaultGithubConfigSection>(this, ['TOKEN']);
  }
}

export class VaultCertConfigSection {
  NAME = '';
  MOUNT_POINT = 'cert';
}

export class VaultTlsConfigSection {
  VERIFY_SSL = true;
  CA_CERT_PATH = '';
  CLIENT_CERT_PATH = '';
  CLIENT_KEY_PATH = '';

  validate(): string[] {
    return (this.CLIENT_CERT_PATH === '') === (this.CLIENT_KEY_PATH === '')
      ? []
      : ['VAULT__TLS__CLIENT_CERT_PATH and VAULT__TLS__CLIENT_KEY_PATH must be set together'];
  }
}

export class VaultHttpConfigSection {
  CONNECT_TIMEOUT = 5;
  READ_TIMEOUT = 10;
  RETRIES_MAX_ATTEMPTS = 3;

  validate(): string[] {
    const issues: string[] = [];
    if (!(this.CONNECT_TIMEOUT > 0)) issues.push('VAULT__HTTP__CONNECT_TIMEOUT must be greater than 0');
    if (!(this.READ_TIMEOUT > 0)) issues.push('VAULT__HTTP__READ_TIMEOUT must be greater than 0');
    if (!Number.isInteger(this.RETRIES_MAX_ATTEMPTS) || this.RETRIES_MAX_ATTEMPTS < 0) {
      issues.push('VAULT__HTTP__RETRIES_MAX_ATTEMPTS must be a non-negative integer');
    }
    return issues;
  }
}

export class VaultTokenRenewalConfigSection {
  AUTO_RENEW_TOKEN = false;
  RENEW_THRESHOLD_SECONDS = 60;
}

export class VaultConfigSection {
  ENABLED = false;
  ADDR = '';
  NAMESPACE = '';
  AUTH_METHOD: VaultAuthMethod = VaultAuthMethod.Token;

  TOKEN = '';
  TOKEN_FILE = '';
  USERNAME = '';
  PASSWORD = '';
  PASSWORD_FILE = '';
  MOUNT_POINT = 'secret';
  SECRET_PATHS: string[] = [];
  SECRET_CACHE_TTL = 0;

  APPROLE = new VaultAppRoleConfigSection();
  KUBERNETES = new VaultKubernetesConfigSection();
  USERPASS = new VaultUserpassConfigSection();
  LDAP = new VaultLdapConfigSection();
  OKTA = new VaultOktaConfigSection();
  JWT_AUTH = new VaultJwtConfigSection();
  AWS = new VaultAwsConfigSection();
  AZURE = new VaultAzureConfigSection();
  GCP = new VaultGcpConfigSection();
  GITHUB = new VaultGithubConfigSection();
  CERT = new VaultCertConfigSection();
  TLS = new VaultTlsConfigSection();
  HTTP = new VaultHttpConfigSection();
  TOKEN_RENEWAL = new VaultTokenRenewalConfigSection();

  constructor() {
    hideFields<VaultConfigSection>(this, ['TOKEN', 'PASSWORD']);
    defineNormalized<VaultConfigSection>(this, 'AUTH_METHOD', (value) => value.trim().toLowerCase());
  }

  validate(): string[] {
    const methods: string[] = Object.values(VaultAuthMethod);
    return methods.includes(this.AUTH_METHOD) ? [] : [`VAULT__AUTH_METHOD must be one of ${methods.join(', ')}`];
  }
}
