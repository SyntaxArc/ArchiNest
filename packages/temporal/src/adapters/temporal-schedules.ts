import type { Client, ScheduleDescription, ScheduleHandle, ScheduleOverlapPolicy, ScheduleSpec, ScheduleSummary } from '@temporalio/client';
import { mapped } from '../internal/error-mapping.js';
import { workflowTypeName } from '../internal/workflow-type.js';
import type { CreateScheduleOptions, UpdateScheduleOptions, WorkflowType } from '../ports/temporal.types.js';

export abstract class TemporalScheduleOperations {
  abstract getClient(): Promise<Client>;

  async createSchedule(
    scheduleId: string,
    workflow: WorkflowType,
    spec: ScheduleSpec,
    taskQueue: string,
    options: CreateScheduleOptions = {},
  ): Promise<void> {
    await mapped('createSchedule', scheduleId, async () => {
      const client = await this.getClient();
      await client.schedule.create({
        scheduleId,
        spec,
        action: {
          type: 'startWorkflow',
          workflowType: workflowTypeName(workflow),
          taskQueue,
          workflowId: options.workflowId ?? scheduleId,
          args: options.args ?? [],
          ...(options.memo === undefined ? {} : { memo: options.memo }),
        },
        policies: { overlap: 'SKIP', ...options.schedulePolicy },
      });
    });
  }

  async deleteSchedule(scheduleId: string): Promise<void> {
    await this.onSchedule('deleteSchedule', scheduleId, (handle) => handle.delete());
  }

  async pauseSchedule(scheduleId: string, note?: string): Promise<void> {
    await this.onSchedule('pauseSchedule', scheduleId, (handle) => handle.pause(note));
  }

  async unpauseSchedule(scheduleId: string, note?: string): Promise<void> {
    await this.onSchedule('unpauseSchedule', scheduleId, (handle) => handle.unpause(note));
  }

  async triggerSchedule(scheduleId: string, overlap?: ScheduleOverlapPolicy): Promise<void> {
    await this.onSchedule('triggerSchedule', scheduleId, (handle) => handle.trigger(overlap));
  }

  describeSchedule(scheduleId: string): Promise<ScheduleDescription> {
    return this.onSchedule('describeSchedule', scheduleId, (handle) => handle.describe());
  }

  async updateSchedule(scheduleId: string, options: UpdateScheduleOptions = {}): Promise<void> {
    await this.onSchedule('updateSchedule', scheduleId, (handle) =>
      handle.update((previous) => ({
        spec: options.spec ?? previous.spec,
        action: previous.action,
        policies: { ...previous.policies, ...options.schedulePolicy },
        state: previous.state,
      })),
    );
  }

  listSchedules(query?: string, limit?: number): Promise<ScheduleSummary[]> {
    return mapped('listSchedules', undefined, async () => {
      const client = await this.getClient();
      const schedules: ScheduleSummary[] = [];
      for await (const schedule of client.schedule.list(query === undefined ? {} : { query })) {
        if (limit !== undefined && schedules.length >= limit) break;
        schedules.push(schedule);
      }
      return schedules;
    });
  }

  private onSchedule<T>(operation: string, scheduleId: string, run: (handle: ScheduleHandle) => Promise<T>): Promise<T> {
    return mapped(operation, scheduleId, async () => run((await this.getClient()).schedule.getHandle(scheduleId)));
  }
}
