import { createRequire, syncBuiltinESMExports } from 'node:module';

const require = createRequire(import.meta.url);

export function patchPreloadedBuiltins(): void {
  require('node:http');
  require('node:https');
  syncBuiltinESMExports();
}
