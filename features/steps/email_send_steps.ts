import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { EmailAttachmentDto, EmailAttachmentType, InvalidArgumentError } from '@archinest/core';
import type { EmailAdapter, SendEmailOptions } from '@archinest/email';
import { Given, Then, When } from '@cucumber/cucumber';
import type { ScenarioContext } from '../scenario_context.js';
import { runAdapterSpans } from '../test_apm.js';
import { ContainerManager } from '../test_containers.js';
import { captureError } from '../test_helpers.js';
import { delivered, emailConfig, handler, mailbox, mailpitApi, startHttpServer } from './email_support.js';

async function send(world: ScenarioContext, to: string, subject: string, body: string, options: SendEmailOptions = {}): Promise<void> {
  const recipients = to.split(',').map((address) => address.trim());
  const adapter = world.require<EmailAdapter>('email_adapter');
  world.store('email_error', await captureError(() => adapter.sendEmail(recipients, subject, body, options)));
}

async function temporaryFile(world: ScenarioContext, filename: string, content: string): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'email-attachment-'));
  world.onCleanup(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, filename);
  await writeFile(path, content);
  return path;
}

async function tryAttachment(world: ScenarioContext, action: () => Promise<unknown>): Promise<void> {
  world.store('email_error', await captureError(action));
}

function failure(world: ScenarioContext): InvalidArgumentError {
  const error = world.get('email_error');
  assert.ok(error instanceof InvalidArgumentError, String(error));
  return error;
}

When(
  'I send an email to {string} with subject {string} and body {string}',
  async function (this: ScenarioContext, to: string, subject: string, body: string) {
    await send(this, to, subject, body);
    assert.equal(this.get('email_error'), undefined);
  },
);

When(
  'I try to send an email to {string} with subject {string} and body {string}',
  async function (this: ScenarioContext, to: string, subject: string, body: string) {
    await send(this, to, subject, body);
  },
);

When(
  'I send an HTML email to {string} with subject {string} and body {string}',
  async function (this: ScenarioContext, to: string, subject: string, body: string) {
    await send(this, to, subject, body, { html: true });
  },
);

When(
  'I send an email to {string} using template {string} with name {string}',
  async function (this: ScenarioContext, to: string, template: string, name: string) {
    await send(this, to, 'Templated', 'ignored', { template, templateVars: { name } });
  },
);

When(
  'I send an email to {string} with cc {string} and bcc {string}',
  async function (this: ScenarioContext, to: string, cc: string, bcc: string) {
    await send(this, to, 'Copies', 'Body', { cc, bcc });
  },
);

When('I try to send an email to {string} with a subject containing a line break', async function (this: ScenarioContext, to: string) {
  await send(this, to, 'Hello\r\nBcc: evil@example.com', 'Hi there');
});

async function prepareAttachment(world: ScenarioContext, filename: string, source: string | Buffer, type: EmailAttachmentType): Promise<void> {
  world.store('email_attachment', await handler(world).createAttachment(source, filename, type));
}

Given('a FILE attachment {string} with content {string}', async function (this: ScenarioContext, filename: string, content: string) {
  await prepareAttachment(this, filename, await temporaryFile(this, filename, content), EmailAttachmentType.File);
});

Given('a file on disk {string} with content {string}', async function (this: ScenarioContext, filename: string, content: string) {
  this.store('email_file', await temporaryFile(this, filename, content));
});

Given('a BASE64 attachment {string} with content {string}', async function (this: ScenarioContext, filename: string, content: string) {
  await prepareAttachment(this, filename, Buffer.from(content).toString('base64'), EmailAttachmentType.Base64);
});

Given('a BINARY attachment {string} with content {string}', async function (this: ScenarioContext, filename: string, content: string) {
  await prepareAttachment(this, filename, Buffer.from(content), EmailAttachmentType.Binary);
});

Given('a BINARY attachment {string} streamed with content {string}', function (this: ScenarioContext, filename: string, content: string) {
  const attachment = EmailAttachmentDto.of({
    content: Readable.from([content]),
    filename,
    attachmentType: EmailAttachmentType.Binary,
    maxSize: 1024,
  });
  this.store('email_attachment', attachment);
});

Given(
  'a URL attachment {string} served with content {string} by a local HTTP server',
  async function (this: ScenarioContext, filename: string, content: string) {
    const server = await startHttpServer(this, content);
    this.store('email_requested', server.requested);
    await prepareAttachment(this, filename, `${server.url}/${filename}`, EmailAttachmentType.Url);
  },
);

Given('the URL attachment hosts {string} are allowed', function (this: ScenarioContext, hosts: string) {
  emailConfig(this).ATTACHMENTS.URL_ALLOWED_HOSTS = hosts.split(',');
});

Given('no URL attachment host is allowed', function (this: ScenarioContext) {
  emailConfig(this).ATTACHMENTS.URL_ALLOWED_HOSTS = [];
});

