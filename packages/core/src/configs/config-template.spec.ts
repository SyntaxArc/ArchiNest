import { parseEnv } from 'node:util';
import { describe, expect, it } from 'vitest';
import { BaseConfig } from './base.config.js';
import { configTemplate } from './config-template.js';

class TemplateConfig extends BaseConfig {}

describe('configTemplate', () => {
  const template = configTemplate(TemplateConfig);
  const env = parseEnv(template) as Record<string, string>;

  it('lists nested settings and leaves secrets empty', () => {
    expect(template).toContain('HTTP__SERVE_PORT=3000\n');
    expect(template).toContain('HTTP__CORS__ALLOW_ORIGINS=*\n');
    expect(template).toContain('REDIS__PASSWORD=\n');
  });

  it('starts with the application settings and quotes values a shell would read differently', () => {
    expect(template.startsWith('APP_NAME=\nENVIRONMENT=LOCAL\nLANGUAGE=FA\n')).toBe(true);
    expect(template).toContain("AUTH__PASSWORD_POLICY__SPECIAL_CHARACTERS='!@#$%^&*()-_+='\n");
    expect(template).toContain(`HTTP__SWAGGER_UI_PARAMS='{"docExpansion":"none"}'\n`);
  });

  it('loads back into the same configuration', () => {
    expect(TemplateConfig.load({ env })).toEqual(TemplateConfig.load({ env: {} }));
  });
});
