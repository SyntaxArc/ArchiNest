---
title: DTOs
description: API reference for the data transfer objects of ArchiNest.
---

# DTOs

Import from `@archinest/core`. DTOs are classes validated with `class-validator`. A DTO that cannot be built raises `InvalidArgumentError`.

## Base DTO

--8<-- "core/models/dtos/base.dto.md"

## Pagination DTO

--8<-- "core/models/dtos/pagination.dto.md"

## Sort DTO

--8<-- "core/models/dtos/sort.dto.md"

## Filter DTO

--8<-- "core/models/dtos/filter.dto.md"

## Search input DTO

--8<-- "core/models/dtos/search-input.dto.md"

## Search output DTO

See [Search totals](../../tutorials/adapters/search_totals.md).

--8<-- "core/models/dtos/search-output.dto.md"

## Range DTOs

--8<-- "core/models/dtos/range.dto.md"

## Email DTOs

--8<-- "core/models/dtos/email.dto.md"

## RediSearch DTOs

--8<-- "core/models/dtos/redis-search.md"

## Keycloak DTOs

--8<-- "core/models/dtos/keycloak.md"

## Payment DTOs

--8<-- "core/models/dtos/parsian-ipg.dto.md"

--8<-- "core/models/dtos/saman-ipg.dto.md"

## Vault leases

--8<-- "core/models/dtos/vault-lease.dto.md"