When('I send the email with the attachment', async function (this: ScenarioContext) {
  const attachment = this.require<EmailAttachmentDto>('email_attachment');
  await send(this, 'alice@example.com', 'Attached', 'See attachment', { attachments: [attachment] });
});

When('I send the email with the file path as attachment', async function (this: ScenarioContext) {
  await send(this, 'alice@example.com', 'Attached', 'See attachment', { attachments: [this.require<string>('email_file')] });
});

When('I try to create a URL attachment from {string}', async function (this: ScenarioContext, url: string) {
  await tryAttachment(this, () => handler(this).createAttachment(url, 'x.bin', EmailAttachmentType.Url));
});

When('I try to create a URL attachment from a truncated gzip response', async function (this: ScenarioContext) {
  const server = await startHttpServer(this, 'partial attachment', { truncatedGzip: true });
  await tryAttachment(this, () => handler(this).createAttachment(`${server.url}/truncated.bin`, 'truncated.bin', EmailAttachmentType.Url));
});

When(
  'I try to create a URL attachment of {int} bytes with a maximum size of {int} bytes',
  async function (this: ScenarioContext, size: number, maxSize: number) {
    const server = await startHttpServer(this, 'x'.repeat(size));
    await tryAttachment(this, () =>
      handler(this).createAttachment(`${server.url}/big.bin`, 'big.bin', EmailAttachmentType.Url, { maxSize }),
    );
  },
);

When(
  'I try to create a BINARY attachment {string} of {int} bytes with a maximum size of {int} bytes',
  async function (this: ScenarioContext, filename: string, size: number, maxSize: number) {
    await tryAttachment(this, () =>
      handler(this).createAttachment(Buffer.alloc(size, 'x'), filename, EmailAttachmentType.Binary, { maxSize }),
    );
  },
);

When(
  'I try to create a BINARY attachment {string} of {int} bytes with the configured maximum size',
  async function (this: ScenarioContext, filename: string, size: number) {
    await tryAttachment(this, () => handler(this).createAttachment(Buffer.alloc(size, 'x'), filename, EmailAttachmentType.Binary));
  },
);

Then('the attachment is rejected as an invalid argument with reason {string}', function (this: ScenarioContext, reason: string) {
  assert.equal(failure(this).details?.['reason'], reason);
});

Then('the attachment is rejected as an invalid argument for exceeding the maximum size', function (this: ScenarioContext) {
  assert.match(String(failure(this).details?.['detail']), /exceeds maximum allowed size/);
});

Then(/^Mailpit holds (\d+) emails?$/, async function (this: ScenarioContext, count: string) {
  const list = (await (await mailpitApi('/api/v1/messages', 'GET', mailbox(this))).json()) as { messages_count: number };
  assert.equal(list.messages_count, Number(count));
});

const addressList = (entries: { Address: string }[]): string => entries.map((entry) => entry.Address).join(', ');

Then('the delivered email has subject {string}', async function (this: ScenarioContext, subject: string) {
  assert.equal((await delivered(this)).Subject, subject);
});

Then('the delivered email is addressed to {string}', async function (this: ScenarioContext, to: string) {
  assert.equal(addressList((await delivered(this)).To), to);
});

Then('the delivered email has cc {string}', async function (this: ScenarioContext, cc: string) {
  assert.equal(addressList((await delivered(this)).Cc), cc);
});

Then('the delivered email has bcc {string}', async function (this: ScenarioContext, bcc: string) {
  assert.equal(addressList((await delivered(this)).Bcc), bcc);
});

Then('the delivered email is sent from {string}', async function (this: ScenarioContext, sender: string) {
  assert.equal((await delivered(this)).From.Address, sender);
});

Then('the delivered email body is plain text {string}', async function (this: ScenarioContext, body: string) {
  assert.equal((await delivered(this)).Text.trim(), body);
});

Then('the delivered email body is HTML {string}', async function (this: ScenarioContext, body: string) {
  assert.equal((await delivered(this)).HTML.trim(), body);
});

Then(
  'the delivered email has attachment {string} of type {string} with content {string}',
  async function (this: ScenarioContext, filename: string, contentType: string, content: string) {
    const message = await delivered(this);
    const parts = message.Attachments.filter((part) => part.FileName === filename);
    assert.equal(parts.length, 1);
    assert.equal(parts[0]?.ContentType.split(';')[0], contentType);
    const response = await mailpitApi(`/api/v1/message/${message.ID}/part/${parts[0]?.PartID}`, 'GET', mailbox(this));
    assert.equal(await response.text(), content);
  },
);

Then('the local HTTP server was asked for {string}', function (this: ScenarioContext, path: string) {
  assert.deepEqual(this.require<string[]>('email_requested'), [path]);
});

When('I call the Mailpit API with fetch', async function (this: ScenarioContext) {
  if (this.has('apm-target')) {
    await runAdapterSpans(this, 'mailpit', { url: ContainerManager.get('mailpit').apiUrl });
    return;
  }
  await (await mailpitApi('/api/v1/info')).json();
});
