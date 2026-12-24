export interface EnvironmentProxyOptions {
  socks?: boolean;
}

function environment(name: string): string {
  return process.env[name] || process.env[name.toUpperCase()] || '';
}

function isBypassed(url: URL): boolean {
  const host = url.hostname.toLowerCase();
  return environment('no_proxy')
    .split(',')
    .map((entry) => entry.trim().toLowerCase().replace(/^\*?\./, ''))
    .some((entry) => entry === '*' || (entry !== '' && (entry === host || entry === url.host || host.endsWith(`.${entry}`))));
}

export function environmentProxy(url: URL, { socks = false }: EnvironmentProxyOptions = {}): string | undefined {
  const values = [environment(`${url.protocol.slice(0, -1)}_proxy`), environment('all_proxy')];
  const proxy = values.find((value) => value !== '' && (socks || !value.toLowerCase().startsWith('socks')));
  if (proxy === undefined || isBypassed(url)) return undefined;
  return proxy.includes('://') ? proxy : `http://${proxy}`;
}
