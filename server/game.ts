import { WebSocket } from "ws";
import {
  Player,
  PlayerId,
  Room,
  RoomId,
  RoundResult,
  JackpotExtraction,
  ServerMsg,
  TableModel,
} from "./types";

export const TABLE_MODELS: TableModel[] = [
  { buyIn: 1, label: "1 €" },
  { buyIn: 2, label: "2 €" },
  { buyIn: 5, label: "5 €" },
  { buyIn: 10, label: "10 €" },
  { buyIn: 15, label: "15 €" },
  { buyIn: 20, label: "20 €" },
  { buyIn: 25, label: "25 €" },
  { buyIn: 30, label: "30 €" },
  { buyIn: 40, label: "40 €" },
  { buyIn: 50, label: "50 €" },
];

const VALID_BUYINS = new Set(TABLE_MODELS.map((t) => t.buyIn));
const STARTING_BALANCE = 500;
const JACKPOT_COUNTDOWN_MS = 30 * 1000;

let idSeq = 0;
function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${++idSeq}`;
}

export class GameEngine {
  private players: Map<PlayerId, Player> = new Map();
  private rooms: Map<RoomId, Room> = new Map();
  // One waiting room per buy-in (looking for a second player)
  private waitingRooms: Map<number, RoomId> = new Map();
  private jackpot = 0;
  private jackpotTimer: ReturnType<typeof setTimeout> | null = null;
  private jackpotCountdownEndsAt: number | null = null;

  constructor() {}

  // ── Player lifecycle ────────────────────────────────────────────────
  addPlayer(ws: WebSocket): Player {
    const id = makeId("p");
    const player: Player = { id, balance: STARTING_BALANCE, roomId: null, ws };
    this.players.set(id, player);
    return player;
  }

  removePlayer(playerId: PlayerId): void {
    const player = this.players.get(playerId);
    if (player?.roomId) {
      this.leaveTable(playerId);
    }
    this.players.delete(playerId);
  }

  // ── Table join / leave ──────────────────────────────────────────────
  joinTable(playerId: PlayerId, buyIn: number): void {
    if (!VALID_BUYINS.has(buyIn)) {
      this.send(playerId, { type: "error", message: "Invalid table" });
      return;
    }

    const player = this.players.get(playerId);
    if (!player) return;

    if (player.roomId) {
      this.send(playerId, { type: "error", message: "Already in a table. Leave first." });
      return;
    }

    if (player.balance < buyIn) {
      this.send(playerId, { type: "error", message: "Insufficient balance" });
      return;
    }

    // Find or create a waiting room for this buy-in
    const waitingRoomId = this.waitingRooms.get(buyIn);
    let room: Room;

    if (waitingRoomId && this.rooms.has(waitingRoomId)) {
      room = this.rooms.get(waitingRoomId)!;

      if (room.players.length !== 1) {
        // Stale room, create fresh
        this.waitingRooms.delete(buyIn);
        room = this.createRoom(buyIn, playerId);
      } else {
        // Join existing room as second player
        room.players.push(playerId);
        room.status = "open";
        this.waitingRooms.delete(buyIn);
      }
    } else {
      room = this.createRoom(buyIn, playerId);
    }

    player.roomId = room.id;
    const position = room.players.indexOf(playerId);

    this.send(playerId, { type: "room_joined", buyIn: room.buyIn, position });

    if (room.status === "open") {
      const p1 = room.players[0];
      const p2 = room.players[1];
      this.send(p1, { type: "opponent_joined" });
      this.send(p2, { type: "opponent_joined" });
      this.broadcast({ type: "feed", text: `Two players matched at the ${buyIn} € table!` });
    }
  }

  private createRoom(buyIn: number, firstPlayerId: PlayerId): Room {
    const room: Room = {
      id: makeId("room"),
      buyIn,
      players: [firstPlayerId],
      readyPlayers: [],
      status: "waiting",
    };
    this.rooms.set(room.id, room);
    this.waitingRooms.set(buyIn, room.id);
    return room;
  }

  leaveTable(playerId: PlayerId): void {
    const player = this.players.get(playerId);
    if (!player || !player.roomId) {
      this.send(playerId, { type: "error", message: "Not in a table" });
      return;
    }

    const room = this.rooms.get(player.roomId);
    if (!room) {
      player.roomId = null;
      return;
    }

    // Remove player from room
    const idx = room.players.indexOf(playerId);
    if (idx !== -1) room.players.splice(idx, 1);

    // Remove from ready list
    const readyIdx = room.readyPlayers.indexOf(playerId);
    if (readyIdx !== -1) room.readyPlayers.splice(readyIdx, 1);

    player.roomId = null;
    this.send(playerId, { type: "room_left" });

    if (room.players.length === 0) {
      // Room is empty, clean up
      this.rooms.delete(room.id);
      if (this.waitingRooms.get(room.buyIn) === room.id) {
        this.waitingRooms.delete(room.buyIn);
      }
    } else {
      // One player remains
      room.status = "waiting";
      room.readyPlayers = [];
      this.waitingRooms.set(room.buyIn, room.id);

      const remainingId = room.players[0];
      this.send(remainingId, { type: "opponent_left" });
    }
  }

  // ── Betting ─────────────────────────────────────────────────────────
  placeBet(playerId: PlayerId): void {
    const player = this.players.get(playerId);
    if (!player || !player.roomId) {
      this.send(playerId, { type: "error", message: "Not in a table" });
      return;
    }

    const room = this.rooms.get(player.roomId);
    if (!room) return;

    if (room.status !== "open") {
      this.send(playerId, { type: "error", message: "Waiting for opponent" });
      return;
    }

    if (room.readyPlayers.includes(playerId)) {
      this.send(playerId, { type: "error", message: "Already placed your bet" });
      return;
    }

    if (player.balance < room.buyIn) {
      this.send(playerId, { type: "error", message: "Insufficient balance" });
      return;
    }

    // Deduct bet
    player.balance -= room.buyIn;
    this.send(playerId, { type: "balance_updated", balance: player.balance });
    this.send(playerId, { type: "bet_placed" });

    room.readyPlayers.push(playerId);

    // Notify opponent that this player is ready
    const opponentId = room.players.find((id) => id !== playerId);
    if (opponentId) {
      this.send(opponentId, { type: "opponent_ready" });
    }

    // Both ready → resolve round
    if (room.readyPlayers.length === 2) {
      room.status = "resolving";
      setTimeout(() => this.resolveRound(room.id), 2000);
    }
  }

  private resolveRound(roomId: RoomId): void {
    const room = this.rooms.get(roomId);
    if (!room || room.players.length !== 2) return;

    const [p1Id, p2Id] = room.players;
    const pot = room.buyIn * 2;
    const jackpotCut = Math.round(pot * 0.1 * 100) / 100;
    const payout = pot - jackpotCut;

    const winnerId = Math.random() < 0.5 ? p1Id : p2Id;
    const loserId = winnerId === p1Id ? p2Id : p1Id;

    // Award payout
    const winner = this.players.get(winnerId);
    if (winner) {
      winner.balance += payout;
    }

    // Update jackpot
    const prevJackpot = this.jackpot;
    this.jackpot += jackpotCut;
    this.jackpot = Math.round(this.jackpot * 100) / 100;

    const result: RoundResult = {
      winnerId,
      loserId,
      pot,
      payout,
      jackpotContribution: jackpotCut,
    };

    for (const pid of room.players) {
      const p = this.players.get(pid);
      this.send(pid, {
        type: "round_result",
        result,
        yourBalance: p ? p.balance : 0,
      });
    }

    this.broadcast({ type: "jackpot_updated", jackpot: this.jackpot });
    this.broadcast({
      type: "feed",
      text: `Round resolved at ${room.buyIn} € table — winner takes ${payout} €`,
    });

    // Start jackpot countdown if jackpot just became > 0
    if (prevJackpot === 0 && this.jackpot > 0) {
      this.startJackpotCountdown();
    }

    // Reset room for next round
    room.readyPlayers = [];
    room.status = "open";
  }

  // ── Jackpot (30s countdown) ──────────────────────────────────────────
  private startJackpotCountdown(): void {
    if (this.jackpotTimer) return; // already running

    const endsAt = Date.now() + JACKPOT_COUNTDOWN_MS;
    this.jackpotCountdownEndsAt = endsAt;

    this.broadcast({ type: "jackpot_countdown", endsAt });
    this.broadcast({ type: "feed", text: "Jackpot countdown started — 30 seconds!" });
    console.log("Jackpot countdown started, ends at", new Date(endsAt).toLocaleTimeString());

    this.jackpotTimer = setTimeout(() => {
      this.jackpotTimer = null;
      this.jackpotCountdownEndsAt = null;
      this.extractJackpot();
    }, JACKPOT_COUNTDOWN_MS);
  }

  private extractJackpot(): void {
    if (this.jackpot === 0) return;

    // Eligible = all players currently sitting in a room
    const eligible: PlayerId[] = [];
    for (const room of this.rooms.values()) {
      for (const pid of room.players) {
        if (this.players.has(pid)) eligible.push(pid);
      }
    }

    if (eligible.length === 0) {
      console.log("Jackpot draw: no players at tables — jackpot carries over");
      this.broadcast({ type: "feed", text: "Jackpot draw — no players at tables. Jackpot carries over!" });
      // If jackpot still > 0, restart countdown
      if (this.jackpot > 0) this.startJackpotCountdown();
      return;
    }

    const winnerId = eligible[Math.floor(Math.random() * eligible.length)];
    const amount = this.jackpot;
    const extraction: JackpotExtraction = { winnerId, amount, extractedAt: Date.now() };

    const winner = this.players.get(winnerId);
    if (winner) {
      winner.balance += amount;
      this.send(winnerId, { type: "balance_updated", balance: winner.balance });
    }

    this.jackpot = 0;

    this.broadcast({ type: "jackpot_extracted", extraction });
    this.broadcast({ type: "jackpot_updated", jackpot: 0 });
    this.broadcast({ type: "feed", text: `JACKPOT WON! A player at a table won ${amount} €!` });
    console.log(`Jackpot extracted: ${amount} € → ${winnerId}`);
  }

  getJackpot(): number {
    return this.jackpot;
  }

  getCountdownEndsAt(): number | null {
    return this.jackpotCountdownEndsAt;
  }

  // ── Comms ───────────────────────────────────────────────────────────
  private send(playerId: PlayerId, msg: ServerMsg): void {
    const p = this.players.get(playerId);
    if (p?.ws && p.ws.readyState === WebSocket.OPEN) {
      p.ws.send(JSON.stringify(msg));
    }
  }

  broadcast(msg: ServerMsg): void {
    for (const p of this.players.values()) {
      if (p.ws && p.ws.readyState === WebSocket.OPEN) {
        p.ws.send(JSON.stringify(msg));
      }
    }
  }

  destroy(): void {
    if (this.jackpotTimer) clearTimeout(this.jackpotTimer);
  }
}
