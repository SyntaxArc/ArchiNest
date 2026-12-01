import { Atomic } from '@archinest/core';

export class Misplaced {
  @Atomic()
  async run(): Promise<void> {}
}
