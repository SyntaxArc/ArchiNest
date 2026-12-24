---
title: gRPC
description: API reference for the gRPC server and client setup, interceptors, rate limiting and Keycloak guards.
---

# gRPC

Import from `@archinest/grpc`. Exports marked with another path need that path, so an application without Keycloak does not load it.

[gRPC tutorial](../tutorials/grpc.md) · [`GrpcConfigSection`](configs.md#core.GrpcConfigSection)

## Application

--8<-- "grpc/app.md"

## Interceptors

--8<-- "grpc/interceptors.md"

## Errors

--8<-- "grpc/errors.md"

## Rate limiting

--8<-- "grpc/rate-limit.md"

## Keycloak

--8<-- "grpc/keycloak.md"

`@archinest/grpc/keycloak` also exports this name of `@archinest/keycloak`:

--8<-- "grpc/re-exports.md"

## Protobuf DTOs

See [Protobuf DTOs](../tutorials/models/protobuf_dtos.md).

--8<-- "grpc/dto.md"

## Streaming

--8<-- "grpc/streaming.md"

## Common

--8<-- "grpc/common.md"
