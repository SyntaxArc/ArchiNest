function environment(name: string): string | undefined {
  return process.env[name] || process.env[name.toUpperCase()] || undefined;
}

function isBypassed(url: URL): boolean {
  const host = url.hostname.toLowerCase();
  return (environment('no_proxy') ?? '')
    .split(',')
    .map((entry) => entry.trim().toLowerCase().replace(/^\*?\./, ''))
    .some((entry) => entry === '*' || entry === host || entry === url.host || (entry !== '' && host.endsWith(`.${entry}`)));
}

export function environmentProxy(url: URL): string | undefined {
  const value = environment(`${url.protocol.slice(0, -1)}_proxy`) ?? environment('all_proxy');
  return value === undefined || isBypassed(url) ? undefined : value;
}
