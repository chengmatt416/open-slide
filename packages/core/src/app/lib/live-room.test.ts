import { describe, expect, it, vi } from 'vitest';
import {
  CLOSE_ENDED,
  CLOSE_REJECTED,
  LiveRoom,
  type LiveView,
  newRoom,
  normalizePlan,
  type Peer,
  type RoomMessage,
} from './live-room';

function peer() {
  const messages: RoomMessage[] = [];
  const closed: number[] = [];
  const frames: ArrayBuffer[] = [];
  const p: Peer & {
    messages: RoomMessage[];
    frames: ArrayBuffer[];
    closed: number[];
    view(): LiveView;
  } = {
    messages,
    frames,
    closed,
    send: (data) =>
      typeof data === 'string' ? messages.push(JSON.parse(data)) : frames.push(data),
    close: (code) => closed.push(code),
    view: () => messages.filter((m): m is LiveView => m.type === 'view').at(-1) as LiveView,
  };
  return p;
}

const client = (n: number) => n.toString(16).padStart(32, '0');

function room() {
  const data = newRoom('Quarterly review', 'both');
  if (!data) throw new Error('room');
  const onEnd = vi.fn();
  const live = new LiveRoom(data, onEnd);
  const host = peer();
  live.receive(host, JSON.stringify({ type: 'join', client: client(1), key: data.host }));
  const join = (n: number) => {
    const p = peer();
    live.receive(p, JSON.stringify({ type: 'join', client: client(n) }));
    return p;
  };
  const act = (p: Peer, action: object) => live.receive(p, JSON.stringify(action));
  return { data, live, host, join, act, onEnd };
}

