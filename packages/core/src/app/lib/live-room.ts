type Question = { id: string; text: string; answered: boolean; voters: string[] };
type Presenter = { name: string; key: string };

export type LivePosition = {
  index: number;
  pageCount: number;
  stepIndex: number;
  stepCount: number;
  blackout: 'black' | 'white' | null;
};

export type Navigation =
  | { type: 'prev' | 'next' }
  | { type: 'goto'; index: number }
  | { type: 'toggle-blackout'; mode: 'black' | 'white' };

export type RoomData = {
  host: string;
  title: string;
  questions: Question[];
  spotlight?: string;
  position?: LivePosition;
  revision: number;
  presenters: Presenter[];
  notes: Record<string, string>;
  expires: number;
};

export type QuestionView = Omit<Question, 'voters'> & { votes: number; voted: boolean };

export type LiveView = {
  type: 'view';
  title: string;
  connected: boolean;
  audience: number;
  remotes: number;
  questions: QuestionView[];
  spotlight?: string;
  revision: number;
  position?: LivePosition;
  presenters?: Array<Presenter & { devices: number }>;
  me?: string;
  canControl?: boolean;
};

export type RoomAction =
  | { type: 'join'; client: string; key?: string }
  | { type: 'ask'; text: string }
  | { type: 'vote' | 'answer' | 'delete'; id: string }
  | { type: 'spotlight'; id: string | null }
  | { type: 'position'; position: LivePosition }
  | { type: 'invite'; name: string }
  | { type: 'remove'; key: string }
  | { type: 'navigate'; command: Navigation; revision: number }
  | { type: 'note'; page: number; text: string }
  | { type: 'end' };

export type RoomMessage =
  | LiveView
  | { type: 'command'; command: Navigation }
  | { type: 'note'; page: number; text: string }
  | { type: 'error'; error: 'denied' | 'limit' | 'busy' };

export type Peer = {
  send(data: string): void;
  close(code: number): void;
};

type Role = 'host' | 'presenter' | 'audience';
type Identity = { client: string; role: Role; key?: string; lastAsk?: number };

export const LIVE_TTL = 12 * 60 * 60 * 1000;
export const QUESTION_MAX = 500;
export const NOTE_MAX = 4000;
export const NAME_MAX = 40;
const MAX_QUESTIONS = 150;
const MAX_VOTES = 20000;
const MAX_PRESENTERS = 24;
const NOTES_BUDGET = 200000;
const ASK_INTERVAL_MS = 2000;
// Two remotes tapping at once would otherwise both apply to the page they saw.
const NAVIGATION_LOCK_MS = 800;

// Close codes the client acts on: ENDED stops reconnecting, REJECTED means the
// link or message was not valid for this room.
export const CLOSE_ENDED = 4000;
export const CLOSE_REJECTED = 4003;

export const pageIndexes = (count: number) => Array.from({ length: count }, (_, i) => i);

function integer(value: unknown, max: number): value is number {
  return Number.isInteger(value) && (value as number) >= 0 && (value as number) < max;
}

function isPosition(p: LivePosition | undefined): p is LivePosition {
  return (
    !!p &&
    typeof p === 'object' &&
    integer(p.pageCount, 10001) &&
    integer(p.index, p.pageCount) &&
    integer(p.stepCount, 10001) &&
    integer(p.stepIndex, p.stepCount + 1) &&
    (p.blackout === null || p.blackout === 'white' || p.blackout === 'black')
  );
}

function isNavigation(command: Navigation | undefined, pageCount: number) {
  if (!command || typeof command !== 'object') return false;
  if (command.type === 'prev' || command.type === 'next') return true;
  if (command.type === 'goto') return integer(command.index, pageCount);
  return (
    command.type === 'toggle-blackout' && (command.mode === 'black' || command.mode === 'white')
  );
}

export function newRoom(title: unknown): RoomData | null {
  if (typeof title !== 'string') return null;
  return {
    host: crypto.randomUUID(),
    title: title.slice(0, 160),
    questions: [],
    revision: 0,
    presenters: [],
    notes: {},
    expires: Date.now() + LIVE_TTL,
  };
}

