import type { PostgresConfigSection } from '@archinest/core';

export function buildPostgresUrl(
  section: Pick<PostgresConfigSection, 'HOST' | 'PORT' | 'USERNAME' | 'PASSWORD' | 'DATABASE'>,
): string {
  const credentials =
    section.PASSWORD === ''
      ? encodeURIComponent(section.USERNAME)
      : `${encodeURIComponent(section.USERNAME)}:${encodeURIComponent(section.PASSWORD)}`;
  return `postgresql://${credentials}@${section.HOST}:${section.PORT}/${encodeURIComponent(section.DATABASE)}`;
}
