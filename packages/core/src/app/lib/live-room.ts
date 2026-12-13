export type LiveMode = 'qa' | 'both' | 'slides' | 'remote';
export const LIVE_MODES: readonly LiveMode[] = ['qa', 'both', 'slides', 'remote'];
export const showsSlides = (mode: LiveMode) => mode === 'both' || mode === 'slides';
export const showsQuestions = (mode: LiveMode) => mode === 'both' || mode === 'qa';

type Question = { id: string; text: string; answered: boolean; voters: string[] };
type Presenter = { name: string; key: string; priorities: Record<number, number> };

// A speaker from the editor's plan: who leads which pages, and their notes.
export type PresenterPlan = {
  name: string;
  priorities: Record<number, number>;
  notes: Record<number, string>;
};

export type LivePosition = {
  index: number;
  pageCount: number;
  stepIndex: number;
  stepCount: number;
  blackout: 'black' | 'white' | null;
};

export type LaserPoint = { x: number; y: number };

export type Navigation =
  | { type: 'prev' | 'next' }
  | { type: 'goto'; index: number }
  | { type: 'toggle-blackout'; mode: 'black' | 'white' };

export type RoomData = {
  host: string;
  title: string;
  mode: LiveMode;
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
  mode: LiveMode;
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
  leaders?: string[];
};

export type RoomAction =
  | { type: 'join'; client: string; key?: string }
  | { type: 'ask'; text: string }
  | { type: 'vote' | 'answer' | 'delete'; id: string }
  | { type: 'spotlight'; id: string | null }
  | { type: 'mode'; mode: LiveMode }
  | { type: 'position'; position: LivePosition }
  | { type: 'invite'; name: string }
  | { type: 'remove'; key: string }
  | { type: 'priority'; key: string; page: number; value: number }
  | { type: 'navigate'; command: Navigation; revision: number }
  | { type: 'note'; page: number; text: string }
  | { type: 'laser'; point: LaserPoint | null }
  | { type: 'end' };

export type RoomMessage =
  | LiveView
  | { type: 'command'; command: Navigation }
  | { type: 'note'; page: number; text: string }
  | { type: 'laser'; point: LaserPoint | null }
  | { type: 'error'; error: 'denied' | 'limit' | 'busy' };

export type Peer = {
  send(data: string | ArrayBuffer): void;
  close(code: number): void;
};

type Role = 'host' | 'presenter' | 'audience';
type Identity = {
  client: string;
  role: Role;
  key?: string;
  lastAsk?: number;
  lastLaser?: number;
};

export const LIVE_TTL = 12 * 60 * 60 * 1000;
export const QUESTION_MAX = 500;
export const NOTE_MAX = 4000;
export const NAME_MAX = 40;
export const PRIORITY_MAX = 99;
const MAX_QUESTIONS = 150;
const MAX_VOTES = 20000;
const MAX_PRESENTERS = 24;
const NOTES_BUDGET = 200000;
const ASK_INTERVAL_MS = 2000;
export const FRAME_MAX_BYTES = 1500000;
// Two remotes tapping at once would otherwise both apply to the page they saw.
const NAVIGATION_LOCK_MS = 800;
const LASER_INTERVAL_MS = 40;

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

