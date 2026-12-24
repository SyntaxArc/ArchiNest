import { BaseDto, InternalError, InvalidArgumentError, InvalidEntityTypeError } from '@archinest/core';
import type { ClassConstructor } from 'class-transformer';
import { fromWireValues, toWireValues } from './proto-values.js';

export interface ProtobufMessageType {
  readonly name: string;
  verify(value: Record<string, unknown>): string | null;
  fromObject(value: Record<string, unknown>): object;
  toObject(message: never, options: object): Record<string, unknown>;
}

const TO_OBJECT_OPTIONS = { defaults: true, arrays: true, objects: true, longs: String, enums: String, bytes: String };

function typeOf(message: object): { name: string } | undefined {
  return (message as { $type?: { name: string } }).$type;
}

function unmapped(className: string): InternalError {
  return new InternalError({ className }, { code: 'PROTO_CLASS_NOT_MAPPED' });
}

export abstract class BaseProtobufDto extends BaseDto {
  static readonly protoType: ProtobufMessageType | undefined = undefined;

  static fromProto<T extends BaseProtobufDto>(this: ClassConstructor<T>, message: object): T {
    const { protoType } = this as unknown as typeof BaseProtobufDto;
    if (protoType === undefined) throw unmapped(this.name);
    const actual = typeOf(message);
    if (actual !== undefined && actual !== (protoType as unknown)) {
      throw new InvalidEntityTypeError(
        { expectedType: protoType.name, actualType: actual.name },
        { message: `${this.name}.fromProto expected a different type of request.` },
      );
    }
    const plain = actual === undefined ? message : protoType.toObject(message as never, TO_OBJECT_OPTIONS);
    return BaseDto.validate.call(this, fromWireValues(protoType as object, plain as Record<string, unknown>)) as T;
  }

  toProto<M extends object = object>(): M {
    const { protoType } = this.constructor as typeof BaseProtobufDto;
    if (protoType === undefined) throw unmapped(this.constructor.name);
    const plain = toWireValues(protoType as object, JSON.parse(JSON.stringify(this.toPlain())) as Record<string, unknown>);
    const problem = protoType.verify(plain);
    if (problem !== null) throw new InvalidArgumentError({ detail: problem });
    return protoType.fromObject(plain) as M;
  }
}
