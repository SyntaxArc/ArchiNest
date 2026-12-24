import { defineOptionalStringList, hideFields } from './section-fields.js';

export type EmailTlsMode = 'none' | 'starttls' | 'implicit';

const TLS_MODES: readonly string[] = ['none', 'starttls', 'implicit'];
const TLS_FIELDS: readonly string[] = ['MODE', 'CA_FILE'];

export class EmailTlsConfigSection {
  MODE: EmailTlsMode = 'starttls';
  CA_FILE = '';
}

export class EmailPoolConfigSection {
  SIZE = 5;
  CONNECTION_TIMEOUT = 30;
  CONNECTION_REFRESH_SECONDS = 300;
}

export class EmailAttachmentsConfigSection {
  URL_TIMEOUT = 30;
  declare URL_ALLOWED_HOSTS: string[] | undefined;
  MAX_SIZE = 5 * 1024 * 1024;

  constructor() {
    defineOptionalStringList(this, 'URL_ALLOWED_HOSTS');
  }
}

const atLeast = (value: number, minimum: number): boolean => Number.isInteger(value) && value >= minimum;

export class EmailConfigSection {
  SMTP_SERVER = '';
  SMTP_PORT = 587;
  USERNAME = '';
  PASSWORD = '';
  FROM_ADDRESS = '';
  LOCAL_HOSTNAME = '';
  SOURCE_ADDRESS = '';
  SOURCE_PORT = 0;
  MAX_RETRIES = 3;
  TLS = new EmailTlsConfigSection();
  POOL = new EmailPoolConfigSection();
  ATTACHMENTS = new EmailAttachmentsConfigSection();

  constructor() {
    hideFields(this, ['PASSWORD']);
  }

  validate(): string[] {
    const issues: string[] = [];
    if (!atLeast(this.SOURCE_PORT, 0) || this.SOURCE_PORT > 65535) issues.push('EMAIL__SOURCE_PORT must be between 0 and 65535');
    if (!TLS_MODES.includes(this.TLS.MODE)) issues.push('EMAIL__TLS__MODE must be none, starttls or implicit');
    for (const field of Object.keys(this.TLS)) {
      if (!TLS_FIELDS.includes(field)) issues.push(`EMAIL__TLS__${field} is not a setting`);
    }
    if (!atLeast(this.POOL.SIZE, 1)) issues.push('EMAIL__POOL__SIZE must be at least 1');
    if (!(this.POOL.CONNECTION_TIMEOUT > 0)) issues.push('EMAIL__POOL__CONNECTION_TIMEOUT must be greater than 0');
    if (!atLeast(this.POOL.CONNECTION_REFRESH_SECONDS, 1)) {
      issues.push('EMAIL__POOL__CONNECTION_REFRESH_SECONDS must be at least 1');
    }
    if (!atLeast(this.MAX_RETRIES, 1)) issues.push('EMAIL__MAX_RETRIES must be at least 1');
    if (!(this.ATTACHMENTS.URL_TIMEOUT > 0)) issues.push('EMAIL__ATTACHMENTS__URL_TIMEOUT must be greater than 0');
    const hosts = this.ATTACHMENTS.URL_ALLOWED_HOSTS;
    if (hosts !== undefined && !Array.isArray(hosts)) {
      issues.push('EMAIL__ATTACHMENTS__URL_ALLOWED_HOSTS must be a comma separated list or a JSON array of strings');
    }
    return issues;
  }
}