function isLaserPoint(point: LaserPoint | null | undefined) {
  if (point === null) return true;
  return (
    !!point &&
    typeof point.x === 'number' &&
    typeof point.y === 'number' &&
    point.x >= 0 &&
    point.x <= 1 &&
    point.y >= 0 &&
    point.y <= 1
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

const isMode = (mode: unknown): mode is LiveMode => LIVE_MODES.includes(mode as LiveMode);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

export function normalizePlan(raw: unknown, pageCount: number): PresenterPlan[] {
  if (!Array.isArray(raw)) return [];
  const names = new Set<string>();
  const plan: PresenterPlan[] = [];
  let budget = NOTES_BUDGET;
  for (const item of raw) {
    if (plan.length >= MAX_PRESENTERS) break;
    if (!isRecord(item) || typeof item.name !== 'string') continue;
    const name = item.name.trim().slice(0, NAME_MAX);
    if (!name || names.has(name)) continue;
    names.add(name);
    const entry: PresenterPlan = { name, priorities: {}, notes: {} };
    for (const [page, value] of Object.entries(isRecord(item.priorities) ? item.priorities : {})) {
      const index = Number(page);
      if (/^\d+$/.test(page) && integer(index, pageCount) && integer(value, PRIORITY_MAX + 1))
        if (value > 0) entry.priorities[index] = value;
    }
    for (const [page, text] of Object.entries(isRecord(item.notes) ? item.notes : {})) {
      const index = Number(page);
      if (!/^\d+$/.test(page) || !integer(index, pageCount) || typeof text !== 'string') continue;
      const clipped = text.slice(0, NOTE_MAX);
      if (!clipped.trim() || clipped.length > budget) continue;
      budget -= clipped.length;
      entry.notes[index] = clipped;
    }
    plan.push(entry);
  }
  return plan;
}

export function newRoom(
  title: unknown,
  mode: unknown = 'qa',
  plan?: unknown,
  pageCount = 0,
): RoomData | null {
  if (typeof title !== 'string' || !isMode(mode)) return null;
  const presenters: Presenter[] = [];
  const notes: Record<string, string> = {};
  for (const entry of normalizePlan(plan, pageCount)) {
    const key = crypto.randomUUID();
    presenters.push({ name: entry.name, key, priorities: entry.priorities });
    for (const [page, text] of Object.entries(entry.notes)) notes[`${key}:${page}`] = text;
  }
  return {
    host: crypto.randomUUID(),
    title: title.slice(0, 160),
    mode,
    questions: [],
    revision: 0,
    presenters,
    notes,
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
  private frame?: ArrayBuffer;

  constructor(
    readonly data: RoomData,
    private onEnd: () => void = () => {},
  ) {}

  private get hostPeer() {
    for (const [peer, user] of this.peers) if (user.role === 'host') return peer;
    return undefined;
  }

  private devices() {
    const devices = new Map<string, number>();
    for (const user of this.peers.values())
      if (user.role === 'presenter' && user.key)
        devices.set(user.key, (devices.get(user.key) ?? 0) + 1);
    return devices;
  }

  // Speakers assigned to the page lead it, the highest priority first and
  // ties sharing. When none of them is connected any remote may take over, so
  // a lost phone can't strand the deck.
  private leaders(devices = this.devices()) {
    const page = this.data.position?.index ?? -1;
    const priority = (p: Presenter) => p.priorities[page] ?? 0;
    const online = this.data.presenters.filter((p) => devices.get(p.key));
    const assigned = online.filter((p) => priority(p) > 0);
    const candidates = assigned.length ? assigned : online;
    const highest = Math.max(0, ...candidates.map(priority));
    return candidates.filter((p) => priority(p) === highest);
  }

  private leads(user: Identity) {
    return user.role === 'presenter' && this.leaders().some((p) => p.key === user.key);
  }

  private publish() {
    const { title, mode, questions, spotlight, position, revision, presenters } = this.data;
    const connected = !!this.hostPeer;
    const devices = this.devices();
    const leaders = this.leaders(devices);
    let audience = 0;
    for (const user of this.peers.values()) if (user.role === 'audience') audience++;
    const remotes = [...devices.values()].reduce((sum, n) => sum + n, 0);
    for (const [peer, user] of this.peers) {
      const host = user.role === 'host';
      const presenter = user.role === 'presenter';
      const slides = this.seesSlides(user);
      send(peer, {
        type: 'view',
        title,
        mode,
        connected,
        audience,
        remotes,
        questions:
          host || showsQuestions(mode)
            ? questions.map(({ voters, ...q }) => ({
                ...q,
                votes: voters.length,
                voted: voters.includes(user.client),
              }))
            : [],
        spotlight: host || showsQuestions(mode) ? spotlight : undefined,
        revision: slides ? revision : 0,
        position: slides ? position : undefined,
        presenters: host
          ? presenters.map((p) => ({ ...p, devices: devices.get(p.key) ?? 0 }))
          : undefined,
        me: presenter ? presenters.find((p) => p.key === user.key)?.name : undefined,
        canControl: presenter
          ? connected && !!position && leaders.some((p) => p.key === user.key)
          : undefined,
        leaders: presenter ? leaders.map((p) => p.name) : undefined,
      });
    }
  }

  private seesSlides(user: Identity) {
    return user.role !== 'audience' || showsSlides(this.data.mode);
  }

  // A viewer joining mid-slide would otherwise see nothing until the picture
  // next changes.
  private replayFrame(peer: Peer) {
    const frame = this.frame;
    const user = this.peers.get(peer);
    if (!frame || !user || user.role === 'host' || !this.seesSlides(user)) return;
    if (this.data.position?.blackout) return;
    if (new DataView(frame).getUint32(0) !== this.data.revision) return;
    peer.send(frame);
  }

  private relayFrame(from: Peer, input: ArrayBuffer) {
    const data = this.data;
    if (this.peers.get(from)?.role !== 'host' || data.position?.blackout) return;
    if (input.byteLength < 7 || input.byteLength > FRAME_MAX_BYTES) return;
    // Four bytes of page revision, then a JPEG (which starts with FF D8).
    const header = new DataView(input);
    if (header.getUint32(0) !== data.revision || header.getUint16(4) !== 0xffd8) return;
    this.frame = input;
    for (const [peer, user] of this.peers)
      if (peer !== from && user.role !== 'host' && this.seesSlides(user)) peer.send(input);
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

  receive(peer: Peer, input: string | ArrayBuffer) {
    const data = this.data;
    if (this.ended || Date.now() >= data.expires) return this.end();
    if (typeof input !== 'string') return this.relayFrame(peer, input);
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
      this.replayFrame(peer);
      return;
    }
    const host = user.role === 'host';
    const denied = () => send(peer, { type: 'error', error: 'denied' });
    const limit = () => send(peer, { type: 'error', error: 'limit' });
    const page = data.position?.index;
    switch (action.type) {
      case 'ask': {
        if (!this.hostPeer || !showsQuestions(data.mode)) return denied();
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
        if (!this.hostPeer || !showsQuestions(data.mode) || !q || q.answered) return denied();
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
      case 'mode': {
        if (!host || !isMode(action.mode)) return denied();
        data.mode = action.mode;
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
        data.presenters.push({ name, key: crypto.randomUUID(), priorities: {} });
        break;
      }
      case 'priority': {
        const target = data.presenters.find((p) => p.key === action.key);
        if (!host || !target || !data.position) return denied();
        if (!integer(action.page, data.position.pageCount)) return denied();
        if (!integer(action.value, PRIORITY_MAX + 1)) return denied();
        if (action.value) target.priorities[action.page] = action.value;
        else delete target.priorities[action.page];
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
        if (!this.leads(user) || !projection || !data.position) return denied();
        if (action.revision !== data.revision) return denied();
        if (!isNavigation(action.command, data.position.pageCount)) return denied();
        if (Date.now() < this.lockedUntil) return send(peer, { type: 'error', error: 'busy' });
        this.lockedUntil = Date.now() + NAVIGATION_LOCK_MS;
        return send(projection, { type: 'command', command: action.command });
      }
      case 'laser': {
        if (!this.leads(user) || !this.hostPeer || !data.position) return;
        if (!isLaserPoint(action.point)) return;
        const now = Date.now();
        if (action.point && now - (user.lastLaser ?? 0) < LASER_INTERVAL_MS) return;
        user.lastLaser = now;
        for (const [other, identity] of this.peers)
          if (other !== peer && this.seesSlides(identity))
            send(other, { type: 'laser', point: action.point });
        return;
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
    if (action.type === 'mode') for (const other of this.peers.keys()) this.replayFrame(other);
    if (page !== data.position?.index) {
      for (const [other, identity] of this.peers)
        if (identity.role === 'presenter' && identity.key) this.sendNote(other, identity.key);
    }
  }
}
