import { CLOSE_ENDED, newRoom, type RoomData } from '@open-slide/core/hosting';

type LiveView = { questions: { text: string }[]; audience: number };

import { describe, expect, it } from 'vitest';
import { LiveHost, type LiveSocket } from './live.ts';

type Listener = (event?: { data: string | ArrayBuffer }) => void;

function socket() {
  const listeners = new Map<string, Listener[]>();
  const sent: unknown[] = [];
  let closed: number | null = null;
  const ws = {
    accept() {},
    send(data: string | ArrayBuffer) {
      sent.push(typeof data === 'string' ? JSON.parse(data) : data);
    },
    close(code: number) {
      closed = code;
    },
    addEventListener(type: string, fn: Listener) {
      listeners.set(type, [...(listeners.get(type) ?? []), fn]);
    },
  };
  return {
    ws: ws as unknown as LiveSocket,
    sent,
    get closed() {
      return closed;
    },
    say(message: unknown) {
      for (const fn of listeners.get('message') ?? []) fn({ data: JSON.stringify(message) });
    },
    hangUp() {
      for (const fn of listeners.get('close') ?? []) fn();
    },
  };
}

function memoryStorage() {
  let stored: RoomData | undefined;
  return {
    get stored() {
      return stored;
    },
    load: async () => (stored ? structuredClone(stored) : undefined),
    save: async (data: RoomData) => {
      stored = structuredClone(data);
    },
    clear: async () => {
      stored = undefined;
    },
  };
}

const client = (n: number) => n.toString(16).padStart(32, '0');

const lastView = (sent: unknown[]) =>
  [...sent].reverse().find((m) => (m as { type?: string }).type === 'view') as LiveView;

describe('LiveHost', () => {
  it('runs a room: the audience asks, the host sees it, and a restart keeps the questions', async () => {
    const storage = memoryStorage();
    const host = new LiveHost(storage);
    const data = newRoom('Q3 review', 'qa', undefined, 3) as RoomData;
    await host.start(data);

    const presenter = socket();
    host.connect(presenter.ws);
    presenter.say({ type: 'join', client: client(1), key: data.host });
    const guest = socket();
    host.connect(guest.ws);
    guest.say({ type: 'join', client: client(2) });
    guest.say({ type: 'ask', text: 'Will the slides be shared?' });

    expect(lastView(presenter.sent).questions.map((q) => q.text)).toEqual([
      'Will the slides be shared?',
    ]);
    expect(lastView(presenter.sent).audience).toBe(1);

    await new Promise((resolve) => setTimeout(resolve, 1100));
    expect(storage.stored?.questions).toHaveLength(1);

    const restarted = new LiveHost(storage);
    await restarted.restore();
    const late = socket();
    restarted.connect(late.ws);
    late.say({ type: 'join', client: client(3) });
    expect(lastView(late.sent).questions).toHaveLength(1);

    guest.hangUp();
    host.end();
    expect(presenter.closed).toBe(CLOSE_ENDED);
    expect(storage.stored).toBeUndefined();
  });

  it('turns away sockets once the room has ended or expired', async () => {
    const storage = memoryStorage();
    await storage.save({
      ...(newRoom('Old', 'qa', undefined, 1) as RoomData),
      expires: Date.now() - 1,
    });
    const host = new LiveHost(storage);
    await host.restore();
    const guest = socket();
    host.connect(guest.ws);
    expect(guest.closed).toBe(CLOSE_ENDED);
    expect(storage.stored).toBeUndefined();
  });
});
