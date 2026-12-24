import { Transactional } from '@archinest/core';

export class Misplaced {
  @Transactional()
  async run(): Promise<void> {}
}
