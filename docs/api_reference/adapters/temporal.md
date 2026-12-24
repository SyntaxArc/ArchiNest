---
title: Temporal
description: API reference for the Temporal client, worker manager, activity bases and workflow helpers.
---

# Temporal

Import from `@archinest/temporal`. Workflow code runs in a sandbox and imports from `@archinest/temporal/workflow` only.

[Tutorial](../../tutorials/adapters/temporal.md) · [`TemporalConfigSection`](../configs.md#core.TemporalConfigSection)

## Module

--8<-- "temporal/temporal.module.md"

## Ports

--8<-- "temporal/ports.md"

## Adapters

--8<-- "temporal/adapters.md"

## Activities

`@Activity()` marks provider methods and activity classes. The base classes add hooks, caching and transactions.

--8<-- "temporal/activities.md"

## Workflows

The `@Workflow` decorators and the helpers of `BaseWorkflow`, from `@archinest/temporal/workflow`.

--8<-- "temporal/workflow.md"

## Prebuilt bundles

--8<-- "temporal/internal/worker-options.md"

## Runtime and tracing

--8<-- "temporal/runtime.md"

--8<-- "temporal/tracing.md"
