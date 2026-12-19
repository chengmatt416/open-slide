export type LiveMode = 'qa' | 'both' | 'slides' | 'remote';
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

export type LaserPoint = { x: number; y: number };

type Presenter = {
  name: string;
  key: string;
  priorities: Record<number, number>;
};

export type PresenterPlan = {
  name: string;
  priorities: Record<number, number>;
  notes: Record<number, string>;
};

type Question = { id: string; text: string; answered: boolean; voters: string[] };
export type RoomData = {
  host: string;
  title: string;
  mode: LiveMode;
  position: LivePosition;
  revision: number;
  questions: Question[];
  spotlight?: string;
  presenters: Presenter[];
  expires: number;
  /** The deck's own speaker notes, by page. */
  script?: string[];
  /** Whether the projected screen shows the audience QR. */
  qr?: boolean;
  started?: number;
};

export type LiveView = {
  type: 'view';
  title: string;
  mode: LiveMode;
  connected: boolean;
  revision: number;
  position?: LivePosition;
  audience: number;
  remotes: number;
  questions: Array<Omit<Question, 'voters'> & { votes: number; voted: boolean }>;
  presenters?: Array<Presenter & { devices: number }>;
  spotlight?: string;
  me?: string;
  canControl?: boolean;
  leaders?: string[];
  /** For presenters: the deck's notes for the page on screen and the next one. */
  script?: string;
  nextScript?: string;
  qr?: boolean;
  started?: number;
};

export type RoomAction =
  | { type: 'join'; client: string; key?: string }
  | { type: 'mode'; mode: LiveMode }
  | { type: 'invite'; name: string }
  | { type: 'remove'; key: string }
  | { type: 'priority'; key: string; page: number; value: number }
  | { type: 'position'; position: LivePosition }
  | { type: 'ask'; text: string }
  | { type: 'vote' | 'answer' | 'delete'; id: string }
  | { type: 'navigate'; command: Navigation; revision: number }
  | { type: 'note'; page: number; text: string }
  | { type: 'spotlight'; id: string | null }
  | { type: 'laser'; point: LaserPoint | null }
  | { type: 'qr'; visible: boolean }
  | { type: 'script'; script: unknown }
  | { type: 'end' };

export type RoomMessage =
  | LiveView
  | { type: 'note'; page: number; text: string }
  | { type: 'command'; command: Navigation }
  | { type: 'laser'; point: LaserPoint | null }
  | { type: 'error'; error: 'denied' | 'limit' | 'busy' };

export type Identity = { key?: string; client: string; lastAsk?: number; lastLaser?: number };
export type Peer = {
  send(data: string | ArrayBuffer): void;
  close(code: number): void;
};

export interface LiveStorage {
  save(data: RoomData | null): void;
  readNote(key: string, page: number): string;
  writeNote(key: string, page: number, text: string): void;
}

export const LIVE_TTL = 12 * 60 * 60 * 1000;
export const pageIndexes = (count: number) => Array.from({ length: count }, (_, i) => i);
export const showsSlides = (mode: LiveMode) => mode === 'both' || mode === 'slides';
export const showsQuestions = (mode: LiveMode) => mode === 'both' || mode === 'qa';

function integer(value: number, max: number) {
  return Number.isInteger(value) && value >= 0 && value < max;
}
function isPosition(p: LivePosition) {
  return (
    p &&
    integer(p.pageCount, 10001) &&
    integer(p.index, p.pageCount) &&
    integer(p.stepCount, 10001) &&
    integer(p.stepIndex, p.stepCount + 1) &&
    (p.blackout === null || p.blackout === 'white' || p.blackout === 'black')
  );
}

const PLAN_MAX_PRESENTERS = 24;
const PLAN_NOTES_BUDGET = 200000;
export const PLAN_NOTE_MAX = 4000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function normalizePlan(raw: unknown, pageCount: number): PresenterPlan[] {
  if (!Array.isArray(raw)) return [];
  const names = new Set<string>();
  const plan: PresenterPlan[] = [];
  let budget = PLAN_NOTES_BUDGET;
  for (const item of raw) {
    if (plan.length >= PLAN_MAX_PRESENTERS) break;
    if (!isRecord(item) || typeof item.name !== 'string') continue;
    const name = item.name.trim().slice(0, 40);
    if (!name || names.has(name)) continue;
    names.add(name);
    const entry: PresenterPlan = { name, priorities: {}, notes: {} };
    for (const [page, value] of Object.entries(isRecord(item.priorities) ? item.priorities : {})) {
      if (
        /^\d+$/.test(page) &&
        integer(Number(page), pageCount) &&
        typeof value === 'number' &&
        value > 0 &&
        integer(value, 100)
      )
        entry.priorities[Number(page)] = value;
    }
    for (const [page, text] of Object.entries(isRecord(item.notes) ? item.notes : {})) {
      if (
        !/^\d+$/.test(page) ||
        !integer(Number(page), pageCount) ||
        typeof text !== 'string' ||
        !text.trim()
      )
        continue;
      const clipped = text.slice(0, PLAN_NOTE_MAX);
      if (clipped.length > budget) continue;
      budget -= clipped.length;
      entry.notes[Number(page)] = clipped;
    }
    plan.push(entry);
  }
  return plan;
}

