import { hideFields } from './section-fields.js';

export class DatetimeConfigSection {
  TIME_IR_API_KEY = '';
  TIME_IR_API_ENDPOINT = 'https://api.time.ir/v1/event/fa/events/calendar';
  REQUEST_TIMEOUT = 5;
  MAX_RETRIES = 3;
  CACHE_TTL = 86_400;
  HISTORICAL_CACHE_TTL = 604_800;

  constructor() {
    hideFields(this, ['TIME_IR_API_KEY']);
  }

  validate(): string[] {
    const issues: string[] = [];
    if (!(this.REQUEST_TIMEOUT > 0)) issues.push('DATETIME__REQUEST_TIMEOUT must be greater than 0');
    if (!Number.isInteger(this.MAX_RETRIES) || this.MAX_RETRIES < 0) {
      issues.push('DATETIME__MAX_RETRIES must be a non-negative integer');
    }
    return issues;
  }
}
