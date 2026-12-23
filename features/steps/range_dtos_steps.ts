import 'reflect-metadata';
import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import { Type } from 'class-transformer';
import { IsEmail, IsInt, IsString, ValidateNested } from 'class-validator';
import {
  BaseDto,
  BaseEntity,
  BaseError,
  DTO_VALIDATION_DEFAULTS,
  DateRangeDto,
  DatetimeIntervalRangeDto,
  DatetimeRangeDto,
  DecimalRangeDto,
  ExactSearchOutputDto,
  IntegerRangeDto,
  InvalidArgumentError,
  SearchOutputDto,
  DeletableEntity,
  FilterDto,
  FilterOperationType,
  PaginationDto,
  SearchInputDto,
  SortDto,
  SortOrderType,
  UpdatableEntity,
  escapeLike,
  validateFilter,
  validatePagination,
} from '@archinest/core';
import type { Filter } from '@archinest/core';
import { captureError } from '../test_helpers.js';
import type { ScenarioContext } from '../scenario_context.js';

type DtoClass = { validate(plain: object): BaseDto };

const DTO_CLASSES: Readonly<Record<string, DtoClass>> = {
  PaginationDto,
  SortDto,
  FilterDto,
  SearchInputDto,
};

function walk(value: unknown, path: string): unknown {
  let cursor = value;
  for (const segment of path.split('.')) {
    if (cursor === null || cursor === undefined) return undefined;
    cursor = (cursor as Record<string, unknown>)[segment];
  }
  return cursor;
}

function literal(text: string): unknown {
  return text === 'undefined' ? undefined : (JSON.parse(text) as unknown);
}

async function validateWith(world: ScenarioContext, dto: DtoClass, payload: string): Promise<void> {
  world.store('dto', undefined);
  world.store(
    'error',
    await captureError(() => {
      world.store('dto', dto.validate(JSON.parse(payload) as object));
    }),
  );
}

function outcomeOf(world: ScenarioContext): string {
  const error = world.get('error');
  if (error === undefined) return 'accepted';
  return error instanceof BaseError && error.code === 'OUT_OF_RANGE' ? 'out of range' : 'rejected';
}

Given('a pagination DTO class limited to {int} items', function (this: ScenarioContext, limit: number) {
  class LimitedPagination extends PaginationDto {
    static override MAX_ITEMS = limit;
  }
  this.store('limited-pagination', LimitedPagination);
});

When(/^I validate a (\w+) from the payload (.+)$/, async function (this: ScenarioContext, name: string, payload: string) {
  const dto = DTO_CLASSES[name];
  assert.ok(dto !== undefined, `unknown DTO ${name}`);
  await validateWith(this, dto, payload);
});

When(/^I validate that pagination DTO from the payload (.+)$/, async function (this: ScenarioContext, payload: string) {
  await validateWith(this, this.require<DtoClass>('limited-pagination'), payload);
});

When(
  /^a filter on "([^"]+)" with operation "([^"]+)" and (no value|value .+) is checked$/,
  async function (this: ScenarioContext, field: string, operation: string, value: string) {
    const filter: Filter = { field, operation: operation as FilterOperationType };
    if (value !== 'no value') filter.value = JSON.parse(value.slice('value '.length)) as unknown;
    this.store('error', await captureError(() => validateFilter(filter)));
  },
);

When(
  'a pagination of page {float} and size {float} is checked against {int} items',
  async function (this: ScenarioContext, page: number, pageSize: number, limit: number) {
    this.store('error', await captureError(() => validatePagination({ page, pageSize }, limit)));
  },
);

Then(/^the (pagination|sort|filter) is (accepted|rejected)$/, function (this: ScenarioContext, _kind: string, outcome: string) {
  assert.equal(outcomeOf(this), outcome);
});

Then(/^the (pagination|filter) check is (accepted|rejected|out of range)$/, function (this: ScenarioContext, _kind: string, outcome: string) {
  assert.equal(outcomeOf(this), outcome);
});

Then(/^the validated DTO has "([^"]+)" equal to (.+)$/, function (this: ScenarioContext, path: string, expected: string) {
  assert.deepEqual(walk(this.require<BaseDto>('dto'), path), literal(expected));
});

Then(/^the plain form of the DTO has "([^"]+)" equal to (.+)$/, function (this: ScenarioContext, path: string, expected: string) {
  assert.deepEqual(walk(this.require<BaseDto>('dto').toPlain(), path), literal(expected));
});

