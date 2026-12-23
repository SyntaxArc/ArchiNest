import { describe, expect, it } from 'vitest';
import { BaseConfig } from './base.config.js';
import { configTemplate } from './config-template.js';
import { buildConfig } from './env-loader.js';

class TemplateConfig extends BaseConfig {}

describe('configTemplate', () => {
  const template = configTemplate(TemplateConfig);
  const env = Object.fromEntries(
    template
      .trim()
      .split('\n')
      .filter((line) => !line.startsWith('#'))
      .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]),
  );

  it('lists nested settings and leaves secrets empty', () => {
    expect(template).toContain('HTTP__SERVE_PORT=3000\n');
    expect(template).toContain('HTTP__CORS__ALLOW_ORIGINS=*\n');
    expect(template).toContain('REDIS__PASSWORD=\n');
  });

  it('comments out a list whose empty value means something else than unset', () => {
    expect(template).toContain('# EMAIL__ATTACHMENTS__URL_ALLOWED_HOSTS=\n');
  });

  it('loads back into the same configuration', () => {
    expect(buildConfig(TemplateConfig, env)).toEqual(buildConfig(TemplateConfig, {}));
  });
});
