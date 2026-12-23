---
title: Singleton
description: Make a class create one instance per process with the Singleton decorator, and know when a Nest provider is the better choice.
---

# Singleton

[`@Singleton()`](../../api_reference/helpers/decorators.md#core.Singleton) makes every `new` of a class return the
same instance.

!!! note
    Inside a Nest application you rarely need it: a provider is already a singleton of its module container, and
    tests can replace it. Use the decorator for objects that are created outside dependency injection.

## Installation

```bash
npm install @archinest/core @nestjs/common reflect-metadata rxjs
```

## Basic usage

Only the first call runs the constructor. The arguments of later calls are ignored.

```ts
import { Singleton } from '@archinest/core';

@Singleton()
class Settings {
  constructor(readonly region: string = 'eu') {
    console.log('constructed for', region);
  }
}

const first = new Settings('eu');
const second = new Settings('us');
console.log(first === second, second.region);
```

```text title="Output"
constructed for eu
true eu
```

## One instance per key

A static `singletonKey` receives the constructor arguments. There is then one instance for each distinct key, which
suits clients of different hosts or tenants.

```ts
import { Singleton } from '@archinest/core';

@Singleton()
class PaymentClient {
  static singletonKey(...args: unknown[]): unknown {
    return args[0];
  }

  constructor(readonly tenant: string) {}
}

console.log(new PaymentClient('acme') === new PaymentClient('acme'));
console.log(new PaymentClient('acme') === new PaymentClient('globex'));
```

```text title="Output"
true
false
```

## Things to know

- A subclass gets its own instance, separate from the one of its parent.
- An instance is stored only after the constructor returns. A constructor that throws is run again by the next call.
- The instance lives as long as the process and cannot be reset. A test that needs a fresh object should not rely on a
  singleton class; inject the object instead.
- An `@Injectable()` class can also be a singleton. Every container of the process then shares the instance that the
  first one created, with the dependencies of that container.

## See also

- [Decorators](decorators.md)
- [Dependency injection](../dependency_injection.md)
