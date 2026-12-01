import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const script = fileURLToPath(new URL('../scripts/check-fixtures.mjs', import.meta.url));

describe('architecture lint preset', () => {
  it('passes the clean fixture and fails every file in the violations fixture', () => {
    const result = spawnSync(process.execPath, [script], { encoding: 'utf8' });

    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('architecture fixtures ok');
  }, 60_000);
});
