# @archinest/lint-config

The [oxlint](https://oxc.rs) preset that enforces the [ArchiNest](https://github.com/SyntaxArc/ArchiNest) architecture: which layer may import which, and no string injection tokens.

## Install

```
npm install -D @archinest/lint-config oxlint@1.98.0 eslint-plugin-boundaries@7.4.5 eslint-plugin-import-x@4.20.4 eslint-import-resolver-typescript@4.4.6
```

Write a config that extends the preset:

```
npx archinest-lint-config
```

The peer versions are exact, because the preset relies on their plugin interfaces.

Documentation: https://github.com/SyntaxArc/ArchiNest
