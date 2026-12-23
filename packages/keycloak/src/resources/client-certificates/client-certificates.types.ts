export interface ClientCertificate {
  privateKey?: string;
  publicKey?: string;
  certificate?: string;
  kid?: string;
  jwks?: string;
}

export interface KeyStoreConfig {
  realmCertificate?: boolean;
  storePassword?: string;
  keyPassword?: string;
  keyAlias?: string;
  realmAlias?: string;
  format?: string;
  keySize?: number;
  validity?: number;
}
