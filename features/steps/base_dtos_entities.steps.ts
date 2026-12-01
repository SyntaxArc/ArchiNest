import 'reflect-metadata';
import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import { Type } from 'class-transformer';
import { IsEmail, IsInt, IsString, ValidateNested } from 'class-validator';
import { BaseDto, BaseEntity, DTO_VALIDATION_DEFAULTS, DeletableEntity, UpdatableEntity } from '@archinest/core';
import { captureError } from '../support/test-helpers.js';
import type { ScenarioContext } from '../support/world.js';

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
