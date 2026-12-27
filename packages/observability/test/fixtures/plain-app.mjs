await import('@archinest/observability/register');

const { createServer } = await import('node:http');
const { countCalls, createStructuredLogger, getObservability, measureDuration, shutdownObservability, traceSpan } = await import(
  '@archinest/observability'
);
const { untilToldToClose } = await import('./decorate.mjs');

const peer = process.env.APP_PEER ?? '';
const logger = createStructuredLogger({ json: true, otel: { enabled: getObservability()?.logsExportEnabled ?? false } });

const loadOrder = traceSpan(
  measureDuration(
    countCalls(
      async function loadOrder(id) {
        logger.log(`loading order ${String(id)}`, 'plain');
        return { id };
      },
      { name: 'plain.load.calls' },
    ),
    { name: 'plain.load.duration' },
  ),
  { name: 'loadOrder' },
);

async function respond(request, response) {
  try {
    if (request.url === '/outbound') {
      const reply = await fetch(`${peer}/peer`);
      response.end(JSON.stringify({ peer: reply.status }));
      return;
    }
    if (request.url === '/boom') throw new Error('boom happened');
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify(await loadOrder(request.url.split('/').pop())));
  } catch (error) {
    response.statusCode = 500;
    response.end(String(error.message));
  }
}

const server = createServer((request, response) => {
  void respond(request, response);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
process.stdout.write(`LISTEN ${server.address().port}\n`);
await untilToldToClose();
await new Promise((resolve) => server.close(resolve));
await shutdownObservability();
process.stdout.write('CLOSED\n');