function send(peer: Peer, message: RoomMessage) {
  peer.send(JSON.stringify(message));
}

export class LiveRoom {
  readonly peers = new Map<Peer, Identity>();
  private ended = false;
  private lockedUntil = 0;

  constructor(
    readonly data: RoomData,
    private onEnd: () => void = () => {},
  ) {}

  private get hostPeer() {
    for (const [peer, user] of this.peers) if (user.role === 'host') return peer;
    return undefined;
  }

  private publish() {
    const { title, questions, spotlight, position, revision, presenters } = this.data;
    const connected = !!this.hostPeer;
    const devices = new Map<string, number>();
    let audience = 0;
    for (const user of this.peers.values()) {
      if (user.role === 'audience') audience++;
      else if (user.role === 'presenter' && user.key)
        devices.set(user.key, (devices.get(user.key) ?? 0) + 1);
    }
    const remotes = [...devices.values()].reduce((sum, n) => sum + n, 0);
    for (const [peer, user] of this.peers) {
      const host = user.role === 'host';
      const presenter = user.role === 'presenter';
      send(peer, {
        type: 'view',
        title,
        connected,
        audience,
        remotes,
        questions: questions.map(({ voters, ...q }) => ({
          ...q,
          votes: voters.length,
          voted: voters.includes(user.client),
        })),
        spotlight,
        revision,
        position: host || presenter ? position : undefined,
        presenters: host
          ? presenters.map((p) => ({ ...p, devices: devices.get(p.key) ?? 0 }))
          : undefined,
        me: presenter ? presenters.find((p) => p.key === user.key)?.name : undefined,
        canControl: presenter ? connected && !!position : undefined,
      });
    }
  }

  private sendNote(peer: Peer, key: string) {
    const page = this.data.position?.index;
    if (page === undefined) return;
    send(peer, { type: 'note', page, text: this.data.notes[`${key}:${page}`] ?? '' });
  }

  private notesSize(except: string) {
    let size = 0;
    for (const [id, text] of Object.entries(this.data.notes))
      if (id !== except) size += text.length;
    return size;
  }

  disconnect(peer: Peer) {
    if (this.peers.delete(peer)) this.publish();
  }

  end() {
    if (this.ended) return;
    this.ended = true;
    for (const peer of this.peers.keys()) peer.close(CLOSE_ENDED);
    this.peers.clear();
    this.onEnd();
  }

