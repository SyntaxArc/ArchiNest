export class CacheConfigSection {
  KEY_PREFIX = 'archinest:';
  DEFAULT_TTL_SECONDS = 60;
  TTL_JITTER_RATIO = 0.1;

  validate(): string[] {
    const issues: string[] = [];
    if (!Number.isInteger(this.DEFAULT_TTL_SECONDS) || this.DEFAULT_TTL_SECONDS < 1) {
      issues.push('CACHE__DEFAULT_TTL_SECONDS must be a positive integer');
    }
    if (this.TTL_JITTER_RATIO < 0 || this.TTL_JITTER_RATIO > 1) {
      issues.push('CACHE__TTL_JITTER_RATIO must be between 0 and 1');
    }
    return issues;
  }
}
