import { describe, expect, it, vi } from 'vitest';
import {
  CLOSE_ENDED,
  CLOSE_REJECTED,
  LiveRoom,
  type LiveView,
  newRoom,
  type Peer,
  type RoomMessage,
} from './live-room';

function peer() {
  const messages: RoomMessage[] = [];
  const closed: number[] = [];
  const p: Peer & { messages: RoomMessage[]; closed: number[]; view(): LiveView } = {
    messages,
    closed,
    send: (data) => messages.push(JSON.parse(data)),
    close: (code) => closed.push(code),
    view: () => messages.filter((m): m is LiveView => m.type === 'view').at(-1) as LiveView,
  };
  return p;
}

const client = (n: number) => n.toString(16).padStart(32, '0');

function room() {
  const data = newRoom('Quarterly review');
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
});
