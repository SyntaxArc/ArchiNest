import { env } from 'node:process';
import { loadSharedConfigFiles } from '@smithy/core/config';
import type { MinioConfigSection, MinioProxies } from '@archinest/core';

const DEFAULT_REGION = 'us-east-1';
const AWS_HOST = /(^|\.)amazonaws\.com(\.cn)?$/;

function variable(...names: string[]): string {
  return names.map((name) => env[name]).find((value) => value !== undefined && value !== '') ?? '';
}

function isBypassed(url: URL): boolean {
  const entries = variable('no_proxy', 'NO_PROXY')
    .split(',')
    .map((entry) => entry.trim().replace(/^\*?\./, ''))
    .filter((entry) => entry !== '');
  return entries.some(
    (entry) => entry === '*' || entry === url.host || url.hostname === entry || url.hostname.endsWith(`.${entry}`),
  );
}

export function proxiesFor(config: MinioConfigSection, endpoint: string): MinioProxies {
  if (config.PROXIES.http !== '' || config.PROXIES.https !== '') return config.PROXIES;
  if (isBypassed(new URL(endpoint))) return { http: '', https: '' };
  return { http: variable('http_proxy', 'HTTP_PROXY'), https: variable('https_proxy', 'HTTPS_PROXY') };
}

export function caBundle(config: MinioConfigSection): string {
  return config.CA_BUNDLE === '' ? variable('AWS_CA_BUNDLE') : config.CA_BUNDLE;
}

export function regionOf(config: MinioConfigSection): string | (() => Promise<string>) {
  const known = config.REGION === '' ? variable('AWS_REGION', 'AWS_DEFAULT_REGION') : config.REGION;
  if (known !== '') return known;
  return async () => {
    const { configFile } = await loadSharedConfigFiles();
    const profile = config.PROFILE_NAME === '' ? variable('AWS_PROFILE') : config.PROFILE_NAME;
    return configFile[profile === '' ? 'default' : profile]?.['region'] ?? DEFAULT_REGION;
  };
}

export function usesPathStyle(config: MinioConfigSection, endpoint: string): boolean {
  if (config.ADDRESSING_STYLE !== 'auto') return config.ADDRESSING_STYLE === 'path';
  return !AWS_HOST.test(new URL(endpoint).hostname);
}
