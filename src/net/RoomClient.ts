import type { Socket } from 'socket.io-client';
import type { ClientToServerEvents, ServerToClientEvents } from '../../shared/protocol';
import type { WeaponId } from '../../shared/weapons.ts';
import { roomErrorMessage, type HostChange, type RoomError, type RoomMemberView, type RoomReply, type RoomSettings, type RoomView, type TeamChoice } from '../../shared/rooms.ts';

/** A room request gets no answer within this long: reported as a timeout (ms). */
const REQUEST_TIMEOUT_MS = 8000;

/**
 * The page's side of the room protocol (Phase 3.14), on the game's Socket.IO connection. Keeps the
 * room as the server last described it (`room`, null = in no room) and sends the lobby's requests;
 * every request resolves with the server's reply (or an offline / timeout error), and the new state
 * itself arrives through `onState`. The server decides everything: nothing here is trusted by it.
 */
export class RoomClient {
  /** The room as the server last said; null while in no room. */
  room: RoomView | null = null;
  /** Changes whenever `room` does. */
  version = 0;
  onState: ((room: RoomView | null, previous: RoomView | null) => void) | null = null;
  onHost: ((change: HostChange) => void) | null = null;
  /** Errors the server reports outside a request (e.g. quick play refused, start cancelled). */
  onError: ((error: RoomError) => void) | null = null;

  constructor(private readonly socket: Socket<ServerToClientEvents, ClientToServerEvents>) {
    socket.on('room:state', (view) => {
      const previous = this.room;
      this.room = view && typeof view === 'object' && Array.isArray(view.members) ? view : null;
      this.version++;
      this.onState?.(this.room, previous);
    });
    socket.on('room:host', (change) => this.onHost?.(change));
    socket.on('room:error', (error) => this.onError?.(error));
  }

  /** Our own entry in the room. */
  get me(): RoomMemberView | undefined {
    const r = this.room;
    return r?.members.find((m) => m.id === r.you);
  }

  get isHost(): boolean {
    return !!this.room && this.room.hostId === this.room.you;
  }

  /** Forgets the room locally (the page disconnected on purpose: the server drops it with the connection). */
  reset(): void {
    if (!this.room) return;
    const previous = this.room;
    this.room = null;
    this.version++;
    this.onState?.(null, previous);
  }

  create(settings: Partial<RoomSettings>): Promise<RoomReply> {
    return this.request((ack) => this.socket.emit('room:create', settings, ack));
  }

  join(code: string): Promise<RoomReply> {
    return this.request((ack) => this.socket.emit('room:join', code, ack));
  }

  leave(): Promise<RoomReply> {
    return this.request((ack) => this.socket.emit('room:leave', ack));
  }

  setReady(ready: boolean): Promise<RoomReply> {
    return this.request((ack) => this.socket.emit('room:ready', ready, ack));
  }

  updateSettings(settings: Partial<RoomSettings>): Promise<RoomReply> {
    return this.request((ack) => this.socket.emit('room:settings', settings, ack));
  }

  /** Team modes (Phase 3.16): join a team, or 'auto' (the smaller one). Waiting lobby only. */
  setTeam(choice: TeamChoice): Promise<RoomReply> {
    return this.request((ack) => this.socket.emit('room:team', choice, ack));
  }

  /** Survival rooms (Phase 3.21.8): our weapon for the next match. Refused while one is being played. */
  setWeapon(weapon: WeaponId): Promise<RoomReply> {
    return this.request((ack) => this.socket.emit('room:weapon', weapon, ack));
  }

  /** Host, team modes: even out the teams. */
  balance(): Promise<RoomReply> {
    return this.request((ack) => this.socket.emit('room:balance', ack));
  }

  start(solo = false): Promise<RoomReply> {
    return this.request((ack) => this.socket.emit('room:start', solo ? { solo: true } : {}, ack));
  }

  /** Host: everyone back to the room's lobby (from the results; before or during a round it cancels the round). */
  end(): Promise<RoomReply> {
    return this.request((ack) => this.socket.emit('room:end', ack));
  }

  /** Our page shows round `id`'s world (Phase 3.15): the countdown waits for this. */
  loaded(id: number): void {
    if (this.socket.connected) this.socket.emit('round:loaded', id);
  }

  /** Host: ends the active round now, with results. */
  endRound(): Promise<RoomReply> {
    return this.request((ack) => this.socket.emit('round:end', ack));
  }

  /** Host, from the results: Play Again. */
  rematch(): Promise<RoomReply> {
    return this.request((ack) => this.socket.emit('round:rematch', ack));
  }

  private request(send: (ack: (reply: RoomReply) => void) => void): Promise<RoomReply> {
    if (!this.socket.connected) return Promise.resolve(failure('offline'));
    return new Promise((resolve) => {
      let done = false;
      const timer = window.setTimeout(() => {
        done = true;
        resolve(failure('timeout'));
      }, REQUEST_TIMEOUT_MS);
      send((reply) => {
        if (done) return;
        done = true;
        window.clearTimeout(timer);
        resolve(reply && typeof reply === 'object' && typeof reply.ok === 'boolean' ? reply : failure('timeout'));
      });
    });
  }
}

const failure = (code: 'offline' | 'timeout'): RoomReply => ({ ok: false, code, message: roomErrorMessage(code) });
