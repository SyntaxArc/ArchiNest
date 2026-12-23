export class FileConfigSection {
  SECRET_KEY = '';
  DEFAULT_EXPIRY_MINUTES = 60;
  ALLOWED_EXTENSIONS: string[] = ['jpg', 'jpeg', 'png'];

  constructor() {
    Object.defineProperty(this, 'SECRET_KEY', {
      value: this.SECRET_KEY,
      writable: true,
      enumerable: false,
      configurable: true,
    });
  }

  validate(): string[] {
    return this.DEFAULT_EXPIRY_MINUTES >= 1 ? [] : ['FILE__DEFAULT_EXPIRY_MINUTES must be at least 1'];
  }
}
