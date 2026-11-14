export class HttpConfigSection {
  PROJECT_NAME = 'app';
  SERVE_HOST = '0.0.0.0';
  SERVE_PORT = 3000;
  RELOAD = false;
  GLOBAL_PREFIX = '';

  validate(): string[] {
    const isValidPort = Number.isInteger(this.SERVE_PORT) && this.SERVE_PORT >= 0 && this.SERVE_PORT <= 65535;
    return isValidPort ? [] : ['HTTP__SERVE_PORT must be an integer between 0 and 65535'];
  }
}