const SCRIPT_BUDGET = 400000;

/** The deck's speaker notes, page by page, clipped to what a room keeps. */
export function normalizeScript(raw: unknown, pageCount: number): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  let budget = SCRIPT_BUDGET;
  const script: string[] = [];
  for (let i = 0; i < Math.min(raw.length, pageCount); i++) {
    const text = typeof raw[i] === 'string' ? (raw[i] as string).slice(0, PLAN_NOTE_MAX) : '';
    const kept = text.length <= budget ? text : '';
    budget -= kept.length;
    script.push(kept);
  }
  return script.some(Boolean) ? script : undefined;
}

export function newRoom(
  title: string,
  mode: LiveMode,
  position: LivePosition,
  plan?: unknown,
  script?: unknown,
): RoomData | null {
  if (
    typeof title !== 'string' ||
    !['qa', 'both', 'slides', 'remote'].includes(mode) ||
    !isPosition(position)
  )
    return null;
  const presenters = normalizePlan(plan, position.pageCount).map(({ name, priorities }) => ({
    name,
    key: crypto.randomUUID(),
    priorities,
  }));
  return {
    host: crypto.randomUUID(),
    title: title.slice(0, 160),
    mode,
    position,
    revision: 0,
    questions: [],
    presenters,
    expires: Date.now() + LIVE_TTL,
    script: normalizeScript(script, position.pageCount),
    qr: false,
    started: Date.now(),
  };
}

export function planNotes(
  data: RoomData,
  plan: unknown,
): Array<{ key: string; page: number; text: string }> {
  const keys = new Map(data.presenters.map((p) => [p.name, p.key]));
  const notes: Array<{ key: string; page: number; text: string }> = [];
  for (const entry of normalizePlan(plan, data.position.pageCount)) {
    const key = keys.get(entry.name);
    if (key)
      for (const [page, text] of Object.entries(entry.notes))
        notes.push({ key, page: Number(page), text });
  }
  return notes;
}

function send(peer: Peer, message: RoomMessage) {
  peer.send(JSON.stringify(message));
}

export class LiveRoom {
  readonly peers = new Map<Peer, Identity>();
  private pendingUntil = 0;
  private ended = false;
  private frame?: ArrayBuffer;
  constructor(
    readonly data: RoomData,
    private store: LiveStorage,
  ) {}

  private get host() {
    for (const [peer, user] of this.peers) if (user.key === this.data.host) return peer;
    return undefined;
  }

  private online() {
    const devices = new Map<string, number>();
    let audience = 0;
    let remotes = 0;
    for (const user of this.peers.values()) {
      if (!user.key) audience++;
      else if (user.key !== this.data.host) {
        devices.set(user.key, (devices.get(user.key) ?? 0) + 1);
        remotes++;
      }
    }
    const presenters = this.data.presenters.map((p) => ({
      ...p,
      devices: devices.get(p.key) ?? 0,
    }));
    const priority = (p: Presenter) => p.priorities[this.data.position.index] ?? 0;
    const online = presenters.filter((p) => p.devices);
    const assigned = online.filter((p) => priority(p) > 0);
    // Speakers assigned to the page lead it; when none of them is connected any remote may
    // take over so a lost phone cannot strand the deck.
    const connected = assigned.length ? assigned : online;
    const highest = Math.max(0, ...connected.map(priority));
    const leaders = connected.filter((p) => priority(p) === highest);
    return { presenters, leaders, audience, remotes };
  }

