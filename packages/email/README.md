# @archinest/email

SMTP email for [ArchiNest](https://github.com/SyntaxArc/ArchiNest) with connection pooling, attachments and optional nunjucks templates.

## Install

```
npm install @archinest/core @archinest/email @nestjs/common @nestjs/core reflect-metadata rxjs
```

Node 22 or later. The packages are ES modules.

## Usage

```ts
import { EmailConfigSection } from '@archinest/core';
import { EmailModule, EmailPort } from '@archinest/email';
import { Injectable, Module } from '@nestjs/common';

@Injectable()
export class Welcome {
  constructor(private readonly email: EmailPort) {}

  send(to: string): Promise<void> {
    return this.email.sendEmail(to, 'Welcome', 'Your account is ready.');
  }
}

@Module({ imports: [EmailModule.forRoot({ config: new EmailConfigSection() })], providers: [Welcome] })
export class AppModule {}
```

Settings are in `EmailConfigSection` of `@archinest/core`, with environment names `EMAIL__FIELD`. When attachments are downloaded from URLs you do not control, set `ATTACHMENTS.URL_ALLOWED_HOSTS`: unset allows every host, an empty list allows none. Install `nunjucks` to use templates.

Documentation: https://github.com/SyntaxArc/ArchiNest
