import 'reflect-metadata';
import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import {
  BaseDto,
  BaseError,
  FilterDto,
  FilterOperationType,
  PaginationDto,
  SearchInputDto,
  SortDto,
  SortOrderType,
  escapeLike,
  validateFilter,
  validatePagination,
} from '@archinest/core';
import type { Filter } from '@archinest/core';
import { captureError } from '../support/test-helpers.js';
import type { ScenarioContext } from '../support/world.js';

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
