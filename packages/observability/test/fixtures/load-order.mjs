import { createRequire, registerHooks, syncBuiltinESMExports } from 'node:module';

const moduleApi = createRequire(import.meta.url)('node:module');
const original = moduleApi.register;
const events = [];

moduleApi.register = (...args) => {
  events.push('hook');
  return original.apply(moduleApi, args);
};
syncBuiltinESMExports();

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@archinest/core' || specifier.startsWith('@opentelemetry/sdk-')) events.push(specifier);
    return nextResolve(specifier, context);
  },
});

await import('@archinest/observability/register');
console.log(JSON.stringify(events));
