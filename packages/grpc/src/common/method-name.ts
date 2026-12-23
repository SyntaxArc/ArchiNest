export interface GrpcMethodName {
  fullName: string;
  package: string | undefined;
  service: string;
  method: string | undefined;
}

export function parseMethodName(path: string): GrpcMethodName {
  const fullName = path.startsWith('/') ? path.slice(1) : path;
  const [qualified = '', method] = fullName.split('/');
  const lastDot = qualified.lastIndexOf('.');
  return {
    fullName,
    package: lastDot === -1 ? undefined : qualified.slice(0, lastDot),
    service: qualified.slice(lastDot + 1),
    method: method === '' ? undefined : method,
  };
}
