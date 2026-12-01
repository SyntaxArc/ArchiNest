## Summary

<!-- What changed and why. Use a plain imperative title, e.g. `Add a fallback sort option to searchPrisma`. -->

Closes #

## Type of change

- [ ] Bug fix
- [ ] New feature
- [ ] Refactor (no behavior change)
- [ ] Docs / tooling / chore
- [ ] Breaking change (list the migration in the package README and docs/architecture-review.md)

## How was it tested?

<!-- Feature files or specs added or run, and the commands. -->

## Checklist

- [ ] `npm run verify` passes at the root
- [ ] The affected feature files pass (`npm run test:features -- <files>`)
- [ ] The integration suites pass if touching `postgres-prisma`, `postgres-typeorm` or `redis`
- [ ] `npm run verify` passes in `examples/starter` if touching the starter or a public API it uses
- [ ] Layer rules respected (`ARCHITECTURE.md`): models, configs, helpers, adapters and ports keep their import direction
- [ ] Feature scenarios and specs added or updated for new behavior
- [ ] Docs and the package README updated if user-facing behavior changed
- [ ] No code comments (`scripts/check-no-comments.mjs`), no secrets, no unrelated lockfile changes
