<!-- Generated from docs/tutorials/adapters/email.md by "npm run docs:readmes". Edit that page instead. -->

# @archinest/email

`@archinest/email` sends mail over SMTP through `EmailPort`. The adapter keeps a small pool of connections, retries
failed sends and creates an OpenTelemetry span for each message.

[Documentation](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/email/) · [API reference](https://syntaxarc.github.io/ArchiNest/api_reference/adapters/email/) · [Changelog](https://syntaxarc.github.io/ArchiNest/community/changelog/) · [Issues](https://github.com/SyntaxArc/ArchiNest/issues)

Part of [ArchiNest](https://github.com/SyntaxArc/ArchiNest), a NestJS port of [ArchiPy](https://github.com/SyntaxArc/ArchiPy). Needs Node 22 or later and NestJS 12. The package is an ES module.

## Installation

```bash
npm install @archinest/email @archinest/core @nestjs/common @nestjs/core @opentelemetry/api@~1.10.0 reflect-metadata rxjs
```

Add `nunjucks` if you send templates.

## Configuration

The `EMAIL` section reads `EMAIL__*` variables.

```bash
EMAIL__SMTP_SERVER=smtp.example.com
EMAIL__SMTP_PORT=587
EMAIL__USERNAME=mailer@example.com
EMAIL__PASSWORD=change-me
EMAIL__FROM_ADDRESS=no-reply@example.com
```

| Field | Default | Meaning |
| --- | --- | --- |
| `SMTP_SERVER`, `SMTP_PORT` | empty, `587` | Server |
| `USERNAME`, `PASSWORD` | empty | Set both or neither |
| `FROM_ADDRESS` | empty | Falls back to `USERNAME` |
| `SOURCE_ADDRESS`, `SOURCE_PORT` | empty, `0` | Local address and port to connect from; `0` lets the system choose |
| `TLS.MODE` | `starttls` | `starttls`, `implicit` or `none` |
| `TLS.CA_FILE` | empty | Private certificate authority |
| `MAX_RETRIES` | `3` | Attempts per message |
| `POOL.SIZE` | `5` | Connections |
| `POOL.CONNECTION_TIMEOUT` | `30` | Seconds to wait for a free connection |
| `POOL.CONNECTION_REFRESH_SECONDS` | `300` | Reconnect after this idle time |
| `ATTACHMENTS.MAX_SIZE` | 5 MiB | Limit of one attachment |
| `ATTACHMENTS.URL_TIMEOUT` | `30` | Seconds |
| `ATTACHMENTS.URL_ALLOWED_HOSTS` | unset | Hosts that may be downloaded from |

> **Note**
>
> `starttls` requires the server to offer STARTTLS. `TLS.MODE=none` cannot be combined with a user name.

## Module wiring

`EmailModule` reads the global configuration:

```ts
import { Module } from '@nestjs/common';
import { EmailModule } from '@archinest/email';

@Module({ imports: [EmailModule] })
export class MailModule {}
```

`EmailModule.forRoot({ config })` takes a section that replaces the global one, and `forRootAsync` takes a factory.

## Send messages

`src/logics/account/welcome.logic.ts`

```ts
import { Injectable } from '@nestjs/common';
import { EmailPort } from '@archinest/email';

@Injectable()
export class WelcomeLogic {
  constructor(private readonly email: EmailPort) {}

  async welcome(address: string, name: string): Promise<void> {
    await this.email.sendEmail(address, 'Welcome', `Hello ${name}`);
  }
}
```

The first argument is one address or a list. The fourth argument holds `cc`, `bcc`, `attachments`, `html`,
`template` and `templateVars`. Line breaks in an address, subject or file name are rejected.

### HTML and templates

With `html: true` the body is sent as HTML. A `template` is a Nunjucks string that replaces the body.

```ts
import { EmailPort } from '@archinest/email';

export async function sendInvoice(email: EmailPort, address: string, total: number): Promise<void> {
  await email.sendEmail(address, 'Your invoice', '', {
    html: true,
    template: '<p>Total: {{ total }}</p>',
    templateVars: { total },
  });
}
```

> **Warning**
>
> Templates are rendered without HTML escaping. Use the `escape` filter, `{{ name | e }}`, for user input.

### Attachments

A string in `attachments` is a file path. For other sources, build an `EmailAttachmentDto` with `AttachmentHandler`.

```ts
import { EmailAttachmentType } from '@archinest/core';
import { AttachmentHandler, EmailPort } from '@archinest/email';

export async function sendReport(email: EmailPort, address: string): Promise<void> {
  const report = await new AttachmentHandler().createAttachment(
    Buffer.from('id,total\n1,10\n'),
    'report.csv',
    EmailAttachmentType.Binary,
  );
  await email.sendEmail(address, 'Report', 'Attached.', { attachments: [report, '/var/data/terms.pdf'] });
}
```

The types are `File`, `Binary`, `Base64` and `Url`. A URL is downloaded over HTTP or HTTPS without following
redirects. `new AttachmentHandler()` uses the default limits, so pass `config.EMAIL.ATTACHMENTS` to apply yours.

The `content` of an `EmailAttachmentDto` may also be a stream or another async iterable. It is read when the message
is sent, up to `maxSize`, so such an attachment can be sent only once.

```ts
import { createReadStream } from 'node:fs';
import { EmailAttachmentDto, EmailAttachmentType } from '@archinest/core';

export const archive = EmailAttachmentDto.of({
  content: createReadStream('/var/data/archive.zip'),
  filename: 'archive.zip',
  attachmentType: EmailAttachmentType.Binary,
  maxSize: 10 * 1024 * 1024,
});
```

> **Warning**
>
> Never build a file path or a URL from user input without checking it. Set `URL_ALLOWED_HOSTS` if users can
> choose a URL.

## Delivery and errors

A send is retried up to `MAX_RETRIES` times, but not after a permanent SMTP reply (500 or higher). A retry after a
lost connection can deliver a message twice.

| Failure | Error class |
| --- | --- |
| Server unreachable, rejected message, or no free connection | `UnavailableError` |
| Bad address, header, template or attachment | `InvalidArgumentError` |
| Invalid settings, or `nunjucks` is missing | `ConfigurationError` |

The classes are in `@archinest/core`. Each send creates an `email.send` span, see
[Observability](https://syntaxarc.github.io/ArchiNest/tutorials/observability/).

## Testing

Provide a fake `EmailPort`, and assert on what it received.

`src/welcome-demo.ts`

```ts
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { EmailModule, EmailPort } from '@archinest/email';
import { WelcomeLogic } from './logics/account/welcome.logic.js';

class RecordingEmail extends EmailPort {
  async sendEmail(toEmail: string | readonly string[], subject: string): Promise<void> {
    console.log(toEmail, subject);
  }
}

const moduleRef = await Test.createTestingModule({
  imports: [EmailModule.forTesting({ port: new RecordingEmail() })],
  providers: [WelcomeLogic],
}).compile();

await moduleRef.get(WelcomeLogic).welcome('ada@example.com', 'Ada');
await moduleRef.close();
```

Output:

```text
ada@example.com Welcome
```

## See also

- [Testing strategy](https://syntaxarc.github.io/ArchiNest/tutorials/testing_strategy/)
- [Email API reference](https://syntaxarc.github.io/ArchiNest/api_reference/adapters/email/#email.EmailAdapter)

## License

[MIT](https://github.com/SyntaxArc/ArchiNest/blob/master/LICENSE)
