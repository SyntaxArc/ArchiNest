import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import { BaseError, FileConfigSection, FileUtils } from '@archinest/core';
import { captureError } from '../test_helpers.js';
import type { ScenarioContext } from '../scenario_context.js';

function fileConfig(): FileConfigSection {
  const config = new FileConfigSection();
  config.SECRET_KEY = 'feature-secret';
  config.ALLOWED_EXTENSIONS = ['jpg', 'jpeg', 'png', 'pdf', 'txt'];
  return config;
}

Given('a valid file path {string}', function (this: ScenarioContext, path: string) {
  this.store('file-path', path);
});

Given('an empty file path', function (this: ScenarioContext) {
  this.store('file-path', '');
});

Given('a valid file path {string} and negative minutes', function (this: ScenarioContext, path: string) {
  this.store('file-path', path);
  this.store('minutes', -5);
});

When('a secure link is created', function (this: ScenarioContext) {
  this.store('secure-link', FileUtils.createSecureLink(this.require<string>('file-path'), undefined, fileConfig()));
});

When('a secure link creation is attempted', async function (this: ScenarioContext) {
  const error = await captureError(() =>
    FileUtils.createSecureLink(this.require<string>('file-path'), this.get<number>('minutes'), fileConfig()),
  );
  assert.ok(error instanceof BaseError);
  const argument = error.details?.['argument'];
  this.store('exception-message', typeof argument === 'string' ? `${error.message}: ${argument}` : error.message);
});

Then('the secure link should contain a hash and expiration timestamp', function (this: ScenarioContext) {
  assert.match(this.require<string>('secure-link'), /\?md5=[\w-]{22}&expires_at=\d+$/);
});

Given('a file name {string}', function (this: ScenarioContext, name: string) {
  this.store('file-name', name);
});

Given('the allowed extensions are {string}', function (this: ScenarioContext, extensions: string) {
  this.store('allowed-extensions', extensions.split(',').map((item) => item.trim()));
});

When('the file name is validated', function (this: ScenarioContext) {
  this.store('is-valid', FileUtils.validateFileName(this.require<string>('file-name'), fileConfig()));
});

When('the file name is validated against the allowed extensions', function (this: ScenarioContext) {
  const config = fileConfig();
  config.ALLOWED_EXTENSIONS = this.require<string[]>('allowed-extensions');
  this.store('is-valid', FileUtils.validateFileName(this.require<string>('file-name'), config));
});
