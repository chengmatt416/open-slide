import { randomUUID } from 'node:crypto';
import type { ViteDevServer } from 'vite';
import { WebSocketServer } from 'ws';
import { LIVE_TTL, LiveRoom, newRoom, planNotes } from '../../app/lib/live-room.ts';
import { validateMutationRequest } from '../../http/request-guard.ts';
import { type ApiContext, json, readBody, resolveSlideEntryPath } from './context.ts';

export function registerLiveRoutes(server: ViteDevServer, ctx: ApiContext) {
  const http = server.httpServer;
  if (!http) return;
  const rooms = new Map<string, LiveRoom>();
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 1500000 });
  server.middlewares.use('/api/live', async (req, res, next) => {
    if (req.method !== 'POST' || req.url !== '/') return next();
    const check = validateMutationRequest(req, { requireJsonBody: true });
    if (!check.ok) return json(res, check.status, { error: check.error });
    try {
      const body = (await readBody(req, 1200000)) as {
        slideId: string;
        title: string;
        mode: Parameters<typeof newRoom>[1];
        position: Parameters<typeof newRoom>[2];
        plan?: unknown;
        script?: unknown;
      };
      if (!resolveSlideEntryPath(ctx, body.slideId))
        return json(res, 404, { error: 'Unknown slide' });
      const data = newRoom(body.title, body.mode, body.position, body.plan, body.script);
      if (!data) return json(res, 400, { error: 'Invalid session' });
      const id = randomUUID();
      const notes = new Map<string, string>(
        planNotes(data, body.plan).map((note) => [`${note.key}:${note.page}`, note.text]),
      );
      const room = new LiveRoom(data, {
        save(value) {
          if (!value) {
            clearTimeout(expiry);
            rooms.delete(id);
          }
        },
        readNote: (key, page) => notes.get(`${key}:${page}`) ?? '',
        writeNote(key, page, text) {
          notes.set(`${key}:${page}`, text);
        },
      });
      const expiry = setTimeout(() => room.end(), LIVE_TTL);
      expiry.unref();
      rooms.set(id, room);
      res.setHeader('Cache-Control', 'no-store');
      return json(res, 200, { id, key: data.host, network: server.resolvedUrls?.network[0] });
    } catch {
      return json(res, 400, { error: 'Invalid session' });
    }
  });
  http.on('upgrade', (req, socket, head) => {
    const match = req.url?.match(/^\/api\/live\/([a-f\d-]{36})$/);
    if (!match) return;
    if (!validateMutationRequest(req).ok) return socket.destroy();
    const room = rooms.get(match[1]);
    sockets.handleUpgrade(req, socket, head, (ws) => {
      if (!room) return ws.close(4000);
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
