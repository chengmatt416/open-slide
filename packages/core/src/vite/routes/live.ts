import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import type { ViteDevServer } from 'vite';
import { WebSocketServer } from 'ws';
import {
  CLOSE_ENDED,
  FRAME_MAX_BYTES,
  LIVE_TTL,
  LiveRoom,
  newRoom,
} from '../../app/lib/live-room.ts';
import { validateMutationRequest } from '../../http/request-guard.ts';
import { type ApiContext, json, readBody, resolveSlideEntryPath } from './context.ts';

// POST /__live                 { slideId, title, mode, pageCount, plan? } → { id, key, network? }
// WS   /__live/<id>            room socket for the host (with its key) and the audience

const ROOM_PATH = /^\/__live\/([a-f\d-]{36})$/;

export function registerLiveRoutes(server: ViteDevServer, ctx: ApiContext) {
  const http = server.httpServer;
  if (!http) return;
  const rooms = new Map<string, LiveRoom>();
  const sockets = new WebSocketServer({ noServer: true, maxPayload: FRAME_MAX_BYTES });

  server.middlewares.use('/__live', async (req, res, next) => {
    if (req.method !== 'POST' || (req.url !== '/' && req.url !== '')) return next();
    const check = validateMutationRequest(req, { requireJsonBody: true });
    if (!check.ok) return json(res, check.status, { error: check.error });
    try {
      const body = (await readBody(req, 700000)) as {
        slideId?: unknown;
        title?: unknown;
        mode?: unknown;
        pageCount?: unknown;
        plan?: unknown;
      };
      const entry = typeof body.slideId === 'string' && resolveSlideEntryPath(ctx, body.slideId);
      if (!entry || !existsSync(entry)) return json(res, 404, { error: 'slide not found' });
      const pageCount =
        Number.isInteger(body.pageCount) && (body.pageCount as number) > 0
          ? Math.min(10000, body.pageCount as number)
          : 0;
      const data = newRoom(body.title, body.mode, body.plan, pageCount);
      if (!data) return json(res, 400, { error: 'invalid session' });
      const id = randomUUID();
      const room = new LiveRoom(data, () => {
        clearTimeout(expiry);
        rooms.delete(id);
      });
      const expiry = setTimeout(() => room.end(), LIVE_TTL);
      expiry.unref();
      rooms.set(id, room);
      res.setHeader('Cache-Control', 'no-store');
      return json(res, 200, { id, key: data.host, network: server.resolvedUrls?.network[0] });
    } catch {
      return json(res, 400, { error: 'invalid session' });
    }
  });

  http.on('upgrade', (req, socket, head) => {
    const match = req.url?.match(ROOM_PATH);
    if (!match) return;
    if (!validateMutationRequest(req).ok) return socket.destroy();
    const room = rooms.get(match[1]);
    sockets.handleUpgrade(req, socket, head, (ws) => {
      if (!room) return ws.close(CLOSE_ENDED);
      ws.binaryType = 'arraybuffer';
      ws.on('message', (data, binary) =>
        room.receive(ws, binary ? (data as ArrayBuffer) : data.toString()),
      );
      ws.on('close', () => room.disconnect(ws));
      ws.on('error', () => room.disconnect(ws));
    });
  });

  http.on('close', () => {
    for (const room of rooms.values()) room.end();
    sockets.close();
  });
}