Then('the DTO violations include {string}', function (this: ScenarioContext, fragment: string) {
  const error = this.get('error');
  assert.ok(error instanceof BaseError);
  const violations = (error.details?.['violations'] ?? []) as string[];
  assert.ok(violations.some((violation) => violation.includes(fragment)), `violations: ${violations.join(' | ')}`);
});

Then('the nested search DTOs are instances of FilterDto, SortDto and PaginationDto', function (this: ScenarioContext) {
  const dto = this.require<SearchInputDto>('dto');
  assert.ok(dto.filters?.[0] instanceof FilterDto);
  assert.ok(dto.sort?.[0] instanceof SortDto);
  assert.ok(dto.pagination instanceof PaginationDto);
});

Then('the default SortDto sorts {string} in {string} order', function (this: ScenarioContext, column: string, order: string) {
  const sort = SortDto.default();
  assert.equal(sort.column, column);
  assert.equal(sort.order, order);
});

Then(/^escaping the LIKE pattern "(.*)" gives "(.*)"$/, function (this: ScenarioContext, pattern: string, expected: string) {
  assert.equal(escapeLike(pattern), expected);
});

Then('the filter operations are {string}', function (this: ScenarioContext, expected: string) {
  assert.equal(Object.values(FilterOperationType).join(', '), expected);
});

Then('the sort orders are {string}', function (this: ScenarioContext, expected: string) {
  assert.equal(Object.values(SortOrderType).join(', '), expected);
});

class SampleDto extends BaseDto {
  @IsEmail()
  email!: string;

  @IsString()
  name = 'anonymous';
}

class AddressDto extends BaseDto {
  @IsInt()
  zip!: number;
}

class NestedSampleDto extends BaseDto {
  @ValidateNested()
  @Type(() => AddressDto)
  address!: AddressDto;
}

const UUID = '11111111-1111-4111-8111-111111111111';
const CREATED = new Date('2026-01-01T00:00:00Z');
const UPDATED = new Date('2026-01-02T00:00:00Z');

class SampleBase extends BaseEntity {
  static build(): SampleBase {
    return new SampleBase({ uuid: UUID, createdAt: CREATED });
  }
}

class SampleUpdatable extends UpdatableEntity {
  static build(): SampleUpdatable {
    return new SampleUpdatable({ uuid: UUID, createdAt: CREATED, updatedAt: UPDATED });
  }
}

class SampleDeletable extends DeletableEntity {
  static build(deletedAt: Date | null): SampleDeletable {
    return new SampleDeletable({ uuid: UUID, createdAt: CREATED, updatedAt: UPDATED, deletedAt });
  }
}

function buildEntity(kind: string, deleted: string): BaseEntity {
  if (kind === 'base') return SampleBase.build();
  if (kind === 'updatable') return SampleUpdatable.build();
  return SampleDeletable.build(deleted === 'none' ? null : new Date(deleted));
}

When('I build the sample DTO from the payload {}', function (this: ScenarioContext, payload: string) {
  this.store('dto', SampleDto.from(JSON.parse(payload) as object));
  this.store('error', undefined);
});

When('I validate the sample DTO from the payload {}', async function (this: ScenarioContext, payload: string) {
  this.store('dto', undefined);
  this.store(
    'error',
    await captureError(() => this.store('dto', SampleDto.validate(JSON.parse(payload) as object))),
  );
});

When('I validate the nested sample DTO from the payload {}', async function (this: ScenarioContext, payload: string) {
  this.store('dto', undefined);
  this.store(
    'error',
    await captureError(() => this.store('dto', NestedSampleDto.validate(JSON.parse(payload) as object))),
  );
});

Given(
  'a {word} entity built with a deletion timestamp of {word}',
  function (this: ScenarioContext, kind: string, deleted: string) {
    this.store('entity', buildEntity(kind, deleted));
  },
);

Then('the built DTO is an instance of the sample DTO', function (this: ScenarioContext) {
  assert.ok(this.require<BaseDto>('dto') instanceof SampleDto);
});

Then('the nested address is an instance of the address DTO', function (this: ScenarioContext) {
  assert.ok(this.require<NestedSampleDto>('dto').address instanceof AddressDto);
});

Then('the JSON form of the DTO is {}', function (this: ScenarioContext, expected: string) {
  assert.equal(JSON.stringify(this.require<BaseDto>('dto')), expected);
});

Then('the DTO validation defaults whitelist, forbid unknown properties and transform', function () {
  assert.deepEqual({ ...DTO_VALIDATION_DEFAULTS }, { whitelist: true, forbidNonWhitelisted: true, transform: true });
});

Then('the entity identity is {string}', function (this: ScenarioContext, uuid: string) {
  assert.equal(this.require<BaseEntity>('entity').uuid, uuid);
});

