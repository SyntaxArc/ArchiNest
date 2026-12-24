---
title: Protobuf DTOs
description: Convert a Protobuf message into a validated DTO with BaseProtobufDto and back again.
---

# Protobuf DTOs

[`BaseProtobufDto`](../../api_reference/grpc.md#grpc.BaseProtobufDto) is a `BaseDto` that is mapped to one Protobuf
message type. `fromProto()` validates a message with `class-validator`, and `toProto()` builds a message from the DTO.
No gRPC server is needed.

## Installation

```bash
npm install @archinest/core @archinest/grpc @nestjs/common @nestjs/core @nestjs/microservices protobufjs class-validator class-transformer reflect-metadata rxjs
```

## Define the message

The DTO needs a `protobufjs` type. Load it from your `.proto` file with `protobuf.load()`, or generate static code with
`protobufjs-cli`. The examples parse the schema in place so that they are self-contained.

```proto title="proto/user.proto"
syntax = "proto3";

package user;

message User {
  string id = 1;
  string first_name = 2;
  bool is_active = 3;
  int64 created_at = 4;
}

message UserList {
  repeated User users = 1;
}
```

```ts title="src/models/proto/user.proto.ts"
import protobuf from 'protobufjs';

const source = `
  syntax = "proto3";
  package user;
  message User { string id = 1; string first_name = 2; bool is_active = 3; int64 created_at = 4; }
  message UserList { repeated User users = 1; }
`;

export const protoRoot = protobuf.parse(source).root;
export const UserProto = protoRoot.lookupType('user.User');
export const UserListProto = protoRoot.lookupType('user.UserList');
```

`protobufjs` turns `first_name` into `firstName`. The gRPC transport of Nest does the same by default, so DTO fields
use camel case.

## Create the DTO

Set `protoType` and declare **every** field of the message with a validator. A field that the DTO does not declare is
rejected, because validation forbids unknown properties.

```ts title="src/models/dtos/user.dto.ts"
import { Type } from 'class-transformer';
import { IsArray, IsBoolean, IsInt, IsNotEmpty, IsString, ValidateNested } from 'class-validator';
import { BaseProtobufDto } from '@archinest/grpc';
import { UserListProto, UserProto } from '../proto/user.proto.js';

export class UserDto extends BaseProtobufDto {
  static override readonly protoType = UserProto;

  @IsString()
  @IsNotEmpty()
  id!: string;

  @IsString()
  firstName!: string;

  @IsBoolean()
  isActive!: boolean;

  @Type(() => Number)
  @IsInt()
  createdAt!: number;
}

export class UserListDto extends BaseProtobufDto {
  static override readonly protoType = UserListProto;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => UserDto)
  users!: UserDto[];
}
```

## Convert in both directions

Fields that the sender left out arrive with their proto3 default, here `isActive: false`.

```ts
import 'reflect-metadata';
import { InvalidArgumentError } from '@archinest/core';
import { UserProto } from './src/models/proto/user.proto.js';
import { UserDto, UserListDto } from './src/models/dtos/user.dto.js';

const message = UserProto.fromObject({ id: '42', firstName: 'Ada', createdAt: 1_700_000_000 });
const user = UserDto.fromProto(message);
console.log(user.firstName, user.isActive, user.createdAt);
console.log(UserDto.fromProto(user.toProto()).createdAt);

const page = UserListDto.from({ users: [user] });
console.log(UserListDto.fromProto(page.toProto()).users[0]?.id);

try {
  UserDto.fromProto(UserProto.fromObject({ firstName: 'Ada' }));
} catch (error) {
  if (error instanceof InvalidArgumentError) console.log(error.details);
}
```

```text title="Output"
Ada false 1700000000
1700000000
42
{ violations: [ 'id should not be empty' ] }
```

## 64-bit integers and enums

`fromProto()` reads 64-bit integers and enum values as strings, and `toProto()` accepts both back. A string keeps every
digit. Use `@Type(() => Number)` as above when a number is easier to work with; values beyond
`Number.MAX_SAFE_INTEGER` lose precision.

```ts
import { IsIn, IsNumberString } from 'class-validator';
import protobuf from 'protobufjs';
import { BaseProtobufDto } from '@archinest/grpc';

const InvoiceProto = protobuf
  .parse('syntax = "proto3"; enum Status { PENDING = 0; PAID = 1; } message Invoice { Status status = 1; int64 total = 2; }')
  .root.lookupType('Invoice');

class InvoiceDto extends BaseProtobufDto {
  static override readonly protoType = InvoiceProto;

  @IsIn(['PENDING', 'PAID'])
  status!: 'PENDING' | 'PAID';

  @IsNumberString()
  total!: string;
}

const invoice = InvoiceDto.fromProto(InvoiceDto.from({ status: 'PAID', total: '9007199254740993' }).toProto());
console.log(invoice.status, invoice.total);
```

```text title="Output"
PAID 9007199254740993
```

## Well-known types

The common Google types have a plain value in the DTO, the same one as in the JSON form of Protobuf:

| Protobuf | DTO field |
| --- | --- |
| `Timestamp` | ISO 8601 text, such as `2023-11-14T22:13:20Z` |
| `Duration` | Text in seconds, such as `90s` |
| `StringValue`, `Int32Value` and the other wrappers | The value, or `null` |
| `Struct`, `Value`, `ListValue` | An object, any JSON value, a list |
| `FieldMask` | Comma-separated paths |

```ts
import { IsISO8601, IsObject } from 'class-validator';
import protobuf from 'protobufjs';
import { BaseProtobufDto } from '@archinest/grpc';

const AuditProto = protobuf.Root.fromJSON(protobuf.common.get('google/protobuf/struct.proto')!)
  .addJSON(protobuf.common.get('google/protobuf/timestamp.proto')!.nested!)
  .addJSON({
    Audit: {
      fields: {
        at: { type: 'google.protobuf.Timestamp', id: 1 },
        changes: { type: 'google.protobuf.Struct', id: 2 },
      },
    },
  })
  .lookupType('Audit');

class AuditDto extends BaseProtobufDto {
  static override readonly protoType = AuditProto;

  @IsISO8601()
  at!: string;

  @IsObject()
  changes!: Record<string, unknown>;
}

const message = AuditDto.from({ at: '2023-11-14T22:13:20Z', changes: { active: true } }).toProto();
const audit = AuditDto.fromProto(message);
console.log(audit.at, audit.changes);
```

```text title="Output"
2023-11-14T22:13:20Z { active: true }
```

`google.protobuf.Any` is not converted.

## Error handling

| Failure | Error |
| --- | --- |
| The DTO has no `protoType` | `InternalError` with code `PROTO_CLASS_NOT_MAPPED` |
| `fromProto()` receives a message of another type | `InvalidEntityTypeError` |
| A field breaks a validator, or is not declared | `InvalidArgumentError` with `details.violations` |
| `toProto()` produces values that the message does not accept | `InvalidArgumentError` with `details.detail` |

## Use in a gRPC handler

The request of a Nest gRPC handler is a plain object, not a `protobufjs` message. `fromProto()` validates it the same
way. A DTO can be returned as it is.

```ts
import { Controller } from '@nestjs/common';
import { GrpcMethod } from '@nestjs/microservices';
import { UserDto } from './src/models/dtos/user.dto.js';

@Controller()
export class UserGrpcController {
  @GrpcMethod('UserService', 'CreateUser')
  createUser(request: object): UserDto {
    return UserDto.fromProto(request);
  }
}
```

For `int64` fields, pass `loader: { longs: String }` to the server, so that the transport delivers a string that
`@Type(() => Number)` can read.

## Testing

A round trip through `fromProto()` and `toProto()` is a good unit test after every schema change. A successful read
alone can miss a type that fails on the way out.

## See also

- [DTO reference](../../api_reference/grpc.md#grpc.BaseProtobufDto)
- [gRPC](../grpc.md)
- [Error handling](../error_handling.md)
