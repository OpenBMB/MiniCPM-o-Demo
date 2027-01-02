import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer, type RawData } from 'ws';

export const SPEED_PROBE_PATH = '/speed-probe';
export const SPEED_PROBE_HEALTH_PATH = `${SPEED_PROBE_PATH}/health`;
const MAX_MESSAGE_BYTES = 4 * 1024;

export interface SpeedProbeServerHandle {
  close(): void;
}

export function handleSpeedProbeHttp(request: IncomingMessage, response: ServerResponse): boolean {
  const pathname = new URL(request.url || '/', 'http://localhost').pathname;
  if (request.method !== 'GET' && request.method !== 'HEAD') return false;
  if (pathname === SPEED_PROBE_HEALTH_PATH) {
    response.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    response.end(
      request.method === 'HEAD'
        ? undefined
        : JSON.stringify({ status: 'ok', service: 'speed-probe', protocol: 'speed-probe.v1' }),
    );
    return true;
  }
  if (pathname === SPEED_PROBE_PATH) {
    response.writeHead(426, {
      'Content-Type': 'text/plain; charset=utf-8',
    });
    response.end('websocket upgrade required');
    return true;
  }
  return false;
}

type UpgradeListener = (request: IncomingMessage, socket: Duplex, head: Buffer) => void;
type UpgradeHost = {
  on(event: 'upgrade', listener: UpgradeListener): unknown;
  off(event: 'upgrade', listener: UpgradeListener): unknown;
};

/**
 * Attach the independent, stateless network probe to an existing HTTP server.
 * Only `/speed-probe` upgrades are handled, so callers can keep their normal
 * HTTP routes and websocket proxies on the same public port.
 */
export function attachSpeedProbeServer(
  server: UpgradeHost,
  options: { closeUnknownUpgrades?: boolean; ignore?: (request: IncomingMessage) => boolean; additionalPaths?: string[] } = {},
): SpeedProbeServerHandle {
  const maxConnections = positiveInt(process.env.SPEED_PROBE_MAX_CONNECTIONS, 10_000);
  const maxPingsPerSecond = positiveInt(process.env.SPEED_PROBE_MAX_PINGS_PER_SECOND, 5);
  const connections = new Set<WebSocket>();
  const wss = new WebSocketServer({
    noServer: true,
    clientTracking: false,
    perMessageDeflate: false,
    maxPayload: MAX_MESSAGE_BYTES,
  });

  wss.on('connection', (socket) => {
    if (connections.size >= maxConnections) {
      socket.close(1013, 'probe busy');
      return;
    }
    connections.add(socket);
    let rateWindowStarted = Date.now();
    let messagesInWindow = 0;

    sendJson(socket, {
      type: 'probe.ready',
      protocol: 'speed-probe.v1',
      connection_id: randomUUID(),
      server_at_ms: Date.now(),
    });

    socket.on('message', (data, isBinary) => {
      if (isBinary || rawDataLength(data) > MAX_MESSAGE_BYTES) {
        socket.close(1003, 'JSON ping required');
        return;
      }
      const now = Date.now();
      if (now - rateWindowStarted >= 1_000) {
        rateWindowStarted = now;
        messagesInWindow = 0;
      }
      messagesInWindow += 1;
      if (messagesInWindow > maxPingsPerSecond) {
        socket.close(1008, 'probe rate limit');
        return;
      }

      let message: any;
      try {
        message = JSON.parse(data.toString());
      } catch {
        socket.close(1003, 'invalid JSON');
        return;
      }
      const sequence = Number(message?.seq);
      if (message?.type !== 'ping' || !Number.isSafeInteger(sequence)) {
        socket.close(1008, 'invalid probe ping');
        return;
      }
      sendJson(socket, { type: 'pong', seq: sequence, server_at: now });
    });

    socket.on('close', () => connections.delete(socket));
    socket.on('error', () => connections.delete(socket));
  });

  const onUpgrade: UpgradeListener = (request, socket, head) => {
    let pathname = '';
    try {
      pathname = new URL(request.url || '/', 'http://localhost').pathname;
    } catch {
      socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
      return;
    }
    if (pathname !== SPEED_PROBE_PATH) {
      if (options.closeUnknownUpgrades && !options.ignore?.(request) && !options.additionalPaths?.includes(pathname))
        socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
      return;
    }
    wss.handleUpgrade(request, socket, head, (websocket) => {
      wss.emit('connection', websocket, request);
    });
  };

  server.on('upgrade', onUpgrade);
  return {
    close() {
      server.off('upgrade', onUpgrade);
      for (const socket of connections) socket.terminate();
      connections.clear();
      wss.close();
    },
  };
}

function positiveInt(value: string | undefined, fallback: number) {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function sendJson(socket: WebSocket, value: unknown) {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(value));
}

function rawDataLength(data: RawData) {
  return Array.isArray(data)
    ? data.reduce((total, part) => total + part.byteLength, 0)
    : data.byteLength;
}