describe('LiveRoom', () => {
  it('lets the audience ask and upvote, and counts only audience members', () => {
    const { host, join, act } = room();
    const a = join(2);
    const b = join(3);
    act(a, { type: 'ask', text: '  What ships first?  ' });
    const [q] = b.view().questions;
    expect(q.text).toBe('What ships first?');
    act(b, { type: 'vote', id: q.id });
    expect(b.view().questions[0]).toMatchObject({ votes: 1, voted: true });
    expect(a.view().questions[0]).toMatchObject({ votes: 1, voted: false });
    act(b, { type: 'vote', id: q.id });
    expect(host.view()).toMatchObject({ audience: 2, connected: true });
    expect(host.view().questions[0].votes).toBe(0);
  });

  it('keeps moderation to the host', () => {
    const { host, join, act } = room();
    const a = join(2);
    act(a, { type: 'ask', text: 'Pricing?' });
    const id = a.view().questions[0].id;
    act(a, { type: 'delete', id });
    expect(a.messages.at(-1)).toEqual({ type: 'error', error: 'denied' });
    act(host, { type: 'answer', id });
    expect(a.view().questions[0].answered).toBe(true);
    act(a, { type: 'vote', id });
    expect(a.messages.at(-1)).toEqual({ type: 'error', error: 'denied' });
    act(host, { type: 'delete', id });
    expect(a.view().questions).toEqual([]);
  });

  it('rate-limits questions and pauses asking while the host is away', () => {
    const { live, host, join, act } = room();
    const a = join(2);
    act(a, { type: 'ask', text: 'one' });
    act(a, { type: 'ask', text: 'two' });
    expect(a.messages.at(-1)).toEqual({ type: 'error', error: 'limit' });
    live.disconnect(host);
    expect(a.view().connected).toBe(false);
    const b = join(3);
    act(b, { type: 'ask', text: 'anyone?' });
    expect(b.messages.at(-1)).toEqual({ type: 'error', error: 'denied' });
  });

  it('rejects bad joins and ends for everyone when the host ends it', () => {
    const { host, join, act, onEnd } = room();
    const intruder = peer();
    act(intruder, { type: 'join', client: client(9), key: 'guess' });
    expect(intruder.closed).toEqual([CLOSE_REJECTED]);
    const a = join(2);
    act(a, { type: 'end' });
    expect(onEnd).not.toHaveBeenCalled();
    act(host, { type: 'end' });
    expect(a.closed).toEqual([CLOSE_ENDED]);
    expect(onEnd).toHaveBeenCalledOnce();
  });

  it('puts one question on screen for the host until it is answered', () => {
    const { host, join, act } = room();
    const a = join(2);
    act(a, { type: 'ask', text: 'Shipping dates?' });
    const id = a.view().questions[0].id;
    act(a, { type: 'spotlight', id });
    expect(a.messages.at(-1)).toEqual({ type: 'error', error: 'denied' });
    act(host, { type: 'spotlight', id });
    expect(a.view().spotlight).toBe(id);
    act(host, { type: 'answer', id });
    expect(a.view().spotlight).toBeUndefined();
    act(host, { type: 'spotlight', id });
    expect(host.messages.at(-1)).toEqual({ type: 'error', error: 'denied' });
  });

  it('relays remote navigation to the host once per page change', () => {
    const { data, host, join, act } = room();
    const position = { index: 0, pageCount: 3, stepIndex: 0, stepCount: 0, blackout: null };
    act(host, { type: 'invite', name: 'Ada' });
    const key = host.view().presenters?.[0].key ?? '';
    const audience = join(2);
    const remote = peer();
    act(remote, { type: 'join', client: client(3), key });
    expect(remote.view()).toMatchObject({ me: 'Ada', canControl: false });
    act(remote, { type: 'navigate', revision: data.revision, command: { type: 'next' } });
    expect(remote.messages.at(-1)).toEqual({ type: 'error', error: 'denied' });

    act(host, { type: 'position', position });
    expect(remote.view()).toMatchObject({ canControl: true, position });
    expect(audience.view().position).toEqual(position);
    act(remote, { type: 'navigate', revision: data.revision, command: { type: 'next' } });
    expect(host.messages.at(-1)).toEqual({ type: 'command', command: { type: 'next' } });
    act(remote, { type: 'navigate', revision: data.revision, command: { type: 'next' } });
    expect(remote.messages.at(-1)).toEqual({ type: 'error', error: 'busy' });
    act(host, { type: 'position', position: { ...position, index: 1 } });
    act(remote, { type: 'navigate', revision: data.revision - 1, command: { type: 'next' } });
    expect(remote.messages.at(-1)).toEqual({ type: 'error', error: 'denied' });
    act(remote, { type: 'navigate', revision: data.revision, command: { type: 'goto', index: 9 } });
    expect(remote.messages.at(-1)).toEqual({ type: 'error', error: 'denied' });
    expect(host.view().remotes).toBe(1);
  });

  it('keeps notes private to one presenter link and follows the page', () => {
    const { host, act } = room();
    const position = { index: 0, pageCount: 3, stepIndex: 0, stepCount: 0, blackout: null };
    act(host, { type: 'position', position });
    act(host, { type: 'invite', name: 'Ada' });
    act(host, { type: 'invite', name: 'Bob' });
    const [ada, bob] = host.view().presenters ?? [];
    const phone = peer();
    const laptop = peer();
    const other = peer();
    act(phone, { type: 'join', client: client(4), key: ada.key });
    act(laptop, { type: 'join', client: client(5), key: ada.key });
    act(other, { type: 'join', client: client(6), key: bob.key });
    act(phone, { type: 'note', page: 1, text: 'Mention the pilot stores' });
    expect(laptop.messages.at(-1)).toEqual({
      type: 'note',
      page: 1,
      text: 'Mention the pilot stores',
    });
    act(host, { type: 'position', position: { ...position, index: 1 } });
    expect(phone.messages.at(-1)).toEqual({
      type: 'note',
      page: 1,
      text: 'Mention the pilot stores',
    });
    expect(other.messages.at(-1)).toEqual({ type: 'note', page: 1, text: '' });

    act(host, { type: 'remove', key: ada.key });
    expect(phone.closed).toEqual([CLOSE_ENDED]);
    expect(host.view().presenters?.map((p) => p.name)).toEqual(['Bob']);
    const again = peer();
    act(again, { type: 'join', client: client(7), key: ada.key });
    expect(again.closed).toEqual([CLOSE_REJECTED]);
  });

  it('relays the current slide picture only to viewers that may see slides', () => {
    const { data, host, join, act, live } = room();
    const position = { index: 0, pageCount: 3, stepIndex: 0, stepCount: 0, blackout: null };
    act(host, { type: 'position', position });
    const frame = (revision: number) => {
      const bytes = new Uint8Array(10);
      new DataView(bytes.buffer).setUint32(0, revision);
      bytes.set([0xff, 0xd8, 0xff], 4);
      return bytes.buffer;
    };
    const early = join(2);
    live.receive(host, frame(data.revision));
    expect(early.frames).toHaveLength(1);
    live.receive(host, frame(data.revision - 1));
    live.receive(early, frame(data.revision));
    expect(early.frames).toHaveLength(1);
    const late = join(3);
    expect(late.frames).toHaveLength(1);

    act(host, { type: 'mode', mode: 'qa' });
    live.receive(host, frame(data.revision));
    expect(early.frames).toHaveLength(1);
    expect(early.view().position).toBeUndefined();
    act(host, { type: 'mode', mode: 'remote' });
    act(early, { type: 'ask', text: 'Hello?' });
    expect(early.messages.at(-1)).toEqual({ type: 'error', error: 'denied' });
    expect(early.view().questions).toEqual([]);
  });

  it('passes a presenter laser to the projection and slide viewers only', () => {
    const { host, join, act } = room();
    act(host, {
      type: 'position',
      position: { index: 0, pageCount: 3, stepIndex: 0, stepCount: 0, blackout: null },
    });
    act(host, { type: 'invite', name: 'Ada' });
    const key = host.view().presenters?.[0].key ?? '';
    const remote = peer();
    act(remote, { type: 'join', client: client(3), key });
    const viewer = join(2);
    act(remote, { type: 'laser', point: { x: 0.25, y: 0.5 } });
    expect(host.messages.at(-1)).toEqual({ type: 'laser', point: { x: 0.25, y: 0.5 } });
    expect(viewer.messages.at(-1)).toEqual({ type: 'laser', point: { x: 0.25, y: 0.5 } });
    act(remote, { type: 'laser', point: { x: 0.3, y: 0.5 } });
    expect(host.messages.at(-1)).toEqual({ type: 'laser', point: { x: 0.25, y: 0.5 } });
    act(remote, { type: 'laser', point: null });
    expect(host.messages.at(-1)).toEqual({ type: 'laser', point: null });
    act(viewer, { type: 'laser', point: { x: 0.5, y: 0.5 } });
    act(remote, { type: 'laser', point: { x: 2, y: 0.5 } });
    expect(host.messages.at(-1)).toEqual({ type: 'laser', point: null });
    act(host, { type: 'mode', mode: 'qa' });
    act(remote, { type: 'laser', point: null });
    expect(viewer.messages.at(-1)?.type).toBe('view');
  });

  it('lets the highest-priority speaker on the page lead, falling back to anyone online', () => {
    const plan = [
      { name: 'Ada', priorities: { 0: 2, 1: 1 }, notes: { 0: 'Open with the stat' } },
      { name: 'Bob', priorities: { 0: 1, 1: 1 } },
    ];
    const data = newRoom('Review', 'remote', plan, 3);
    if (!data) throw new Error('room');
    const live = new LiveRoom(data);
    const act = (p: Peer, action: object) => live.receive(p, JSON.stringify(action));
    const host = peer();
    act(host, { type: 'join', client: client(1), key: data.host });
    const position = { index: 0, pageCount: 3, stepIndex: 0, stepCount: 0, blackout: null };
    act(host, { type: 'position', position });
    const [ada, bob] = data.presenters;
    const bobPhone = peer();
    act(bobPhone, { type: 'join', client: client(2), key: bob.key });
    expect(bobPhone.view()).toMatchObject({ canControl: true, leaders: ['Bob'] });
    const adaPhone = peer();
    act(adaPhone, { type: 'join', client: client(3), key: ada.key });
    expect(adaPhone.messages).toContainEqual({ type: 'note', page: 0, text: 'Open with the stat' });
    expect(bobPhone.view()).toMatchObject({ canControl: false, leaders: ['Ada'] });
    act(bobPhone, { type: 'navigate', revision: data.revision, command: { type: 'next' } });
    expect(bobPhone.messages.at(-1)).toEqual({ type: 'error', error: 'denied' });

    act(host, { type: 'position', position: { ...position, index: 1 } });
    expect(bobPhone.view().leaders).toEqual(['Ada', 'Bob']);
    act(host, { type: 'position', position: { ...position, index: 2 } });
    expect(bobPhone.view().canControl).toBe(true);
    act(host, { type: 'priority', key: bob.key, page: 2, value: 5 });
    expect(adaPhone.view()).toMatchObject({ canControl: false, leaders: ['Bob'] });
  });

  it('cleans up an untrusted plan', () => {
    const plan = normalizePlan(
      [
        { name: ' Ada ', priorities: { 0: 3, 7: 2, x: 1, 1: 0 }, notes: { 1: 'ok', 9: 'gone' } },
        { name: 'Ada', priorities: {} },
        { name: '', priorities: {} },
        'nope',
      ],
      3,
    );
    expect(plan).toEqual([{ name: 'Ada', priorities: { 0: 3 }, notes: { 1: 'ok' } }]);
  });
});
