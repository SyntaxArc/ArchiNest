import { Inject } from '@nestjs/common';

export class Wired {
  constructor(@Inject('USER_REPOSITORY') readonly repository: unknown) {}
}
