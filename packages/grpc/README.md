# @archinest/grpc

gRPC for [ArchiNest](https://github.com/SyntaxArc/ArchiNest) microservices: error mapping, metrics, rate limiting, TLS, client interceptors and Keycloak guards.

## Install

```
npm install @archinest/core @archinest/grpc @nestjs/common @nestjs/core reflect-metadata rxjs @nestjs/microservices
```

Node 22 or later. The packages are ES modules.

## Usage

```ts
import { BaseConfig } from '@archinest/core';
import { createGrpcApp } from '@archinest/grpc';
import { Module } from '@nestjs/common';

@Module({})
class AppModule {}

class AppConfig extends BaseConfig {}

export async function main(): Promise<void> {
  const app = await createGrpcApp(AppModule, new AppConfig(), { package: 'orders.v1', protoPath: 'orders.proto' });
  await app.listen();
}
```

The Keycloak guards are in `@archinest/grpc/keycloak` and need `@archinest/keycloak`. Settings are in `GrpcConfigSection` of `@archinest/core`, with environment names `GRPC__FIELD`.

Documentation: https://github.com/SyntaxArc/ArchiNest