  private publish() {
    const { title, mode, questions, position, revision, spotlight, script } = this.data;
    const { presenters, leaders, audience, remotes } = this.online();
    const connected = !!this.host;
    for (const [peer, user] of this.peers) {
      const host = user.key === this.data.host;
      const presenter = presenters.find((p) => p.key === user.key);
      const visible = user.key || showsSlides(mode);
      send(peer, {
        type: 'view',
        title,
        mode,
        connected,
        audience,
        remotes,
        revision: visible ? revision : 0,
        position: visible ? position : undefined,
        questions:
          showsQuestions(mode) || host
            ? questions.map(({ voters, ...q }) => ({
                ...q,
                votes: voters.length,
                voted: voters.includes(user.client),
              }))
            : [],
        presenters: host ? presenters : undefined,
        spotlight: spotlight && questions.some((q) => q.id === spotlight) ? spotlight : undefined,
        me: presenter?.name,
        canControl: connected && leaders.some((p) => p.key === user.key),
        leaders: user.key ? leaders.map((p) => p.name) : undefined,
        script: user.key ? script?.[position.index] || undefined : undefined,
        nextScript: user.key ? script?.[position.index + 1] || undefined : undefined,
        qr: user.key ? !!this.data.qr : undefined,
        started: user.key ? this.data.started : undefined,
      });
    }
  }

  private replayFrame(peer: Peer) {
    const frame = this.frame;
    const user = this.peers.get(peer);
    if (!frame || !user || user.key === this.data.host || this.data.position.blackout) return;
    if (
      new DataView(frame).getUint32(0) !== this.data.revision ||
      !(user.key || showsSlides(this.data.mode))
    )
      return;
    peer.send(frame);
  }

  disconnect(peer: Peer) {
    if (this.peers.delete(peer)) this.publish();
  }

  end() {
    this.ended = true;
    this.store.save(null);
    for (const peer of this.peers.keys()) peer.close(4000);
    this.peers.clear();
  }

