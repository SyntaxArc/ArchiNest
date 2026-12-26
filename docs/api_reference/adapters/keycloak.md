---
title: Keycloak
description: API reference for the Keycloak adapter, admin resources, auth guards and mock.
---

# Keycloak

Import from `@archinest/keycloak`. `KeycloakPort` has one property for each admin resource and protocol. The request and response types of the admin API are in [Keycloak DTOs](../models/dtos.md#keycloak-dtos).

[Tutorial](../../tutorials/adapters/keycloak.md) · [`KeycloakConfigSection`](../configs.md#core.KeycloakConfigSection)

## Module

--8<-- "keycloak/keycloak.module.md"

## Ports

--8<-- "keycloak/ports.md"

## Adapters

--8<-- "keycloak/adapters.md"

## Auth guards

Guards, decorators and helpers for NestJS controllers. For gRPC see [gRPC](../grpc.md#keycloak).

--8<-- "keycloak/nest.md"

`@Public()` is the decorator of `@archinest/core`:

--8<-- "keycloak/re-exports.md"

## Protocols

OpenID Connect, UMA and AuthZEN.

--8<-- "keycloak/protocols.md"

## Admin resources

--8<-- "keycloak/resources.md"

## Mocks

In-memory Keycloak for unit tests.

--8<-- "keycloak/mocks.md"
