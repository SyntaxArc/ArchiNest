import 'reflect-metadata';
import { Type } from 'class-transformer';
import { IsArray, IsObject, IsString, ValidateNested } from 'class-validator';
import protobuf from 'protobufjs';
import { describe, expect, it } from 'vitest';
import { InvalidArgumentError } from '@archinest/core';
import { BaseProtobufDto } from './protobuf.dto.js';

const { root } = protobuf.parse(`
  syntax = "proto3";
  enum Status { PENDING = 0; PAID = 1; }
  message Line { int64 amount = 1; Status status = 2; }
  message Invoice {
    int64 total = 1;
    uint64 serial = 2;
    Status status = 3;
    repeated Status history = 4;
    repeated Line lines = 5;
    map<string, int64> taxes = 6;
  }
`);

class LineDto extends BaseProtobufDto {
  static override readonly protoType = root.lookupType('Line');

  @IsString()
  amount!: string;

  @IsString()
  status!: string;
}

class InvoiceDto extends BaseProtobufDto {
  static override readonly protoType = root.lookupType('Invoice');

  @IsString()
  total!: string;

  @IsString()
  serial!: string;

  @IsString()
  status!: string;

  @IsArray()
  history!: string[];

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => LineDto)
  lines!: LineDto[];

  @IsObject()
  taxes!: Record<string, string>;
}

const values = {
  total: '-9223372036854775808',
  serial: '18446744073709551615',
  status: 'PAID',
  history: ['PENDING', 'PAID'],
  lines: [{ amount: '9007199254740993', status: 'PAID' }],
  taxes: { vat: '-1' },
};

describe('BaseProtobufDto', () => {
  it('writes the enum names and 64-bit strings that fromProto reads', () => {
    const encoded = InvoiceDto.protoType.encode(InvoiceDto.from(values).toProto<protobuf.Message>()).finish();
    const read = InvoiceDto.fromProto(InvoiceDto.protoType.decode(encoded));

    expect(JSON.parse(JSON.stringify(read))).toEqual(values);
    expect(JSON.parse(JSON.stringify(InvoiceDto.fromProto(read.toProto())))).toEqual(values);
  });

  it.each([
    ['status', 'UNKNOWN'],
    ['status', 'toString'],
    ['total', '12.5'],
    ['total', '9223372036854775808'],
    ['serial', '-1'],
  ])('still rejects %s = %s', (field, value) => {
    expect(() => InvoiceDto.from({ ...values, [field]: value }).toProto()).toThrow(InvalidArgumentError);
  });
});
