import 'reflect-metadata';
import { Type } from 'class-transformer';
import { Allow, IsArray, IsDate, IsObject, IsString, ValidateNested } from 'class-validator';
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

const known = new protobuf.Root();
for (const name of ['timestamp', 'duration', 'wrappers', 'struct', 'field_mask']) {
  known.addJSON(protobuf.common.get(`google/protobuf/${name}.proto`)?.nested ?? {});
}
protobuf.parse(
  `
  syntax = "proto3";
  package shop;
  message Note { google.protobuf.Timestamp at = 1; }
  message Order {
    google.protobuf.Timestamp created_at = 1;
    google.protobuf.Duration lasts = 2;
    google.protobuf.StringValue label = 3;
    google.protobuf.Int64Value total = 4;
    google.protobuf.BoolValue paid = 5;
    google.protobuf.Struct extra = 6;
    google.protobuf.Value anything = 7;
    google.protobuf.ListValue items = 8;
    google.protobuf.FieldMask mask = 9;
    repeated google.protobuf.Timestamp history = 10;
    map<string, google.protobuf.Duration> limits = 11;
    Note note = 12;
  }
`,
  known,
);

class OrderDto extends BaseProtobufDto {
  static override readonly protoType = known.lookupType('shop.Order');

  @Allow() createdAt?: string;
  @Allow() lasts?: string;
  @Allow() label?: string;
  @Allow() total?: string;
  @Allow() paid?: boolean;
  @Allow() extra?: Record<string, unknown>;
  @Allow() anything?: unknown;
  @Allow() items?: unknown[];
  @Allow() mask?: string;
  @Allow() history?: string[];
  @Allow() limits?: Record<string, string>;
  @Allow() note?: Record<string, unknown>;
}

class DatedDto extends BaseProtobufDto {
  static override readonly protoType = known.lookupType('shop.Note');

  @IsDate()
  @Type(() => Date)
  at!: Date;
}

const order = {
  createdAt: '2026-03-01T10:20:30.500Z',
  lasts: '-1.000001s',
  label: '',
  total: '9223372036854775807',
  paid: false,
  extra: { a: null, b: 0, c: '', d: false, e: [1, { f: 'g' }], h: {} },
  anything: 0,
  items: [null, 'x', 2],
  mask: 'userName,address.zipCode',
  history: ['1969-12-31T23:59:59.999999999Z'],
  limits: { day: '86400s' },
  note: { at: '2026-01-01T00:00:00Z' },
};

const roundTrip = (values: Record<string, unknown>): Record<string, unknown> => {
  const type = OrderDto.protoType;
  const encoded = type.encode(OrderDto.from(values).toProto<protobuf.Message>()).finish();
  return JSON.parse(JSON.stringify(OrderDto.fromProto(type.decode(encoded)))) as Record<string, unknown>;
};

describe('BaseProtobufDto with well-known types', () => {
  it('follows the protobuf JSON mapping in both directions', () => {
    expect(roundTrip(order)).toMatchObject(order);
  });

  it.each([null, true, 1.5, 'text', [], {}])('keeps the Value %j', (anything) => {
    expect(roundTrip({ anything })['anything']).toEqual(anything);
  });

  it('writes the message shape that protobuf defines', () => {
    const message = OrderDto.from({ createdAt: '1970-01-01T03:30:05.25+03:30', mask: 'userName' }).toProto<{
      createdAt: { seconds: unknown; nanos: number };
      mask: { paths: string[] };
    }>();

    expect(Number(String(message.createdAt.seconds))).toBe(5);
    expect(message.createdAt.nanos).toBe(250_000_000);
    expect(message.mask.paths).toEqual(['user_name']);
  });

  it('writes a Date field as a Timestamp', () => {
    const dto = DatedDto.from({ at: '2026-03-01T10:20:30Z' });

    expect(DatedDto.fromProto(dto.toProto()).at).toEqual(new Date('2026-03-01T10:20:30Z'));
  });

  it('reads the plain objects that the gRPC loader delivers', () => {
    const read = OrderDto.fromProto({
      createdAt: { seconds: { low: 5, high: 0, unsigned: false }, nanos: 0 },
      lasts: { seconds: '2' },
      label: {},
      extra: { fields: { a: { numberValue: 1 } } },
    });

    expect(read).toMatchObject({ createdAt: '1970-01-01T00:00:05Z', lasts: '2s', label: '', extra: { a: 1 } });
  });

  it.each([
    { createdAt: '2026-02-30T00:00:00Z' },
    { createdAt: '2026-01-01' },
    { lasts: '5m' },
    { total: '1.5' },
    { mask: 'user_name' },
    { extra: [1] },
    { note: { at: '2026-01-01T00:00:00Z', unknown: 1 } },
  ])('rejects %j', (values) => {
    expect(() => OrderDto.from(values).toProto()).toThrow(InvalidArgumentError);
  });

  it('refuses a DTO field that the message does not have', () => {
    class ExtraDto extends BaseProtobufDto {
      static override readonly protoType = known.lookupType('shop.Note');

      @Allow() at?: string;
      @Allow() comment?: string;
    }

    expect(() => ExtraDto.from({ comment: 'hi' }).toProto()).toThrow(InvalidArgumentError);
  });
});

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
