import { describe, expect, it } from 'vitest';
import {
  LiveRoom,
  newRoom,
  normalizePlan,
  type Peer,
  planNotes,
  type RoomAction,
  type RoomMessage,
} from './live-room';

const position = { index: 0, pageCount: 3, stepIndex: 0, stepCount: 0, blackout: null };

function fixture() {
  const data = newRoom('Town hall', 'both', position);
  if (!data) throw new Error('Setup failed');
  const notes = new Map<string, string>();
  const room = new LiveRoom(data, {
    save(value) {
      if (!value) notes.clear();
    },
    writeNote(key, page, text) {
      notes.set(key + page, text);
    },
    readNote: (key, page) => notes.get(key + page) ?? '',
  });
  function join(key?: string, client = crypto.randomUUID()) {
    const messages: RoomMessage[] = [];
    const frames: ArrayBuffer[] = [];
    const closed: number[] = [];
    const peer: Peer = {
      send(value) {
        if (typeof value === 'string') messages.push(JSON.parse(value));
        else frames.push(value);
      },
      close(code) {
        closed.push(code);
      },
    };
    const send = (action: RoomAction) => room.receive(peer, JSON.stringify(action));
    send({ type: 'join', key, client });
    const view = () =>
      messages
        .slice()
        .reverse()
        .find((msg) => msg.type === 'view');
    return { send, view, peer, messages, frames, closed, client };
  }
  const host = join(data.host);
  const invite = (name: string) => {
    host.send({ type: 'invite', name });
    return data.presenters.at(-1)?.key;
  };
  return { room, data, host, join, invite };
}

