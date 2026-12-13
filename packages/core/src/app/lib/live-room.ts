type Question = { id: string; text: string; answered: boolean; voters: string[] };

export type RoomData = {
  host: string;
  title: string;
  questions: Question[];
  spotlight?: string;
  expires: number;
};

export type QuestionView = Omit<Question, 'voters'> & { votes: number; voted: boolean };

export type LiveView = {
  type: 'view';
  title: string;
  connected: boolean;
  audience: number;
  questions: QuestionView[];
  spotlight?: string;
};

export type RoomAction =
  | { type: 'join'; client: string; key?: string }
  | { type: 'ask'; text: string }
  | { type: 'vote' | 'answer' | 'delete'; id: string }
  | { type: 'spotlight'; id: string | null }
  | { type: 'end' };

export type RoomMessage = LiveView | { type: 'error'; error: 'denied' | 'limit' };

export type Peer = {
  send(data: string): void;
  close(code: number): void;
};

type Identity = { client: string; host: boolean; lastAsk?: number };

export const LIVE_TTL = 12 * 60 * 60 * 1000;
export const QUESTION_MAX = 500;
const MAX_QUESTIONS = 150;
const MAX_VOTES = 20000;
const ASK_INTERVAL_MS = 2000;

// Close codes the client acts on: ENDED stops reconnecting, REJECTED means the
// link or message was not valid for this room.
export const CLOSE_ENDED = 4000;
export const CLOSE_REJECTED = 4003;

export function newRoom(title: unknown): RoomData | null {
  if (typeof title !== 'string') return null;
  return {
    host: crypto.randomUUID(),
    title: title.slice(0, 160),
    questions: [],
    expires: Date.now() + LIVE_TTL,
  };
}

function send(peer: Peer, message: RoomMessage) {
  peer.send(JSON.stringify(message));
}

export class LiveRoom {
  readonly peers = new Map<Peer, Identity>();
  private ended = false;

  constructor(
    readonly data: RoomData,
    private onEnd: () => void = () => {},
  ) {}

  private get hostPeer() {
    for (const [peer, user] of this.peers) if (user.host) return peer;
    return undefined;
  }

  private publish() {
    const { title, questions, spotlight } = this.data;
    const connected = !!this.hostPeer;
    let audience = 0;
    for (const user of this.peers.values()) if (!user.host) audience++;
    for (const [peer, user] of this.peers) {
      send(peer, {
        type: 'view',
        title,
        connected,
        audience,
        questions: questions.map(({ voters, ...q }) => ({
          ...q,
          votes: voters.length,
          voted: voters.includes(user.client),
        })),
        spotlight,
      });
    }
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
      if (action.key !== undefined && action.key !== data.host) return peer.close(CLOSE_REJECTED);
      const host = action.key === data.host;
      // A reload of the host window replaces its previous connection.
      if (host) {
        const previous = this.hostPeer;
        if (previous) {
          this.peers.delete(previous);
          previous.close(CLOSE_REJECTED);
        }
      }
      this.peers.set(peer, { client: action.client, host });
      return this.publish();
    }
    const denied = () => send(peer, { type: 'error', error: 'denied' });
    const limit = () => send(peer, { type: 'error', error: 'limit' });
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
        if (!user.host || !q) return denied();
        if (action.type === 'delete') data.questions = data.questions.filter((item) => item !== q);
        else q.answered = !q.answered;
        if (data.spotlight === q.id && (action.type === 'delete' || q.answered))
          data.spotlight = undefined;
        break;
      }
      case 'spotlight': {
        if (!user.host) return denied();
        if (action.id === null) data.spotlight = undefined;
        else if (data.questions.some((item) => item.id === action.id && !item.answered))
          data.spotlight = action.id;
        else return denied();
        break;
      }
      case 'end':
        if (!user.host) return denied();
        return this.end();
      default:
        return denied();
    }
    this.publish();
  }
}
