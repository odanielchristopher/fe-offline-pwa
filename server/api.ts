/**
 * Demonstration API: json-server behind a small proxy that applies the
 * server-side idempotency recipe (src/shared/offline/docs/IDEMPOTENCY.md).
 *
 * json-server 1.0 accepts no middleware, so it runs as a child process on an
 * internal port and this proxy listens on API_PORT (default 3001), the port
 * the app uses. The internal port is any free one, or API_UPSTREAM_PORT.
 * API_DATABASE picks the data file (default database.json).
 */
import { spawn, type ChildProcess } from 'node:child_process';
import {
  createServer,
  request,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';

import { IdempotencyStore, type StoredResponse } from './idempotency-store.ts';

const PORT = Number(process.env.API_PORT ?? 3001);
const DATABASE = process.env.API_DATABASE ?? 'database.json';
const WRITES = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const KEY_HEADER = 'idempotency-key';
const REPLAY_HEADER = 'idempotent-replayed';
/** Body the app classifies as transient: another attempt is still running. */
const IN_PROGRESS = { error: 'idempotency-key-in-progress' };

const store = new IdempotencyStore();
let upstreamPort = 0;
let upstream: ChildProcess | undefined;

/** A port nobody listens on now, chosen by the operating system. */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, () => {
      const address = probe.address();
      probe.close(() =>
        typeof address === 'object' && address
          ? resolve(address.port)
          : reject(new Error('No free port')),
      );
    });
  });
}

function readBody(message: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    message.on('data', (chunk: Buffer) => chunks.push(chunk));
    message.on('end', () => resolve(Buffer.concat(chunks)));
    message.on('error', reject);
  });
}

function forward(
  incoming: IncomingMessage,
  body: Buffer,
): Promise<StoredResponse> {
  const headers: IncomingHttpHeaders = { ...incoming.headers };
  delete headers[KEY_HEADER];
  delete headers.host;
  return new Promise((resolve, reject) => {
    const outgoing = request(
      {
        host: '127.0.0.1',
        port: upstreamPort,
        method: incoming.method,
        path: incoming.url,
        headers,
      },
      async (response) => {
        const responseHeaders: Record<string, string> = {};
        for (const [name, value] of Object.entries(response.headers)) {
          if (value !== undefined && !name.startsWith('access-control-')) {
            responseHeaders[name] = Array.isArray(value)
              ? value.join(', ')
              : value;
          }
        }
        resolve({
          status: response.statusCode ?? 502,
          headers: responseHeaders,
          body: await readBody(response),
        });
      },
    );
    outgoing.on('error', reject);
    outgoing.end(body);
  });
}

function cors(incoming: IncomingMessage, response: ServerResponse): void {
  response.setHeader('access-control-allow-origin', '*');
  response.setHeader('access-control-expose-headers', REPLAY_HEADER);
  if (incoming.method === 'OPTIONS') {
    response.setHeader(
      'access-control-allow-methods',
      'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    );
    response.setHeader(
      'access-control-allow-headers',
      incoming.headers['access-control-request-headers'] ?? '*',
    );
  }
}

function send(
  response: ServerResponse,
  stored: StoredResponse,
  replayed = false,
): void {
  for (const [name, value] of Object.entries(stored.headers)) {
    if (name !== 'transfer-encoding') response.setHeader(name, value);
  }
  if (replayed) response.setHeader(REPLAY_HEADER, 'true');
  response.writeHead(stored.status).end(stored.body);
}

async function handle(
  incoming: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  cors(incoming, response);
  if (incoming.method === 'OPTIONS') {
    response.writeHead(204).end();
    return;
  }
  const body = await readBody(incoming);
  const key = incoming.headers[KEY_HEADER];
  if (!WRITES.has(incoming.method ?? '') || typeof key !== 'string') {
    send(response, await forward(incoming, body));
    return;
  }

  // Without authentication in the demo, the operation alone is the scope.
  const scope = `${incoming.method} ${incoming.url}`;
  const claim = store.claim(scope, key);
  if (claim.kind === 'replay') {
    send(response, claim.response, true);
    return;
  }
  if (claim.kind === 'running') {
    response
      .writeHead(409, { 'content-type': 'application/json' })
      .end(JSON.stringify(IN_PROGRESS));
    return;
  }
  let result: StoredResponse;
  try {
    result = await forward(incoming, body);
  } catch (error) {
    store.release(scope, key);
    throw error;
  }
  store.complete(scope, key, result);
  send(response, result);
}

const server = createServer((incoming, response) => {
  handle(incoming, response).catch(() => {
    if (!response.headersSent) response.writeHead(502);
    response.end();
  });
});
server.once('error', (error: NodeJS.ErrnoException) => {
  // eslint-disable-next-line no-console -- startup failure of a CLI script
  console.error(
    error.code === 'EADDRINUSE'
      ? `Port ${PORT} is already in use. Stop that process or set API_PORT ` +
          '(and VITE_API_URL to match).'
      : error,
  );
  process.exit(1);
});
server.listen(PORT, async () => {
  upstreamPort = Number(process.env.API_UPSTREAM_PORT ?? (await freePort()));
  upstream = spawn(
    'json-server',
    [DATABASE, '--port', String(upstreamPort), '--host', '127.0.0.1'],
    { stdio: 'inherit', shell: process.platform === 'win32' },
  );
  upstream.on('exit', (code) => {
    server.close();
    process.exitCode = code ?? 0;
  });
  // eslint-disable-next-line no-console -- startup line of a CLI script
  console.info(
    `API on http://localhost:${PORT} (json-server on ${upstreamPort})`,
  );
});

function stop(): void {
  server.close();
  upstream?.kill();
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