  receive(peer: Peer, input: string | ArrayBuffer) {
    const data = this.data;
    if (this.ended || Date.now() >= data.expires) return this.end();
    const user = this.peers.get(peer);
    const host = user?.key === data.host;
    if (typeof input !== 'string') {
      // The first four bytes identify the exact page, step and curtain state captured.
      if (!host || data.position.blackout || input.byteLength < 7 || input.byteLength > 1500000)
        return;
      const header = new DataView(input);
      if (header.getUint32(0) !== data.revision || header.getUint16(4) !== 0xffd8) return;
      this.frame = input;
      for (const [other, identity] of this.peers) {
        if (other !== peer && (identity.key || showsSlides(data.mode))) other.send(input);
      }
      return;
    }
    if (input.length > (host ? 500000 : 16000)) return peer.close(4003);
    let action: RoomAction;
    try {
      action = JSON.parse(input);
    } catch {
      return peer.close(4003);
    }
    if (!action || typeof action !== 'object') return peer.close(4003);
    if (!user) {
      if (
        action.type !== 'join' ||
        typeof action.client !== 'string' ||
        !/^[\da-f-]{32,36}$/i.test(action.client)
      )
        return peer.close(4003);
      const { key, client } = action;
      if (key && key !== data.host && !data.presenters.some((p) => p.key === key))
        return peer.close(4003);
      if (key === data.host && this.host) {
        const previous = this.host;
        this.peers.delete(previous);
        previous.close(4003);
      }
      this.peers.set(peer, { key: key || undefined, client });
      this.publish();
      if (key) this.sendNote(peer, key);
      this.replayFrame(peer);
      return;
    }
    const denied = () => send(peer, { type: 'error', error: 'denied' });
    const limit = () => send(peer, { type: 'error', error: 'limit' });
    const page = data.position.index;
    const validPage = (i: number) => integer(i, data.position.pageCount);
    const presenter = user.key && !host;
    if (action.type === 'laser') {
      const point = action.point;
      if (!presenter || !this.online().leaders.some((p) => p.key === user.key)) return;
      if (
        point !== null &&
        !(
          point &&
          typeof point.x === 'number' &&
          typeof point.y === 'number' &&
          point.x >= 0 &&
          point.x <= 1 &&
          point.y >= 0 &&
          point.y <= 1
        )
      )
        return;
      const now = Date.now();
      if (point && now - (user.lastLaser ?? 0) < 40) return;
      user.lastLaser = now;
      for (const [other, identity] of this.peers)
        if (other !== peer && (identity.key || showsSlides(data.mode)))
          send(other, { type: 'laser', point });
      return;
    }
    if (action.type === 'navigate') {
      const projection = this.host;
      if (
        !presenter ||
        !projection ||
        action.revision !== data.revision ||
        !this.online().leaders.some((p) => p.key === user.key)
      )
        return denied();
      const command = action.command;
      if (
        !command ||
        !(
          command.type === 'prev' ||
          command.type === 'next' ||
          (command.type === 'goto' && validPage(command.index)) ||
          (command.type === 'toggle-blackout' &&
            (command.mode === 'black' || command.mode === 'white'))
        )
      )
        return denied();
      if (Date.now() < this.pendingUntil) return send(peer, { type: 'error', error: 'busy' });
      this.pendingUntil = Date.now() + 800;
      send(projection, { type: 'command', command });
      return;
    }
    if (action.type === 'note') {
      if (
        !user.key ||
        !validPage(action.page) ||
        typeof action.text !== 'string' ||
        action.text.length > 4000
      )
        return denied();
      this.store.writeNote(user.key, action.page, action.text);
      for (const [other, identity] of this.peers)
        if (identity.key === user.key && other !== peer)
          send(other, { type: 'note', page: action.page, text: action.text });
      return;
    }
    if (action.type === 'ask' || action.type === 'vote') {
      if (!showsQuestions(data.mode) || !this.host) return denied();
      if (action.type === 'ask') {
        if (typeof action.text !== 'string' || !action.text.trim() || action.text.length > 500)
          return denied();
        if (data.questions.length >= 150 || Date.now() - (user.lastAsk ?? 0) < 2000) return limit();
        user.lastAsk = Date.now();
        data.questions.unshift({
          id: crypto.randomUUID(),
          text: action.text.trim(),
          answered: false,
          voters: [],
        });
      } else {
        const q = data.questions.find((q) => q.id === action.id);
        if (!q || q.answered) return denied();
        const i = q.voters.indexOf(user.client);
        if (i !== -1) q.voters.splice(i, 1);
        else {
          if (data.questions.reduce((sum, q) => sum + q.voters.length, 0) >= 20000) return limit();
          q.voters.push(user.client);
        }
      }
    } else if (
      action.type === 'spotlight' ||
      action.type === 'answer' ||
      action.type === 'delete' ||
      action.type === 'qr'
    ) {
      // Anyone holding a key runs the room's screen and questions, so a speaker
      // on stage can do it from their phone.
      if (!user.key) return denied();
      if (action.type === 'qr') {
        if (typeof action.visible !== 'boolean') return denied();
        data.qr = action.visible && data.mode !== 'remote';
      } else if (action.type === 'spotlight') {
        if (action.id === null) data.spotlight = undefined;
        else if (typeof action.id === 'string' && data.questions.some((q) => q.id === action.id))
          data.spotlight = action.id;
        else return denied();
      } else {
        const q = data.questions.find((q) => q.id === action.id);
        if (!q) return denied();
        if (action.type === 'delete') data.questions = data.questions.filter((item) => item !== q);
        else q.answered = !q.answered;
        if (data.spotlight === q.id && (action.type === 'delete' || q.answered))
          data.spotlight = undefined;
      }
    } else {
      if (!host) return denied();
      switch (action.type) {
        case 'end':
          return this.end();
        case 'mode':
          if (!['qa', 'both', 'slides', 'remote'].includes(action.mode)) return denied();
          data.mode = action.mode;
          if (action.mode === 'remote') data.qr = false;
          break;
        case 'script':
          data.script = normalizeScript(action.script, data.position.pageCount);
          break;
        case 'invite': {
          if (
            typeof action.name !== 'string' ||
            !action.name.trim() ||
            action.name.length > 40 ||
            data.presenters.some((p) => p.name === action.name.trim())
          )
            return denied();
          if (data.presenters.length >= 24) return limit();
          data.presenters.push({
            name: action.name.trim(),
            key: crypto.randomUUID(),
            priorities: {},
          });
          break;
        }
        case 'remove':
          data.presenters = data.presenters.filter((p) => p.key !== action.key);
          for (const [other, identity] of this.peers)
            if (identity.key === action.key && identity.key && identity.key !== data.host) {
              this.peers.delete(other);
              other.close(4003);
            }
          break;
        case 'priority': {
          const target = data.presenters.find((p) => p.key === action.key);
          if (!target || !validPage(action.page) || !integer(action.value, 100)) return denied();
          if (action.value) target.priorities[action.page] = action.value;
          else delete target.priorities[action.page];
          break;
        }
        case 'position': {
          const p = action.position;
          if (!isPosition(p)) return denied();
          data.position = p;
          data.revision++;
          this.pendingUntil = 0;
          break;
        }
        default:
          return denied();
      }
    }
    this.store.save(data);
    this.publish();
    if (action.type === 'mode') for (const other of this.peers.keys()) this.replayFrame(other);
    if (page !== data.position.index) {
      for (const [other, identity] of this.peers)
        if (identity.key) this.sendNote(other, identity.key);
    }
  }

  private sendNote(peer: Peer, key: string) {
    const page = this.data.position.index;
    send(peer, { type: 'note', page, text: this.store.readNote(key, page) });
  }
}
