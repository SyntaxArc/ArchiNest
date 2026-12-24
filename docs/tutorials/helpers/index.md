---
title: Helper Tutorials
description: Choose a helper by task and find its examples and API reference.
---

# Helper Tutorials

Start with the behaviour you want to add. Each row links to an example and to the reference of its arguments.

## Available helpers

| Task | Example | API |
| --- | --- | --- |
| Retry a transient failure | [Retry](decorators.md) | [Decorators](../../api_reference/helpers/decorators.md) |
| Cache a result in one process | [TTL cache](decorators.md) | [`TtlCache`](../../api_reference/helpers/decorators.md#core.TtlCache) |
| Commit or roll back a transaction | [Transactions](decorators.md#transactions) | [Base SQL](../../api_reference/adapters/base.md) |
| Map errors to responses | [Error handling](../error_handling.md) | [Error helpers](../../api_reference/helpers/errors.md) |
| Limit HTTP or gRPC calls | [Interceptors](interceptors.md) | [Interceptors](../../api_reference/helpers/interceptors.md) |
| Reuse one instance | [Singleton](singleton.md) | [`Singleton`](../../api_reference/helpers/decorators.md#core.Singleton) |
| Text, dates, passwords, tokens and files | [Utilities](utils.md) | [Utility classes](../../api_reference/helpers/utils.md) |
| Trace requests and jobs | [Observability](../observability.md) | [Observability](../../api_reference/observability.md) |

All decorators and utilities on these pages come from `@archinest/core`, except where a page says otherwise.

## See also

- [Installation](../../getting-started/installation.md)
- [Tutorials](../index.md)
