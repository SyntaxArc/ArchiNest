import { availableParallelism, cpus, freemem, totalmem } from 'node:os';
import { metrics } from '@opentelemetry/api';

const SYSTEM_METER_NAME = '@archinest/observability/system';
const CPU_MODES = { user: 'user', sys: 'system', nice: 'nice', idle: 'idle', irq: 'interrupt' } as const;

function cpuSeconds(): { user: number; system: number } {
  const { user, system } = process.cpuUsage();
  return { user: user / 1e6, system: system / 1e6 };
}

export function registerSystemMetrics(): void {
  const meter = metrics.getMeter(SYSTEM_METER_NAME);
  let previous = { ...cpuSeconds(), uptime: process.uptime() };

  meter.createObservableCounter('process.cpu.time', { unit: 's', description: 'CPU time of the process' }).addCallback((result) => {
    for (const [mode, seconds] of Object.entries(cpuSeconds())) result.observe(seconds, { 'cpu.mode': mode });
  });
  meter
    .createObservableGauge('process.cpu.utilization', { unit: '1', description: 'CPU time per elapsed second and logical CPU' })
    .addCallback((result) => {
      const current = { ...cpuSeconds(), uptime: process.uptime() };
      const capacity = (current.uptime - previous.uptime) * availableParallelism();
      if (capacity <= 0) return;
      result.observe((current.user - previous.user) / capacity, { 'cpu.mode': 'user' });
      result.observe((current.system - previous.system) / capacity, { 'cpu.mode': 'system' });
      previous = current;
    });
  meter
    .createObservableUpDownCounter('process.memory.usage', { unit: 'By', description: 'Resident memory of the process' })
    .addCallback((result) => result.observe(process.memoryUsage.rss()));
  meter
    .createObservableGauge('process.uptime', { unit: 's', description: 'Time since the process started' })
    .addCallback((result) => result.observe(process.uptime()));
  meter
    .createObservableCounter('system.cpu.time', { unit: 's', description: 'CPU time of the host' })
    .addCallback((result) => {
      const times = cpus().map((cpu) => cpu.times);
      for (const [key, mode] of Object.entries(CPU_MODES)) {
        const milliseconds = times.reduce((total, item) => total + item[key as keyof typeof CPU_MODES], 0);
        result.observe(milliseconds / 1000, { 'cpu.mode': mode });
      }
    });
  meter
    .createObservableUpDownCounter('system.memory.usage', { unit: 'By', description: 'Memory of the host' })
    .addCallback((result) => {
      result.observe(totalmem() - freemem(), { 'system.memory.state': 'used' });
      result.observe(freemem(), { 'system.memory.state': 'free' });
    });
}
