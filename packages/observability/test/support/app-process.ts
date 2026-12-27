import { spawn } from 'node:child_process';

export interface RunningApp {
  readonly port: number;
  readonly base: string;
  output(): { stdout: string; stderr: string };
  close(): Promise<number | null>;
}

const START_TIMEOUT_MS = 45_000;

export async function startApp(script: string, env: Record<string, string>): Promise<RunningApp> {
  const child = spawn(process.execPath, [script], {
    env: { PATH: process.env['PATH'] ?? '', ...env },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString('utf8')));
  const exited = new Promise<number | null>((resolve) => child.once('exit', (code) => resolve(code)));
  const port = await new Promise<number>((resolve, reject) => {
    const fail = (reason: string): void => reject(new Error(`${reason}\nstdout: ${stdout}\nstderr: ${stderr}`));
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      fail('the application did not start in time');
    }, START_TIMEOUT_MS);
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
      const listening = /LISTEN (\d+)/.exec(stdout);
      if (listening === null) return;
      clearTimeout(timer);
      resolve(Number(listening[1]));
    });
    void exited.then(() => {
      clearTimeout(timer);
      fail('the application stopped before it was ready');
    });
  });
  return {
    port,
    base: `http://127.0.0.1:${port}`,
    output: () => ({ stdout, stderr }),
    close: async () => {
      child.stdin.end('close\n');
      return exited;
    },
  };
}
