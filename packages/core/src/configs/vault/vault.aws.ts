import { createHash, createHmac } from 'node:crypto';
import type { VaultAwsConfigSection } from '../sections/vault.section.js';

const STS_BODY = 'Action=GetCallerIdentity&Version=2011-06-15';

function hmac(key: string | Buffer, data: string): Buffer {
  return createHmac('sha256', key).update(data).digest();
}

function sha256(data: string): string {
  return createHash('sha256').update(data).digest('hex');
}

export function awsSigningKey(secretKey: string, date: string, region: string, service: string): Buffer {
  return hmac(hmac(hmac(hmac(`AWS4${secretKey}`, date), region), service), 'aws4_request');
}

function encoded(value: string): string {
  return Buffer.from(value).toString('base64');
}

export function awsLoginBody(config: VaultAwsConfigSection, now = new Date()): Record<string, string> {
  const host = config.REGION === 'us-east-1' ? 'sts.amazonaws.com' : `sts.${config.REGION}.amazonaws.com`;
  const timestamp = now.toISOString().replace(/[-:]|\.\d{3}/g, '');
  const date = timestamp.slice(0, 8);
  const headers: Record<string, string> = {
    'Content-Length': String(STS_BODY.length),
    'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8',
    Host: host,
    'X-Amz-Date': timestamp,
    ...(config.SESSION_TOKEN === '' ? {} : { 'X-Amz-Security-Token': config.SESSION_TOKEN }),
  };
  const sorted = Object.entries(headers)
    .map(([name, value]) => [name.toLowerCase(), value] as const)
    .sort(([first], [second]) => (first < second ? -1 : 1));
  const signedHeaders = sorted.map(([name]) => name).join(';');
  const canonical = ['POST', '/', '', ...sorted.map(([name, value]) => `${name}:${value}`), '', signedHeaders, sha256(STS_BODY)].join('\n');
  const scope = `${date}/${config.REGION}/sts/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', timestamp, scope, sha256(canonical)].join('\n');
  const signature = hmac(awsSigningKey(config.SECRET_KEY, date, config.REGION, 'sts'), toSign).toString('hex');
  headers['Authorization'] = `AWS4-HMAC-SHA256 Credential=${config.ACCESS_KEY}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  return {
    iam_http_request_method: 'POST',
    iam_request_url: encoded(`https://${host}/`),
    iam_request_body: encoded(STS_BODY),
    iam_request_headers: encoded(JSON.stringify(headers)),
    ...(config.ROLE === '' ? {} : { role: config.ROLE }),
  };
}