describe('live sessions', () => {
  it('keeps private links and notes isolated across concurrent devices and reconnects', () => {
    const { host, join, invite, room, data } = fixture();
    const ada = invite('Ada');
    const first = join(ada);
    const second = join(ada);
    const bob = join(invite('Bob'));
    const publicViewer = join();
    first.send({ type: 'note', page: 0, text: 'private' });
    expect(second.messages.at(-1)).toMatchObject({ type: 'note', text: 'private' });
    expect(join(ada).messages.at(-1)).toMatchObject({ type: 'note', text: 'private' });
    expect(JSON.stringify([host.messages, bob.messages, publicViewer.messages])).not.toContain(
      'private',
    );
    expect(JSON.stringify(publicViewer.messages)).not.toContain(ada ?? '');
    expect(JSON.stringify(bob.messages)).not.toContain(data.host);
    expect(host.view()).toMatchObject({ remotes: 4, audience: 1 });
    publicViewer.send({ type: 'end' });
    expect(publicViewer.messages.at(-1)).toMatchObject({ error: 'denied' });
    host.send({ type: 'remove', key: ada ?? '' });
    expect(first.closed).toEqual([4003]);
    expect(join(ada).closed).toEqual([4003]);
    expect(room.peers.size).toBe(3);
    host.send({ type: 'end' });
    expect(room.peers.size).toBe(0);
    expect(publicViewer.closed).toEqual([4000]);
  });
  it('arbitrates navigation per page, rejects stale or simultaneous commands and yields on disconnect', () => {
    const { host, join, invite, room } = fixture();
    const a = invite('A') ?? '';
    const b = invite('B') ?? '';
    const alice = join(a);
    const bob = join(b);
    const audience = join();
    const next = { type: 'navigate', command: { type: 'next' }, revision: 0 } as const;
    expect(alice.view()?.canControl).toBe(true);
    expect(bob.view()?.canControl).toBe(true);
    host.send({ type: 'priority', key: a, page: 0, value: 10 });
    host.send({ type: 'priority', key: b, page: 1, value: 8 });
    expect(bob.view()?.canControl).toBe(false);
    bob.send(next);
    audience.send(next);
    alice.send(next);
    alice.send(next);
    expect(host.messages.filter((m) => m.type === 'command')).toHaveLength(1);
    host.send({ type: 'position', position: { ...position, index: 1 } });
    expect(bob.view()?.canControl).toBe(true);
    expect(alice.view()?.canControl).toBe(false);
    bob.send(next);
    expect(bob.messages.at(-1)).toMatchObject({ error: 'denied' });
    room.disconnect(bob.peer);
    expect(alice.view()?.canControl).toBe(true);
    alice.send({ ...next, revision: 1 });
    expect(host.messages.filter((m) => m.type === 'command')).toHaveLength(2);
  });
  it('enforces audience modes, voting, moderation, blackout and frame ownership on the server', () => {
    const { host, room, join, invite } = fixture();
    const guest = join();
    const remote = join(invite('A'));
    guest.send({ type: 'ask', text: ' First? ' });
    const id = guest.view()?.questions[0].id ?? '';
    guest.send({ type: 'vote', id });
    expect(join(undefined, guest.client).view()?.questions[0]).toEqual({
      id,
      votes: 1,
      voted: true,
      text: 'First?',
      answered: false,
    });
    guest.send({ type: 'answer', id });
    expect(guest.view()?.questions[0].answered).toBe(false);
    host.send({ type: 'answer', id });
    expect(guest.view()?.questions[0].answered).toBe(true);
    const jpeg = new Uint8Array([0, 0, 0, 0, 255, 216, 255]);
    room.receive(guest.peer, jpeg.buffer);
    expect(remote.frames).toHaveLength(0);
    host.send({ type: 'mode', mode: 'qa' });
    room.receive(host.peer, jpeg.buffer);
    expect(guest.frames).toHaveLength(0);
    expect(guest.view()?.position).toBeUndefined();
    expect(remote.frames).toHaveLength(1);
    host.send({ type: 'mode', mode: 'slides' });
    expect(guest.view()?.questions).toEqual([]);
    expect(guest.frames).toHaveLength(1);
    room.receive(host.peer, jpeg.buffer);
    expect(guest.frames).toHaveLength(2);
    guest.send({ type: 'ask', text: 'Another?' });
    expect(guest.messages.at(-1)).toMatchObject({ error: 'denied' });
    host.send({ type: 'position', position: { ...position, blackout: 'black' } });
    jpeg[3] = 1;
    room.receive(host.peer, jpeg.buffer);
    expect(guest.frames).toHaveLength(2);
    host.send({ type: 'delete', id });
    expect(host.view()?.questions).toEqual([]);
  });
  it('lets only the speakers assigned to a page lead it, shares ties and falls back when none are online', () => {
    const { host, join, invite } = fixture();
    const a = invite('Ada') ?? '';
    const b = invite('Bob') ?? '';
    const c = invite('Cy') ?? '';
    const ada = join(a);
    const bob = join(b);
    const cy = join(c);
    const lead = (peer: { view: () => RoomMessage | undefined }) =>
      (peer.view() as { canControl?: boolean } | undefined)?.canControl;
    expect([lead(ada), lead(bob), lead(cy)]).toEqual([true, true, true]);
    host.send({ type: 'priority', key: a, page: 0, value: 4 });
    host.send({ type: 'priority', key: b, page: 0, value: 4 });
    expect([lead(ada), lead(bob), lead(cy)]).toEqual([true, true, false]);
    host.send({ type: 'priority', key: b, page: 0, value: 9 });
    expect([lead(ada), lead(bob), lead(cy)]).toEqual([false, true, false]);
    bob.send({ type: 'navigate', command: { type: 'next' }, revision: 0 });
    expect(host.messages.filter((m) => m.type === 'command')).toHaveLength(1);
    cy.send({ type: 'navigate', command: { type: 'next' }, revision: 0 });
    expect(cy.messages.at(-1)).toMatchObject({ error: 'denied' });
    host.send({ type: 'remove', key: b });
    host.send({ type: 'remove', key: c });
    expect(lead(ada)).toBe(true);
  });
  it('puts a question on the presenting screen and clears it when it is answered or deleted', () => {
    const { host, join } = fixture();
    const guest = join();
    guest.send({ type: 'ask', text: 'Why now?' });
    guest.send({ type: 'ask', text: 'Second?' });
    const [second, first] = host.view()?.questions.map((q) => q.id) ?? [];
    guest.send({ type: 'spotlight', id: first });
    expect(guest.messages.at(-1)).toMatchObject({ error: 'denied' });
    host.send({ type: 'spotlight', id: first });
    expect(guest.view()?.spotlight).toBe(first);
    host.send({ type: 'spotlight', id: 'missing' });
    expect(host.messages.at(-1)).toMatchObject({ error: 'denied' });
    host.send({ type: 'answer', id: first });
    expect(host.view()?.spotlight).toBeUndefined();
    host.send({ type: 'spotlight', id: second });
    host.send({ type: 'delete', id: second });
    expect(guest.view()?.spotlight).toBeUndefined();
    host.send({ type: 'spotlight', id: null });
    expect(host.messages.at(-1)).not.toMatchObject({ error: 'denied' });
  });
  it('lets presenters run questions and the projected QR from their phones', () => {
    const { host, join, invite } = fixture();
    const guest = join();
    const ada = join(invite('Ada'));
    guest.send({ type: 'ask', text: 'Roadmap?' });
    const id = ada.view()?.questions[0].id ?? '';
    ada.send({ type: 'spotlight', id });
    expect(host.view()?.spotlight).toBe(id);
    ada.send({ type: 'answer', id });
    expect(guest.view()?.questions[0].answered).toBe(true);
    expect(host.view()?.spotlight).toBeUndefined();
    ada.send({ type: 'qr', visible: true });
    expect(host.view()?.qr).toBe(true);
    expect(ada.view()?.qr).toBe(true);
    expect(guest.view()?.qr).toBeUndefined();
    guest.send({ type: 'qr', visible: false });
    expect(guest.messages.at(-1)).toMatchObject({ error: 'denied' });
    guest.send({ type: 'delete', id });
    expect(guest.messages.at(-1)).toMatchObject({ error: 'denied' });
    host.send({ type: 'mode', mode: 'remote' });
    expect(host.view()?.qr).toBe(false);
    ada.send({ type: 'qr', visible: true });
    expect(host.view()?.qr).toBe(false);
    ada.send({ type: 'delete', id });
    expect(host.view()?.questions).toEqual([]);
  });
  it('gives presenters the deck notes for the page on screen and the next one', () => {
    const data = newRoom('Deck', 'both', position, [], ['Open warmly', '', 'Thank them']);
    expect(data?.script).toEqual(['Open warmly', '', 'Thank them']);
    expect(newRoom('Deck', 'both', position, [], ['', '', ''])?.script).toBeUndefined();
    const { host, join, invite } = fixture();
    host.send({ type: 'script', script: ['Hello', 'Middle', 'Close'] });
    const ada = join(invite('Ada'));
    const guest = join();
    expect(ada.view()).toMatchObject({ script: 'Hello', nextScript: 'Middle' });
    expect(ada.view()?.started).toEqual(expect.any(Number));
    expect(JSON.stringify(guest.messages)).not.toContain('Hello');
    host.send({ type: 'position', position: { ...position, index: 2 } });
    expect(ada.view()).toMatchObject({ script: 'Close' });
    expect(ada.view()?.nextScript).toBeUndefined();
    ada.send({ type: 'script', script: ['Hijack'] });
    expect(ada.messages.at(-1)).toMatchObject({ error: 'denied' });
    host.send({ type: 'script', script: ['x'.repeat(5000), 'y', 'z'.repeat(20000)] });
    expect(host.closed).toEqual([]);
    expect(ada.view()?.script).toHaveLength(4000);
  });
  it('relays a laser only from the presenter in control, throttled and bounded to the slide', () => {
    const { host, join, invite, room } = fixture();
    const a = invite('A') ?? '';
    const b = invite('B') ?? '';
    const alice = join(a);
    const bob = join(b);
    const guest = join();
    const lasers = (peer: { messages: RoomMessage[] }) =>
      peer.messages.filter((m) => m.type === 'laser');
    host.send({ type: 'priority', key: a, page: 0, value: 5 });
    bob.send({ type: 'laser', point: { x: 0.5, y: 0.5 } });
    guest.send({ type: 'laser', point: { x: 0.5, y: 0.5 } });
    expect(lasers(host)).toHaveLength(0);
    alice.send({ type: 'laser', point: { x: 0.25, y: 0.75 } });
    alice.send({ type: 'laser', point: { x: 0.3, y: 0.75 } });
    expect(lasers(host)).toEqual([{ type: 'laser', point: { x: 0.25, y: 0.75 } }]);
    expect(lasers(guest)).toHaveLength(1);
    expect(lasers(alice)).toHaveLength(0);
    alice.send({ type: 'laser', point: { x: 2, y: 0.5 } });
    alice.send({ type: 'laser', point: null });
    expect(lasers(host).at(-1)).toEqual({ type: 'laser', point: null });
    expect(alice.messages.some((m) => m.type === 'error')).toBe(false);
    const seen = lasers(guest).length;
    host.send({ type: 'mode', mode: 'qa' });
    const identity = room.peers.get(alice.peer);
    if (identity) identity.lastLaser = 0;
    alice.send({ type: 'laser', point: { x: 0.1, y: 0.1 } });
    expect(lasers(guest)).toHaveLength(seen);
    expect(lasers(host).at(-1)).toEqual({ type: 'laser', point: { x: 0.1, y: 0.1 } });
  });
  it('replays the latest matching frame to people who join or become entitled to slides', () => {
    const { host, join, room } = fixture();
    const jpeg = new Uint8Array([0, 0, 0, 0, 255, 216, 255]);
    room.receive(host.peer, jpeg.buffer);
    expect(join().frames).toHaveLength(1);
    host.send({ type: 'mode', mode: 'qa' });
    const reader = join();
    expect(reader.frames).toHaveLength(0);
    host.send({ type: 'mode', mode: 'both' });
    expect(reader.frames).toHaveLength(1);
    host.send({ type: 'position', position: { ...position, index: 1 } });
    expect(join().frames).toHaveLength(0);
  });
  it('seeds presenters, priorities and private notes from a plan made before the session', () => {
    const plan = [
      {
        name: ' Ada ',
        priorities: { '0': 9, '2': 3, '7': 4, x: 1, '1': 0 },
        notes: { '0': 'Open warmly', '9': 'out of range', '1': '   ' },
      },
      { name: 'Ada', priorities: { '0': 1 }, notes: {} },
      { name: 'Bob', priorities: { '1': 100 }, notes: { '1': 'Demo' } },
      'nope',
    ];
    expect(normalizePlan(plan, 3)).toEqual([
      { name: 'Ada', priorities: { 0: 9, 2: 3 }, notes: { 0: 'Open warmly' } },
      { name: 'Bob', priorities: {}, notes: { 1: 'Demo' } },
    ]);
    const data = newRoom('Plan', 'both', position, plan);
    expect(data?.presenters.map((p) => [p.name, p.priorities])).toEqual([
      ['Ada', { 0: 9, 2: 3 }],
      ['Bob', {}],
    ]);
    if (!data) throw new Error('Setup failed');
    const notes = planNotes(data, plan);
    expect(notes).toEqual([
      { key: data.presenters[0].key, page: 0, text: 'Open warmly' },
      { key: data.presenters[1].key, page: 1, text: 'Demo' },
    ]);
    const stored = new Map(notes.map((n) => [n.key + n.page, n.text]));
    const room = new LiveRoom(data, {
      save() {},
      writeNote() {},
      readNote: (key, page) => stored.get(key + page) ?? '',
    });
    const messages: RoomMessage[] = [];
    const peer: Peer = {
      send(value) {
        if (typeof value === 'string') messages.push(JSON.parse(value));
      },
      close() {},
    };
    room.receive(
      peer,
      JSON.stringify({ type: 'join', client: crypto.randomUUID(), key: data.presenters[0].key }),
    );
    expect(messages.at(-1)).toMatchObject({ type: 'note', page: 0, text: 'Open warmly' });
    expect(newRoom('x', 'both', position, 'not a plan')?.presenters).toEqual([]);
  });
});
