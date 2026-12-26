import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { gzipSync } from 'node:zlib';
import { EmailConfigSection } from '@archinest/core';
import { AttachmentHandler, EmailAdapter, EmailConnectionPool } from '@archinest/email';
import type { ScenarioContext } from '../scenario_context.js';
import { ContainerManager, MailpitTestContainer } from '../test_containers.js';

export function emailConfig(world: ScenarioContext): EmailConfigSection {
  const existing = world.get<EmailConfigSection>('email_config');
  if (existing !== undefined) return existing;
  const config = new EmailConfigSection();
  config.POOL.SIZE = 1;
  world.store('email_config', config);
  return config;
}

export function configureMailpit(world: ScenarioContext, name: 'mailpit' | 'mailpit-plain'): void {
  const mailpit = ContainerManager.get(name);
  const config = emailConfig(world);
  config.SMTP_SERVER = mailpit.host;
  config.SMTP_PORT = mailpit.smtpPort;
  config.USERNAME = MailpitTestContainer.username;
  config.PASSWORD = MailpitTestContainer.password;
  config.TLS.CA_FILE = mailpit.caFile;
  world.store('mailpit_name', name);
}

export function createAdapter(world: ScenarioContext): EmailAdapter {
  const adapter = new EmailAdapter(emailConfig(world));
  world.store('email_adapter', adapter);
  world.onCleanup(() => adapter.close());
  return adapter;
}

export function createPool(world: ScenarioContext): void {
  const pool = new EmailConnectionPool(emailConfig(world));
  world.store('email_pool', pool);
  world.onCleanup(() => pool.close());
}

export function handler(world: ScenarioContext): AttachmentHandler {
  return new AttachmentHandler(emailConfig(world).ATTACHMENTS);
}

export async function startHttpServer(
  world: ScenarioContext,
  content: string,
  { truncatedGzip = false } = {},
): Promise<{ url: string; requested: string[] }> {
  const requested: string[] = [];
  const payload = truncatedGzip ? gzipSync(content).subarray(0, -8) : Buffer.from(content);
  const headers = { 'content-length': payload.length, ...(truncatedGzip ? { 'content-encoding': 'gzip' } : {}) };
  const server = createServer((request, response) => {
    requested.push(request.url ?? '');
    response.writeHead(200, headers);
    response.end(payload);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  world.onCleanup(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, requested };
}

export async function mailpitApi(path: string, method = 'GET', name: 'mailpit' | 'mailpit-plain' = 'mailpit'): Promise<Response> {
  const response = await fetch(`${ContainerManager.get(name).apiUrl}${path}`, { method });
  if (!response.ok) throw new Error(`Mailpit answered ${response.status} to ${method} ${path}`);
  return response;
}

export interface DeliveredEmail {
  ID: string;
  Subject: string;
  Text: string;
  HTML: string;
  From: { Address: string };
  To: { Address: string }[];
  Cc: { Address: string }[];
  Bcc: { Address: string }[];
  Attachments: { PartID: string; FileName: string; ContentType: string }[];
}

export function mailbox(world: ScenarioContext): 'mailpit' | 'mailpit-plain' {
  return world.get<'mailpit' | 'mailpit-plain'>('mailpit_name') ?? 'mailpit';
}

export async function delivered(world: ScenarioContext): Promise<DeliveredEmail> {
  const name = mailbox(world);
  const list = (await (await mailpitApi('/api/v1/messages', 'GET', name)).json()) as { messages: { ID: string }[] };
  const [first] = list.messages;
  if (first === undefined) throw new Error('no email was delivered');
  return (await (await mailpitApi(`/api/v1/message/${first.ID}`, 'GET', name)).json()) as DeliveredEmail;
}
