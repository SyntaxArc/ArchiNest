import { subscribe, tracingChannel, unsubscribe } from 'node:diagnostics_channel';
import { context, propagation, ROOT_CONTEXT, SpanKind, SpanStatusCode, trace } from '@opentelemetry/api';
import type { Attributes, Link, Span } from '@opentelemetry/api';
import { InstrumentationBase } from '@opentelemetry/instrumentation';

type Headers = Map<unknown, unknown> | Record<string, unknown> | undefined;

interface OutgoingMessage {
  topic: string;
  headers?: Headers;
}

interface SendContext {
  client: object;
  options: { messages: OutgoingMessage[] };
  result?: { offsets?: { partition: number; offset: bigint }[] };
  error?: unknown;
}

interface Processing {
  groupId: string;
  messages: readonly { topic: string; partition: number; offset: bigint; headers: ReadonlyMap<string, Buffer> }[];
}

type Serializer = (data: unknown) => unknown;

const SENDS = 'plt:kafka:producer:sends';
const PROCESS_START = 'archinest:kafka:process:start';
const PROCESS_END = 'archinest:kafka:process:end';

function destinationOf(messages: readonly { topic: string }[]): string | undefined {
  const topics = new Set(messages.map((message) => message.topic));
  return topics.size === 1 ? messages[0]?.topic : undefined;
}

function messagingAttributes(operation: 'send' | 'process', messages: readonly { topic: string }[]): Attributes {
  const destination = destinationOf(messages);
  return {
    'messaging.system': 'kafka',
    'messaging.operation.name': operation,
    'messaging.operation.type': operation,
    ...(destination === undefined ? {} : { 'messaging.destination.name': destination }),
    ...(messages.length > 1 ? { 'messaging.batch.message_count': messages.length } : {}),
  };
}

function spanName(operation: 'send' | 'process', messages: readonly { topic: string }[]): string {
  const destination = destinationOf(messages);
  return destination === undefined ? operation : `${destination} ${operation}`;
}

function headerEncoder(client: object, header: 'headerKey' | 'headerValue'): ((text: string) => unknown) | undefined {
  const options = Object.getOwnPropertySymbols(client).find((symbol) => symbol.description === 'plt.kafka.base.options');
  const serializers =
    options === undefined
      ? undefined
      : (client as Record<symbol, { serializers?: Partial<Record<typeof header, Serializer>> }>)[options]?.serializers;
  const serialize = serializers?.[header];
  if (serialize === undefined) return (text) => Buffer.from(text);
  const accepts = (value: unknown, text: string): boolean => {
    const written = serialize(value);
    return Buffer.isBuffer(written) && written.equals(Buffer.from(text));
  };
  if (accepts('probe', 'probe')) return (text) => text;
  return accepts(Buffer.from('probe'), 'probe') ? (text) => Buffer.from(text) : undefined;
}

function withTraceHeaders(client: object, messages: OutgoingMessage[]): OutgoingMessage[] {
  const carrier: Record<string, string> = {};
  propagation.inject(context.active(), carrier);
  const key = headerEncoder(client, 'headerKey');
  const value = headerEncoder(client, 'headerValue');
  if (key === undefined || value === undefined) return messages;
  return messages.map((message) => {
    const source = message.headers;
    const headers = new Map<unknown, unknown>(source instanceof Map ? source : Object.entries(source ?? {}));
    for (const [name, text] of Object.entries(carrier)) headers.set(key(name), value(text));
    return { ...message, headers };
  });
}

function linkOf(headers: ReadonlyMap<string, Buffer>): Link[] {
  const carrier = Object.fromEntries([...headers].map(([name, value]) => [name, value.toString()]));
  const spanContext = trace.getSpanContext(propagation.extract(ROOT_CONTEXT, carrier));
  return spanContext === undefined ? [] : [{ context: spanContext }];
}

export class KafkaInstrumentation extends InstrumentationBase {
  private readonly spans = new WeakMap<object, Span>();
  private detach: (() => void) | undefined;

  constructor() {
    super('@archinest/observability/kafka', '0.1.1', { enabled: false });
  }

  protected override init(): [] {
    return [];
  }

  override enable(): void {
    if (this.detach !== undefined) return;
    const sends = tracingChannel<object, object>(SENDS);
    const sending = {
      start: (event: object) => this.startSend(event as SendContext),
      end: (event: object) => {
        if ((event as SendContext).error !== undefined) this.endSend(event as SendContext);
      },
      asyncStart: (event: object) => this.endSend(event as SendContext),
      asyncEnd: () => undefined,
      error: () => undefined,
    };
    const processStart = (event: unknown): void => this.startProcessing(event as Processing);
    const processEnd = (event: unknown): void => this.finish(event as object);
    sends.subscribe(sending);
    subscribe(PROCESS_START, processStart);
    subscribe(PROCESS_END, processEnd);
    this.detach = () => {
      sends.unsubscribe(sending);
      unsubscribe(PROCESS_START, processStart);
      unsubscribe(PROCESS_END, processEnd);
    };
  }

  override disable(): void {
    this.detach?.();
    this.detach = undefined;
  }

  private startSend(event: SendContext): void {
    const { messages } = event.options;
    const span = this.tracer.startSpan(spanName('send', messages), {
      kind: SpanKind.PRODUCER,
      attributes: messagingAttributes('send', messages),
    });
    this.spans.set(event, span);
    context.with(trace.setSpan(context.active(), span), () => {
      event.options.messages = withTraceHeaders(event.client, messages);
    });
  }

  private endSend(event: SendContext): void {
    const span = this.spans.get(event);
    if (span === undefined) return;
    const offsets = event.result?.offsets;
    const [written] = offsets ?? [];
    if (offsets?.length === 1 && written !== undefined) {
      span.setAttribute('messaging.destination.partition.id', String(written.partition));
      span.setAttribute('messaging.kafka.offset', Number(written.offset));
    }
    if (event.error !== undefined && event.error !== null) {
      span.setAttribute('error.type', event.error instanceof Error ? event.error.constructor.name : typeof event.error);
      span.setStatus({ code: SpanStatusCode.ERROR });
    }
    this.finish(event);
  }

  private startProcessing(event: Processing): void {
    const { messages, groupId } = event;
    const [first] = messages;
    const single =
      messages.length === 1 && first !== undefined
        ? { 'messaging.destination.partition.id': String(first.partition), 'messaging.kafka.offset': Number(first.offset) }
        : {};
    const span = this.tracer.startSpan(
      spanName('process', messages),
      {
        kind: SpanKind.CONSUMER,
        attributes: { ...messagingAttributes('process', messages), 'messaging.consumer.group.name': groupId, ...single },
        links: messages.flatMap((message) => linkOf(message.headers)),
      },
      ROOT_CONTEXT,
    );
    this.spans.set(event, span);
  }

  private finish(event: object): void {
    this.spans.get(event)?.end();
    this.spans.delete(event);
  }
}
