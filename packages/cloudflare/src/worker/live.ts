import {
  CLOSE_ENDED,
  FRAME_MAX_BYTES,
  LiveRoom,
  type Peer,
  type RoomData,
} from '@open-slide/core/hosting';

export type LiveStorage = {
  load(): Promise<RoomData | undefined>;
  save(data: RoomData): Promise<void>;
  clear(): Promise<void>;
};

export type LiveSocket = {
  accept(): void;
  send(data: string | ArrayBuffer): void;
  close(code: number, reason?: string): void;
  addEventListener(type: 'message', fn: (event: { data: string | ArrayBuffer }) => void): void;
  addEventListener(type: 'close' | 'error', fn: () => void): void;
};

const SAVE_DELAY = 1000;

// The room lives in memory; its questions and plan are saved so the object can
// be evicted and restarted without losing them.
export class LiveHost {
  private room: LiveRoom | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly storage: LiveStorage) {}

  async restore(): Promise<void> {
    const data = await this.storage.load();
    if (data && data.expires > Date.now()) this.room = this.open(data);
    else if (data) await this.storage.clear();
  }

  async start(data: RoomData): Promise<void> {
    this.room?.end();
    this.room = this.open(data);
    await this.storage.save(data);
  }

  end(): void {
    this.room?.end();
  }

  connect(socket: LiveSocket): void {
    socket.accept();
    const room = this.room;
    if (!room) {
      socket.close(CLOSE_ENDED, 'ended');
      return;
    }
    const peer: Peer = {
      send: (data) => {
        try {
          socket.send(data);
        } catch {}
      },
      close: (code) => {
        try {
          socket.close(code);
        } catch {}
      },
    };
    socket.addEventListener('message', ({ data }) => {
      if (typeof data !== 'string' && data.byteLength > FRAME_MAX_BYTES) return peer.close(1009);
      room.receive(peer, data);
      if (typeof data === 'string') this.scheduleSave();
    });
    socket.addEventListener('close', () => room.disconnect(peer));
    socket.addEventListener('error', () => room.disconnect(peer));
  }

  private open(data: RoomData): LiveRoom {
    const room = new LiveRoom(data, () => {
      if (this.room === room) this.room = null;
      if (this.saveTimer) clearTimeout(this.saveTimer);
      this.storage.clear().catch(() => {});
    });
    return room;
  }

  private scheduleSave(): void {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      if (this.room) this.storage.save(this.room.data).catch(() => {});
    }, SAVE_DELAY);
  }
}
