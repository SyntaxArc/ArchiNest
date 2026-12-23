import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import { PROTOCOL_MAPPER_CONFIGS, parseProtocolMapperConfig } from '@archinest/core';
import type { MapperFields, ProtocolMapperDefinition, ProtocolMapperRequest } from '@archinest/core';
import { captureError } from '../test_helpers.js';
import type { ScenarioContext } from '../scenario_context.js';

type Values = Record<string, string | boolean | undefined>;

function definition(mapper: string): ProtocolMapperDefinition<MapperFields> {
  const found = PROTOCOL_MAPPER_CONFIGS.get(mapper);
  assert.ok(found !== undefined, `unknown mapper ${mapper}`);
  return found;
}

function current(world: ScenarioContext): { mapper: string; values: Values } {
  return { mapper: world.require<string>('mapper'), values: world.require<Values>('mapper.values') };
}

function configure(world: ScenarioContext, mapper: string, input: Values): void {
  world.store('mapper', mapper);
  world.store('mapper.values', definition(mapper).values(input));
}

function serialized(world: ScenarioContext): Record<string, string> {
  const { mapper, values } = current(world);
  return definition(mapper).toConfig(values);
}

Given('the {word} config DTO with every property set to a non-default value', function (this: ScenarioContext, mapper: string) {
  const input = Object.fromEntries(
    Object.entries(definition(mapper).fields).map(([name, field]) => [
      name,
      field.kind === 'flag' ? field.fallback !== true : `custom-${name}`,
    ]),
  );
  configure(this, mapper, input);
});

Given('the {word} config DTO with default values', function (this: ScenarioContext, mapper: string) {
  configure(this, mapper, {});
});

Given('the {word} config DTO with {word} set to {word}', function (this: ScenarioContext, mapper: string, attribute: string, value: string) {
  configure(this, mapper, { [attribute]: value === 'true' });
});

When('the config is serialized and parsed back', function (this: ScenarioContext) {
  this.store('mapper.parsed', parseProtocolMapperConfig(current(this).mapper, serialized(this)));
});

Then('the parsed config equals the original', function (this: ScenarioContext) {
  assert.deepEqual(this.require('mapper.parsed'), current(this).values);
});

Then('the serialized config has {string} set to {string}', function (this: ScenarioContext, property: string, value: string) {
  assert.equal(serialized(this)[property], value);
});

Then('the serialized config has no {string} key', function (this: ScenarioContext, property: string) {
  assert.equal(property in serialized(this), false);
});

When('the {word} config DTO is built with an unknown field {string}', async function (this: ScenarioContext, mapper: string, field: string) {
  this.store('error', await captureError(() => definition(mapper).values({ [field]: 'value' })));
});

Then('the config DTO build is rejected as invalid', function (this: ScenarioContext) {
  const error = this.get<Error>('error');
  assert.equal(error?.constructor.name, 'KeycloakBadRequestError');
});

When('a mapper named {string} is built from the config', function (this: ScenarioContext, name: string) {
  const { mapper, values } = current(this);
  this.store('mapper.request', definition(mapper).toMapper(name, values));
});

Then('the mapper request has protocol {string} and protocol mapper {string}', function (this: ScenarioContext, protocol: string, mapper: string) {
  const request = this.require<ProtocolMapperRequest>('mapper.request');
  assert.equal(request.protocol, protocol);
  assert.equal(request.protocolMapper, mapper);
});

Then('the mapper request config equals the serialized config', function (this: ScenarioContext) {
  assert.deepEqual(this.require<ProtocolMapperRequest>('mapper.request').config, serialized(this));
});

When('the wire config {word} of {word} is parsed', function (this: ScenarioContext, config: string, mapper: string) {
  const wire = Object.fromEntries(config.split(',').map((pair) => pair.split('=', 2) as [string, string]));
  this.store('mapper.parsed', parseProtocolMapperConfig(mapper, wire));
});

Then('the parsed config has {word} equal to {string}', function (this: ScenarioContext, attribute: string, value: string) {
  assert.equal(String(this.require<Values>('mapper.parsed')[attribute]), value);
});

Then('no typed config is returned', function (this: ScenarioContext) {
  assert.equal(this.get('mapper.parsed'), undefined);
});
