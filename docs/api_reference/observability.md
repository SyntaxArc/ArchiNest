---
title: Observability
description: API reference for the OpenTelemetry bootstrap, structured logger, tracing decorators, metrics and health checks.
---

# Observability

Import from `@archinest/observability`. `@archinest/observability/register` has no exports: importing it first in the entry point starts the SDK before any instrumented library is loaded.

[Observability tutorial](../tutorials/observability.md) · [`OtelConfigSection`](configs.md#core.OtelConfigSection)

## Module

--8<-- "observability/observability.module.md"

--8<-- "observability/nest.md"

## Tracing

--8<-- "observability/tracing.md"

## Metrics

--8<-- "observability/metrics.md"

## Logging

--8<-- "observability/logging.md"

## Request context

--8<-- "observability/context.md"

## Health

See [Health checks and shutdown](../tutorials/health_checks.md).

--8<-- "observability/health.md"

## Redaction

--8<-- "observability/redaction.md"

## SDK

--8<-- "observability/sdk.md"

## Re-exports

`applyStandardEnv` is defined in `@archinest/core` and exported here too, for code that builds an `OtelConfigSection` by hand.

--8<-- "observability/re-exports.md"

## Testing

Collect telemetry in memory and assert on it.

--8<-- "observability/testing.md"
