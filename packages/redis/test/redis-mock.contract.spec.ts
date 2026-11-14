import 'reflect-metadata';
import { RedisMock } from '../src/index.js';
import { describePortContract } from './support/port-contract.js';

describePortContract('RedisMock', () => ({ port: new RedisMock() }));
