import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { describe, expect, it, vi } from 'vitest';
import { TokensResponseDto } from '@/models/dtos/auth/auth-repository.dto.js';
import { LoginInputDto, LogoutInputDto, RefreshInputDto } from '@/models/dtos/auth/v1/auth-domain.dto.js';
import { AuthRepository } from '@/repositories/auth/auth.repository.js';
import { AuthLogic } from './auth.logic.js';

const tokens = TokensResponseDto.from({
  accessToken: 'access-1',
  refreshToken: 'refresh-1',
  tokenType: 'Bearer',
  expiresIn: 300,
});

async function build(repository: Partial<Record<keyof AuthRepository, unknown>>) {
  const moduleRef = await Test.createTestingModule({
    providers: [AuthLogic, { provide: AuthRepository, useValue: repository }],
  }).compile();
  return moduleRef.get(AuthLogic);
}

describe('AuthLogic', () => {
  it('turns a login into a password grant and returns the token fields', async () => {
    const passwordGrant = vi.fn().mockResolvedValue(tokens);
    const logic = await build({ passwordGrant });

    const output = await logic.login(LoginInputDto.from({ username: 'grace', password: 'pw' }));

    expect(passwordGrant.mock.calls[0]?.[0]).toMatchObject({ username: 'grace', password: 'pw' });
    expect(output.toPlain()).toEqual({
      accessToken: 'access-1',
      refreshToken: 'refresh-1',
      tokenType: 'Bearer',
      expiresIn: 300,
    });
  });

  it('refreshes with the supplied refresh token', async () => {
    const refreshGrant = vi.fn().mockResolvedValue(tokens);
    const logic = await build({ refreshGrant });

    await logic.refresh(RefreshInputDto.from({ refreshToken: 'refresh-0' }));

    expect(refreshGrant.mock.calls[0]?.[0]).toMatchObject({ refreshToken: 'refresh-0' });
  });

  it('ends the session on logout', async () => {
    const endSession = vi.fn().mockResolvedValue(undefined);
    const logic = await build({ endSession });

    await logic.logout(LogoutInputDto.from({ refreshToken: 'refresh-0' }));

    expect(endSession.mock.calls[0]?.[0]).toMatchObject({ refreshToken: 'refresh-0' });
  });

  it('lets a rejected grant propagate unchanged', async () => {
    const failure = new Error('invalid');
    const logic = await build({ passwordGrant: vi.fn().mockRejectedValue(failure) });

    await expect(logic.login(LoginInputDto.from({ username: 'x', password: 'y' }))).rejects.toBe(failure);
  });
});
