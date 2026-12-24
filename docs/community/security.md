---
title: Security Policy
description: How to report a vulnerability in ArchiNest, which versions get fixes, and a checklist for services built on it.
---

# Security Policy

## Report a vulnerability

Do not open a public issue with the details of a vulnerability.

1. Open the [Security tab](https://github.com/SyntaxArc/ArchiNest/security) of the repository and choose
   **Report a vulnerability**.
2. If the button is not there, open an issue that asks the maintainers for a private contact. Leave out every detail.

A useful report contains the affected package and version, the steps to reproduce the problem, and its effect. Please
give the maintainers reasonable time to release a fix before you publish the details.

## Supported versions

Only the latest release gets security fixes.

## Checklist for your service

### Configuration and secrets

- [ ] Keep secrets in the environment or in [Vault](../tutorials/adapters/vault.md), never in the code.
- [ ] Add `.env` to `.gitignore`. Commit a template without values.
- [ ] Import `ConfigModule.forRoot(AppConfig)` in the root module, so a wrong value stops the service before it takes traffic.

### HTTP

- [ ] Set `HTTP__TRUSTED_HOST__IS_ENABLED=true` with `HTTP__TRUSTED_HOST__ALLOWED_HOSTS`, and list your sites in
  `HTTP__CORS__ALLOW_ORIGINS`.
- [ ] Keep CORS credentials off unless a browser client needs cookies.
- [ ] Set a body limit with `HTTP__MAX_BODY_SIZE`.
- [ ] Trust proxy headers only from your own proxy.

### Tokens and passwords

- [ ] Use short lifetimes for access tokens.
- [ ] Hash passwords with `PasswordUtils`. Never store or log them.
- [ ] Verify tokens with the [Keycloak guards](../tutorials/adapters/keycloak.md) and read the identity from the
  request context, never from the body.

### Data stores

- [ ] Give the application user the rights it needs and no more.
- [ ] Turn on TLS for databases, Redis, Kafka and SMTP outside your own machine.
- [ ] Pass values as parameters. Never build SQL from user input.
- [ ] Use presigned URLs with a short expiry.

### Logs and telemetry

- [ ] Log through `StructuredLogger`, which removes sensitive keys. Add your own keys to its options.
- [ ] Do not put personal data into span attributes or metric labels.

### Dependencies

- [ ] Commit `package-lock.json` and install with `npm ci`.
- [ ] Run `npm audit` in your pipeline.

## See also

- [Configuration](../tutorials/config_management.md)
- [Error Handling](../tutorials/error_handling.md)
- [Observability](../tutorials/observability.md)
