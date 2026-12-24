import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { workflowsIn } from './worker-options.js';

const fixture = (name: string): string => fileURLToPath(new URL(`../../test/fixtures/${name}.ts`, import.meta.url));

describe('workflowsIn', () => {
  it('lists decorated workflows exported under their names', async () => {
    const workflows = await workflowsIn(fixture('named-workflows'));

    expect(workflows.map((workflow) => workflow.name)).toEqual(['Greeting']);
  });

  it('rejects a decorated workflow exported under another name', async () => {
    await expect(workflowsIn(fixture('renamed-workflow'))).rejects.toThrow('export it as "billing.invoice"');
  });
});
