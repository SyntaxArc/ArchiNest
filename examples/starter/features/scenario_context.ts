import { World, setWorldConstructor } from '@cucumber/cucumber';
import { app } from './environment.js';

export class ScenarioContext extends World {
  status = 0;
  headers = new Headers();
  body: Record<string, unknown> = {};
  userUuid = '';

  async send(method: string, path: string, body?: object): Promise<void> {
    const request = body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
    const response = await fetch(`${await app.getUrl()}${path}`, { method, ...request });
    this.status = response.status;
    this.headers = response.headers;
    this.body = (await response.json()) as Record<string, unknown>;
  }
}

setWorldConstructor(ScenarioContext);
