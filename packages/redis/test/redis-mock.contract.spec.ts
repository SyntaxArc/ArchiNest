import 'reflect-metadata';
import { RedisMock } from '../src/index.js';
import { describePortContract } from './support/contract/index.js';

describePortContract('RedisMock', () => ({ port: new RedisMock() }));
