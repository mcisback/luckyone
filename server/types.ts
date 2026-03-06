import { WebSocket } from "ws";

export type PlayerId = string;
export type RoomId = string;

export type Room = {
  id: RoomId;
  buyIn: number;
  players: PlayerId[];
  readyPlayers: PlayerId[];
  status: "waiting" | "open" | "resolving";
};

export type Player = {
  id: PlayerId;
  balance: number;
  roomId: RoomId | null;
  ws: WebSocket | null;
};

export type RoundResult = {
  winnerId: PlayerId;
  loserId: PlayerId;
  pot: number;
  payout: number;
  jackpotContribution: number;
};

export type JackpotExtraction = {
  winnerId: PlayerId | null;
  amount: number;
  extractedAt: number;
};

export type TableModel = {
  buyIn: number;
  label: string;
};

// Server -> Client
export type ServerMsg =
  | { type: "welcome"; playerId: PlayerId; balance: number; jackpot: number; countdownEndsAt: number | null }
  | { type: "room_joined"; buyIn: number; position: number }
  | { type: "opponent_joined" }
  | { type: "opponent_left" }
  | { type: "opponent_ready" }
  | { type: "bet_placed" }
  | { type: "round_result"; result: RoundResult; yourBalance: number }
  | { type: "room_left" }
  | { type: "jackpot_updated"; jackpot: number }
  | { type: "jackpot_countdown"; endsAt: number }
  | { type: "jackpot_extracted"; extraction: JackpotExtraction }
  | { type: "balance_updated"; balance: number }
  | { type: "error"; message: string }
  | { type: "feed"; text: string };

// Client -> Server
export type ClientMsg =
  | { type: "join_table"; buyIn: number }
  | { type: "place_bet" }
  | { type: "leave_table" };
