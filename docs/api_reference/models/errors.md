---
title: Errors
description: API reference for the error classes, their codes and HTTP and gRPC statuses.
---

# Errors

Import from `@archinest/core`. Every error extends `BaseError`, which carries a stable code, an HTTP status and a gRPC status. The [exception filters](../helpers/errors.md#exception-filters) turn them into responses.

[Error handling tutorial](../../tutorials/error_handling.md)

## Base error

--8<-- "core/models/errors/base.error.md"

## Validation errors

--8<-- "core/models/errors/validation.errors.md"

## Auth errors

--8<-- "core/models/errors/auth.errors.md"

## Business errors

--8<-- "core/models/errors/business.errors.md"

## Resource errors

--8<-- "core/models/errors/resource.errors.md"

## Database errors

--8<-- "core/models/errors/database.errors.md"

## Network errors

--8<-- "core/models/errors/network.errors.md"

## System errors

--8<-- "core/models/errors/system.errors.md"

## Keycloak errors

--8<-- "core/models/errors/keycloak.errors.md"

## Temporal errors

--8<-- "core/models/errors/temporal.errors.md"