Then('the entity creation timestamp is {string}', function (this: ScenarioContext, iso: string) {
  assert.equal(this.require<BaseEntity>('entity').createdAt.toISOString(), iso);
});

Then('the entity carries an update timestamp', function (this: ScenarioContext) {
  assert.equal((this.require<UpdatableEntity>('entity').updatedAt as Date).toISOString(), UPDATED.toISOString());
});

Then('the entity does not carry an update timestamp', function (this: ScenarioContext) {
  assert.equal('updatedAt' in this.require<BaseEntity>('entity'), false);
});

Then('the entity deletion state is {word}', function (this: ScenarioContext, expected: string) {
  const entity = this.require<BaseEntity>('entity');
  if (expected === 'not-applicable') return;
  assert.equal((entity as DeletableEntity).isDeleted, expected === 'true');
});

When('a search input with page {int} of size {int} and no sort is built', function (this: ScenarioContext, page: number, size: number) {
  this.store('search-input', SearchInputDto.validate({ pagination: { page, pageSize: size } }));
});

When('a search input with no page and no sort is built', function (this: ScenarioContext) {
  this.store('search-input', SearchInputDto.validate({}));
});

Then('the search input should hold page {int} of size {int}', function (this: ScenarioContext, page: number, size: number) {
  const pagination = this.require<SearchInputDto>('search-input').pagination;
  assert.deepEqual([pagination?.page, pagination?.pageSize], [page, size]);
});

Then('the search input should hold no page', function (this: ScenarioContext) {
  const input = this.require<SearchInputDto>('search-input');
  assert.ok(input.pagination === undefined && input.sort === undefined);
});

type RangeClass = { validate(plain: object): unknown };

const RANGES: Record<string, RangeClass> = {
  integer: { validate: (plain) => IntegerRangeDto.validate(plain) },
  decimal: { validate: (plain) => DecimalRangeDto.validate(plain) },
  date: { validate: (plain) => DateRangeDto.validate(plain) },
  datetime: { validate: (plain) => DatetimeRangeDto.validate(plain) },
};

async function buildRange(world: ScenarioContext, build: () => unknown): Promise<void> {
  world.store('range-result', undefined);
  world.store(
    'range-error',
    await captureError(() => {
      world.store('range-result', build());
    }),
  );
}

When('a {word} range from {word} to {word} is built', async function (this: ScenarioContext, kind: string, from: string, to: string) {
  await buildRange(this, () => RANGES[kind]?.validate({ from, to }));
});

When(/^an integer range with only (a start|an end|no ends) is built$/, async function (this: ScenarioContext, openEnd: string) {
  const bounds: Record<string, object> = { 'a start': { from: 1 }, 'an end': { to: 5 }, 'no ends': {} };
  await buildRange(this, () => IntegerRangeDto.validate(bounds[openEnd] ?? {}));
});

When(
  'a decimal range is built from the text {string} up to the text {string}',
  async function (this: ScenarioContext, from: string, to: string) {
    await buildRange(this, () => DecimalRangeDto.validate({ from, to }));
  },
);

When(
  'an interval range of {word} from {int} to {int} hours ago is built',
  async function (this: ScenarioContext, interval: string, hoursFrom: number, hoursTo: number) {
    const now = Date.now();
    await buildRange(this, () =>
      DatetimeIntervalRangeDto.validate({
        from: new Date(now - hoursFrom * 3_600_000),
        to: new Date(now - hoursTo * 3_600_000),
        interval,
      }),
    );
  },
);

Then(/^the range should be (accepted|rejected)$/, function (this: ScenarioContext, outcome: string) {
  if (outcome === 'accepted') {
    assert.equal(this.get('range-error'), undefined);
    assert.ok(this.get('range-result') !== undefined);
  } else {
    assert.ok(this.get('range-error') instanceof InvalidArgumentError);
  }
});

When(
  'a search output of kind {word} with {int} rows and a threshold of {int} is built',
  function (this: ScenarioContext, kind: string, total: number, threshold: number) {
    const Base = kind === 'exact' ? ExactSearchOutputDto : SearchOutputDto;
    class Output extends Base {
      static override countThreshold = threshold;
    }
    this.store('search-output', Output.validate({ totalCount: total }).toPlain());
  },
);

Then('the search output total should be {int}', function (this: ScenarioContext, total: number) {
  assert.equal(this.require<Record<string, unknown>>('search-output')['totalCount'], total);
});

Then('the search output estimate flag should be {word}', function (this: ScenarioContext, flag: string) {
  assert.equal(this.require<Record<string, unknown>>('search-output')['totalCountEstimated'], flag === 'true');
});
