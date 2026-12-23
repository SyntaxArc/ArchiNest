# @archinest/core

The base of ArchiNest, a NestJS port of [ArchiPy](https://github.com/SyntaxArc/ArchiPy): configuration, base entities and DTOs, typed errors with an HTTP filter, the unit of work contract and utilities. It needs no ORM; database packages build on it.

## Install

```
npm install @archinest/core @nestjs/common @nestjs/core reflect-metadata rxjs class-validator class-transformer
```

Node 22 or later. The packages are ES modules.

## What is in it

- `BaseConfig` and one typed section per service, loaded from the environment
- Errors with codes, HTTP and gRPC statuses, and messages in English and Persian
- Base DTOs, entities, pagination and sorting types
- The `@Atomic` unit of work contract that the database packages implement
- Password, TOTP, JWT, date, string and file utilities

Documentation: https://github.com/SyntaxArc/ArchiNest