  receive(peer: Peer, input: string) {
    const data = this.data;
    if (this.ended || Date.now() >= data.expires) return this.end();
    if (input.length > 16000) return peer.close(CLOSE_REJECTED);
    let action: RoomAction;
    try {
      action = JSON.parse(input);
    } catch {
      return peer.close(CLOSE_REJECTED);
    }
    if (!action || typeof action !== 'object') return peer.close(CLOSE_REJECTED);
    const user = this.peers.get(peer);
    if (!user) {
      if (
        action.type !== 'join' ||
        typeof action.client !== 'string' ||
        !/^[\da-f-]{32,36}$/i.test(action.client)
      )
        return peer.close(CLOSE_REJECTED);
      const { key, client } = action;
      let role: Role = 'audience';
      if (key !== undefined) {
        if (key === data.host) role = 'host';
        else if (data.presenters.some((p) => p.key === key)) role = 'presenter';
        else return peer.close(CLOSE_REJECTED);
      }
      // A reload of the host window replaces its previous connection.
      if (role === 'host') {
        const previous = this.hostPeer;
        if (previous) {
          this.peers.delete(previous);
          previous.close(CLOSE_REJECTED);
        }
      }
      this.peers.set(peer, { client, role, key: role === 'audience' ? undefined : key });
      this.publish();
      if (role === 'presenter' && key) this.sendNote(peer, key);
      return;
    }
    const host = user.role === 'host';
    const denied = () => send(peer, { type: 'error', error: 'denied' });
    const limit = () => send(peer, { type: 'error', error: 'limit' });
    const page = data.position?.index;
    switch (action.type) {
      case 'ask': {
        if (!this.hostPeer) return denied();
        const text = typeof action.text === 'string' ? action.text.trim() : '';
        if (!text || text.length > QUESTION_MAX) return denied();
        const now = Date.now();
        if (data.questions.length >= MAX_QUESTIONS || now - (user.lastAsk ?? 0) < ASK_INTERVAL_MS)
          return limit();
        user.lastAsk = now;
        data.questions.unshift({ id: crypto.randomUUID(), text, answered: false, voters: [] });
        break;
      }
      case 'vote': {
        const q = data.questions.find((item) => item.id === action.id);
        if (!this.hostPeer || !q || q.answered) return denied();
        const i = q.voters.indexOf(user.client);
        if (i !== -1) q.voters.splice(i, 1);
        else {
          if (data.questions.reduce((sum, item) => sum + item.voters.length, 0) >= MAX_VOTES)
            return limit();
          q.voters.push(user.client);
        }
        break;
      }
      case 'answer':
      case 'delete': {
        const q = data.questions.find((item) => item.id === action.id);
        if (!host || !q) return denied();
        if (action.type === 'delete') data.questions = data.questions.filter((item) => item !== q);
        else q.answered = !q.answered;
        if (data.spotlight === q.id && (action.type === 'delete' || q.answered))
          data.spotlight = undefined;
        break;
      }
      case 'spotlight': {
        if (!host) return denied();
        if (action.id === null) data.spotlight = undefined;
        else if (data.questions.some((item) => item.id === action.id && !item.answered))
          data.spotlight = action.id;
        else return denied();
        break;
      }
      case 'position': {
        if (!host || !isPosition(action.position)) return denied();
        data.position = action.position;
        data.revision++;
        this.lockedUntil = 0;
        break;
      }
      case 'invite': {
        const name = typeof action.name === 'string' ? action.name.trim() : '';
        if (!host || !name || name.length > NAME_MAX) return denied();
        if (data.presenters.some((p) => p.name === name)) return denied();
        if (data.presenters.length >= MAX_PRESENTERS) return limit();
        data.presenters.push({ name, key: crypto.randomUUID() });
        break;
      }
      case 'remove': {
        if (!host) return denied();
        data.presenters = data.presenters.filter((p) => p.key !== action.key);
        for (const id of Object.keys(data.notes))
          if (id.startsWith(`${action.key}:`)) delete data.notes[id];
        for (const [other, identity] of this.peers)
          if (identity.role === 'presenter' && identity.key === action.key) {
            this.peers.delete(other);
            other.close(CLOSE_ENDED);
          }
        break;
      }
      case 'navigate': {
        const projection = this.hostPeer;
        if (user.role !== 'presenter' || !projection || !data.position) return denied();
        if (action.revision !== data.revision) return denied();
        if (!isNavigation(action.command, data.position.pageCount)) return denied();
        if (Date.now() < this.lockedUntil) return send(peer, { type: 'error', error: 'busy' });
        this.lockedUntil = Date.now() + NAVIGATION_LOCK_MS;
        return send(projection, { type: 'command', command: action.command });
      }
      case 'note': {
        const key = user.key;
        if (user.role !== 'presenter' || !key || !data.position) return denied();
        if (!integer(action.page, data.position.pageCount)) return denied();
        if (typeof action.text !== 'string' || action.text.length > NOTE_MAX) return denied();
        const id = `${key}:${action.page}`;
        if (this.notesSize(id) + action.text.length > NOTES_BUDGET) return limit();
        if (action.text) data.notes[id] = action.text;
        else delete data.notes[id];
        for (const [other, identity] of this.peers)
          if (other !== peer && identity.key === key)
            send(other, { type: 'note', page: action.page, text: action.text });
        return;
      }
      case 'end':
        if (!host) return denied();
        return this.end();
      default:
        return denied();
    }
    this.publish();
    if (page !== data.position?.index) {
      for (const [other, identity] of this.peers)
        if (identity.role === 'presenter' && identity.key) this.sendNote(other, identity.key);
    }
  }
}
