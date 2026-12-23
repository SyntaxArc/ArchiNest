---
title: Utilities
description: Work with dates and the Jalali calendar, tokens, passwords, one-time codes, signed file links, Persian text and Iranian identifiers.
---

# Utilities

The utility classes of `@archinest/core` need no server. Classes that depend on settings take their configuration
section in the constructor or as an argument, so there is no global state.

## Installation

```bash
npm install @archinest/core @nestjs/common @nestjs/core reflect-metadata rxjs
```

## Datetime utils

[`DatetimeUtils`](../../api_reference/helpers/utils.md#core.DatetimeUtils) works with JavaScript `Date` values, which
are instants in UTC. A string without an offset is read as UTC.

```ts
import { DatetimeUtils } from '@archinest/core';

const paid = DatetimeUtils.ensureTimezoneAware('2026-03-20T09:30:00+03:30');
const due = DatetimeUtils.getDatetimeAfterGivenDatetimeOrNow({ days: 2, datetimeGiven: paid });

console.log(DatetimeUtils.getStringDatetimeFromDatetime(paid));
console.log(DatetimeUtils.convertToJalali(paid));
console.log([...DatetimeUtils.daterange(paid, due)].map((day) => day.toISOString().slice(0, 10)));
```

```text title="Output"
2026-03-20T06:00:00.000000
{ year: 1404, month: 12, day: 29 }
[ '2026-03-20', '2026-03-21' ]
```

`daterange` excludes the end date. `isHolidayInIran` asks the time.ir API, so it needs `DATETIME__TIME_IR_API_KEY`
and network access. It caches the answers in memory.

```ts
import { DatetimeConfigSection, DatetimeUtils } from '@archinest/core';

export function isClosed(day: string, settings: DatetimeConfigSection): Promise<boolean> {
  return DatetimeUtils.isHolidayInIran(day, settings);
}
```

## JWT utils

[`JwtUtils`](../../api_reference/helpers/utils.md#core.JwtUtils) issues and checks your own access and refresh
tokens. It needs `AUTH__JWT_SECRET_KEY` of at least 32 bytes (48 for `HS384`, 64 for `HS512`). For tokens of
Keycloak use the [Keycloak adapter](../adapters/keycloak.md).

```ts
import { AuthConfigSection, InvalidTokenError, JwtUtils } from '@archinest/core';

const auth = Object.assign(new AuthConfigSection(), { JWT_SECRET_KEY: 'example-secret-that-is-32-bytes!' });
const jwt = new JwtUtils(auth);

const access = await jwt.createAccessToken('7b0b2f5e-0d8f-4c1a-9a57-0a3f6f0f9a11', { plan: 'pro' });
const payload = await jwt.verifyAccessToken(access);
console.log(jwt.extractUserUuid(payload), payload['type'], payload['plan']);

try {
  await jwt.verifyRefreshToken(access);
} catch (error) {
  if (error instanceof InvalidTokenError) console.log(error.code);
}
```

```text title="Output"
7b0b2f5e-0d8f-4c1a-9a57-0a3f6f0f9a11 access pro
INVALID_TOKEN
```

An expired token raises `TokenExpiredError`. Raising `AUTH.JWT_TOKEN_VERSION` rejects every token issued before.

## Password utils

[`PasswordUtils`](../../api_reference/helpers/utils.md#core.PasswordUtils) hashes with scrypt and applies the password
policy of the `AUTH` section.

```ts
import { AuthConfigSection, InvalidPasswordError, PasswordUtils } from '@archinest/core';

const passwords = new PasswordUtils(new AuthConfigSection());

const hash = await passwords.hashPassword('Correct-Horse-9');
console.log(await passwords.verifyPassword('Correct-Horse-9', hash), await passwords.verifyPassword('wrong', hash));
console.log(passwords.unmetRequirements('short'));

try {
  await passwords.validatePasswordHistory('Correct-Horse-9', [hash]);
} catch (error) {
  if (error instanceof InvalidPasswordError) console.log(error.code);
}
```

```text title="Output"
true false
[
  'at least 12 characters',
  'an uppercase letter',
  'a digit',
  'a special character'
]
INVALID_PASSWORD
```

`validatePassword` throws with the unmet rules, and `generatePassword` returns a password that satisfies them.

## One-time codes

[`TotpUtils`](../../api_reference/helpers/utils.md#core.TotpUtils) implements time-based codes for authenticator
apps. `generateSecretKey` needs `AUTH__TOTP_SECRET_KEY`. A code stays valid for the whole window, so pass a replay
guard to accept each time step once.

```ts
import { AuthConfigSection, TotpUtils } from '@archinest/core';

const otp = new TotpUtils(
  Object.assign(new AuthConfigSection(), { TOTP_SECRET_KEY: 'example-master-key', TOTP_ISSUER: 'Shop' }),
);
const secret = otp.generateSecretKey();
const oneTimeCode = otp.generateTotp(secret);

const used = new Set<number>();
const once = (step: number): boolean => !used.has(step) && used.add(step).size > 0;

console.log(await otp.verifyTotpOnce(secret, oneTimeCode, once), await otp.verifyTotpOnce(secret, oneTimeCode, once));
console.log(otp.provisioningUri(secret, 'ada@example.com').startsWith('otpauth://totp/Shop:'));
```

```text title="Output"
true false
true
```

With several instances of a service, keep the used steps per user in Redis.

## File utils

[`FileUtils`](../../api_reference/helpers/utils.md#core.FileUtils) signs a path with an expiry time and checks file
extensions. Both use the `FILE` section.

```ts
import { FileConfigSection, FileUtils } from '@archinest/core';

const files = Object.assign(new FileConfigSection(), { SECRET_KEY: 'example-link-secret' });

console.log(FileUtils.createSecureLink('/invoices/7.pdf', 15, files));
console.log(FileUtils.validateFileName('photo.PNG', files), FileUtils.validateFileName('run.exe', files));
```

```text title="Output"
/invoices/7.pdf?md5=…&expires_at=…
true false
```

The link holds an MD5 signature in the form that nginx `secure_link` checks. Your server has to verify it.

## Base utils

[`BaseUtils`](../../api_reference/helpers/utils.md#core.BaseUtils) normalises and validates Iranian phone numbers and
national codes.

```ts
import { BaseUtils, InvalidNationalCodeError } from '@archinest/core';

console.log(BaseUtils.sanitizeIranianLandlineOrPhoneNumber('+98 912 345 6789'));
BaseUtils.validateIranianPhoneNumber('09123456789');

try {
  BaseUtils.validateIranianNationalCodePattern('1111111111');
} catch (error) {
  if (error instanceof InvalidNationalCodeError) console.log(error.code);
}
```

```text title="Output"
09123456789
INVALID_NATIONAL_CODE
```

## String utils

[`StringUtils`](../../api_reference/helpers/utils.md#core.StringUtils) normalises Persian text, converts digits, masks
sensitive parts and converts between naming styles.

```ts
import { StringUtils, toPersianDigits } from '@archinest/core';

console.log(StringUtils.normalizePersianText('قيمت كتاب ۱۲۰۰۰'));
console.log(StringUtils.maskEmails('write to ada@example.com').trim());
console.log(StringUtils.snakeToCamelCase('created_at'), StringUtils.camelToSnakeCase('createdAt'));
console.log(toPersianDigits(StringUtils.convertAdd3digitDelimiter(1_250_000)));
```

```text title="Output"
قیمت کتاب 12000
write to  MASK_EMAIL
createdAt created_at
۱،۲۵۰،۰۰۰
```

`normalizePersianText` takes [options](../../api_reference/helpers/utils.md#core.NormalizePersianTextOptions) to mask
URLs, phone numbers and currencies, remove punctuation or emoji and keep the zero-width non-joiner.

## Other utils

| Helper | Purpose |
| --- | --- |
| `AppUtils.createHttpApp` | Creates a Nest HTTP application from the `HTTP` section; see the [Quickstart](../../getting-started/quickstart.md) |
| `RateLimitUtils.computeRateLimitWindow` | Turns a count and a duration into a window |
| Keycloak | Guards and ownership are in the [Keycloak tutorial](../adapters/keycloak.md) |

Errors have their own helpers, described in [Error handling](../error_handling.md).

## See also

- [Utility reference](../../api_reference/helpers/utils.md)
- [Configuration](../config_management.md)
