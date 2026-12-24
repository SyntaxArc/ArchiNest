import { fileURLToPath } from 'node:url';
import { TemporalConfigSection } from '@archinest/core';
import { bundleWorkflowCode } from '@temporalio/worker';
import { describe, expect, it } from 'vitest';
import { assertBundledDefaults, nativeConnectionOptions, workflowBundlerOptions, workflowsIn } from './worker-options.js';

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

describe('prebuilt workflow bundles', () => {
  it('accepts a bundle built with workflowBundlerOptions and rejects one without the settings', async () => {
    const bundle = async (options: object): Promise<string> =>
      (await bundleWorkflowCode({ workflowsPath: fixture('defaults-workflow'), ...options })).code;

    await expect(assertBundledDefaults({ code: await bundle(workflowBundlerOptions(new TemporalConfigSection())) })).resolves.toBeUndefined();
    await expect(assertBundledDefaults({ code: await bundle({}) })).rejects.toThrow('workflowBundlerOptions()');
  }, 90_000);

  it('gives the worker the connection settings of the client', () => {
    const config = Object.assign(new TemporalConfigSection(), { GRPC_COMPRESSION: 'gzip', PAYLOADS_WARN_SIZE: 100 });

    expect(nativeConnectionOptions(config)).toMatchObject({
      keepAlive: { interval: 30_000, timeout: 15_000 },
      grpcCompression: { codec: 'gzip' },
      payloadLimits: { payloadsWarnSize: 100 },
    });
  });
});
