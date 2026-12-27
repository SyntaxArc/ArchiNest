import { readFileSync } from 'node:fs';
import { createSecureServer, createServer } from 'node:http2';
import type { Http2Server, IncomingHttpHeaders, ServerHttp2Session, ServerHttp2Stream } from 'node:http2';
import { gunzipSync } from 'node:zlib';

const SERVICES = {
  traces: '/opentelemetry.proto.collector.trace.v1.TraceService/Export',
  metrics: '/opentelemetry.proto.collector.metrics.v1.MetricsService/Export',
  logs: '/opentelemetry.proto.collector.logs.v1.LogsService/Export',
} as const;

const PREFIX_LENGTH = 5;
const GRPC_OK = '0';
const GRPC_UNIMPLEMENTED = '12';

export type GrpcSignal = keyof typeof SERVICES;

export interface GrpcCall {
  signal: GrpcSignal;
  body: Buffer;
  wireBytes: number;
  compressed: boolean;
  encoding: string | undefined;
  metadata: Record<string, string>;
}

export interface GrpcServerTls {
  ca: string;
  key: string;
  certificate: string;
  requireClientCertificate?: boolean;
}

function signalOf(path: unknown): GrpcSignal | undefined {
  return (Object.keys(SERVICES) as GrpcSignal[]).find((signal) => SERVICES[signal] === path);
}

function metadataOf(headers: IncomingHttpHeaders): Record<string, string> {
  return Object.fromEntries(
    Object.entries(headers)
      .filter(([name]) => !name.startsWith(':'))
      .map(([name, value]) => [name, String(value)]),
  );
}

export class GrpcReceiver {
  readonly calls: GrpcCall[] = [];
  port = 0;
  private server: Http2Server | undefined;
  private readonly sessions = new Set<ServerHttp2Session>();

  async start(tls?: GrpcServerTls): Promise<void> {
    const server =
      tls === undefined
        ? createServer()
        : createSecureServer({
            ca: readFileSync(tls.ca),
            key: readFileSync(tls.key),
            cert: readFileSync(tls.certificate),
            requestCert: tls.requireClientCertificate === true,
            rejectUnauthorized: tls.requireClientCertificate === true,
          });
    server.on('session', (session) => {
      this.sessions.add(session);
      session.on('error', () => undefined);
      session.on('close', () => this.sessions.delete(session));
    });
    server.on('stream', (stream, headers) => this.receive(stream, headers));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    this.server = server;
    this.port = (server.address() as { port: number }).port;
  }

  async stop(): Promise<void> {
    const server = this.server;
    if (server === undefined) return;
    this.server = undefined;
    for (const session of this.sessions) session.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  signals(): GrpcSignal[] {
    return [...new Set(this.calls.map((call) => call.signal))].sort();
  }

  of(signal: GrpcSignal): GrpcCall[] {
    return this.calls.filter((call) => call.signal === signal);
  }

  private receive(stream: ServerHttp2Stream, headers: IncomingHttpHeaders): void {
    const chunks: Buffer[] = [];
    stream.on('error', () => undefined);
    stream.on('data', (chunk: Buffer) => chunks.push(chunk));
    stream.on('end', () => {
      const signal = signalOf(headers[':path']);
      const frame = Buffer.concat(chunks);
      const message = frame.subarray(PREFIX_LENGTH);
      const compressed = frame[0] === 1;
      if (signal !== undefined) {
        this.calls.push({
          signal,
          body: compressed ? gunzipSync(message) : message,
          wireBytes: message.length,
          compressed,
          encoding: headers['grpc-encoding']?.toString(),
          metadata: metadataOf(headers),
        });
      }
      stream.respond({ ':status': 200, 'content-type': 'application/grpc' }, { waitForTrailers: true });
      stream.on('wantTrailers', () => stream.sendTrailers({ 'grpc-status': signal === undefined ? GRPC_UNIMPLEMENTED : GRPC_OK }));
      stream.end(signal === undefined ? undefined : Buffer.alloc(PREFIX_LENGTH));
    });
  }
}
