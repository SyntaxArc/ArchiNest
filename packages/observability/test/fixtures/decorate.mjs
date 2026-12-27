export function method(target, name, ...decorators) {
  let descriptor = Object.getOwnPropertyDescriptor(target.prototype, name);
  for (const decorator of [...decorators].reverse()) descriptor = decorator(target.prototype, name, descriptor) ?? descriptor;
  Object.defineProperty(target.prototype, name, descriptor);
}

export function parameter(target, name, index, decorator) {
  decorator(target.prototype, name, index);
}

export function dependency(target, index, decorator) {
  decorator(target, undefined, index);
}

export function decorated(target, ...decorators) {
  for (const decorator of [...decorators].reverse()) decorator(target);
  return target;
}

export async function untilToldToClose() {
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) {
    if (String(chunk).includes('close')) return;
  }
}
