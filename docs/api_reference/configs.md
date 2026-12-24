---
title: Configs
description: API reference for BaseConfig, the environment loader and every configuration section.
---

# Configs

Import from `@archinest/core`. A section is a class with default values. `ConfigModule.forRoot(AppConfig)` or `AppConfig.load()` fills it from environment variables named `SECTION__FIELD` and validates it. The defaults are shown with each field.

[Configuration tutorial](../tutorials/config_management.md)

## Base config

--8<-- "core/configs/base.config.md"

--8<-- "core/configs/config.module.md"

--8<-- "core/configs/config-sources.md"

--8<-- "core/configs/env-loader.md"

--8<-- "core/configs/config-tree.md"

--8<-- "core/configs/config-error.md"

--8<-- "core/configs/environment-type.md"

--8<-- "core/configs/environment-proxy.md"

--8<-- "core/configs/config-template.md"

## Sections

--8<-- "core/configs/sections.md"

## Runtime settings

The two settings that models and errors read without knowing the configuration. The global configuration registers them.

--8<-- "core/models/runtime-settings.md"

## Vault settings source

Reads secrets from [Vault](../tutorials/adapters/vault.md) while the configuration is loaded.

--8<-- "core/configs/vault.md"
