import { hideFields } from './section-fields.js';

export class FileConfigSection {
  SECRET_KEY = '';
  DEFAULT_EXPIRY_MINUTES = 60;
  ALLOWED_EXTENSIONS: string[] = ['jpg', 'jpeg', 'png'];

  constructor() {
    hideFields(this, ['SECRET_KEY']);
  }

  validate(): string[] {
    return this.DEFAULT_EXPIRY_MINUTES >= 1 ? [] : ['FILE__DEFAULT_EXPIRY_MINUTES must be at least 1'];
  }
}
