import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateEsmWidgets1700000000001 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(
      'CREATE TABLE "esm_widgets" ("uuid" uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY, "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now(), "deletedAt" timestamptz, "label" varchar NOT NULL)',
    );
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query('DROP TABLE "esm_widgets"');
  }
}
