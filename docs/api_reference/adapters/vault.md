---
title: Vault
description: API reference for VaultModule, VaultPort and VaultAdapter.
---

# Vault

Import from `@archinest/vault`. KV v2 secrets, dynamic leases and the transit engine. Loading secrets into the configuration is part of [Configs](../configs.md#vault-settings-source).

[Tutorial](../../tutorials/adapters/vault.md) · [`VaultConfigSection`](../configs.md#core.VaultConfigSection)

## Module

--8<-- "vault/vault.module.md"

## Ports

The contract application code depends on, and its types.

--8<-- "vault/ports.md"

## Adapters

--8<-- "vault/adapters.md"
