import assert from 'node:assert/strict';
import { Then, When } from '@cucumber/cucumber';
import { attributeValue, spansOf, waitForSignal } from '../otel_collector.js';
import type { SpanJson } from '../otel_collector.js';
import { runFixture } from '../otel_child.js';
import type { ChildRun } from '../otel_child.js';
import type { ScenarioContext } from '../scenario_context.js';

const TRACE_ID = '4bf92f3577b34da6a3ce929d0e0e4736';
const SPAN_ID = '00f067aa0ba902b7';

function inboundHeaders(header: string): Record<string, string> {
  switch (header) {
    case 'traceparent':
      return { traceparent: `00-${TRACE_ID}-${SPAN_ID}-01` };
    case 'b3':
      return { b3: `${TRACE_ID}-${SPAN_ID}-1` };
    case 'x-b3-traceid':
      return { 'x-b3-traceid': TRACE_ID, 'x-b3-spanid': SPAN_ID, 'x-b3-sampled': '1' };
    default:
      throw new Error(`unknown propagation header ${header}`);
  }
}

When(
  'I send a request carrying {string} to the Nest fixture application with the propagators {string}',
  async function (this: ScenarioContext, header: string, propagators: string) {
    const run = await runFixture('propagation', {
      OTEL__PROPAGATORS: propagators,
      OTEL__INSTRUMENTATIONS: 'http,nestjs',
      INBOUND_HEADERS: JSON.stringify(inboundHeaders(header)),
    });
    this.store('propagation-run', run);
  },
);

Then('the server span of the Nest fixture application should continue the sent trace', async function (this: ScenarioContext) {
  const { service } = this.require<ChildRun>('propagation-run');
  const spans = await waitForSignal(
    'traces',
    () => spansOf(service),
    (items) => items.some((span) => attributeValue(span.attributes, 'url.path') === '/orders/5'),
  );
  const server = spans.find((span) => attributeValue(span.attributes, 'url.path') === '/orders/5') as SpanJson;
  assert.equal(server.traceId, TRACE_ID);
  assert.equal(server.parentSpanId, SPAN_ID);
});

Then('the server span of the Nest fixture application should start a new trace', async function (this: ScenarioContext) {
  const { service } = this.require<ChildRun>('propagation-run');
  const spans = await waitForSignal(
    'traces',
    () => spansOf(service),
    (items) => items.some((span) => attributeValue(span.attributes, 'url.path') === '/orders/5'),
  );
  const server = spans.find((span) => attributeValue(span.attributes, 'url.path') === '/orders/5') as SpanJson;
  assert.notEqual(server.traceId, TRACE_ID);
});
