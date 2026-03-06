import express, { Request, Response } from "express";
import { engine } from "express-handlebars";
import path from "path";
import http from "http";
import { WebSocketServer, WebSocket } from "ws";
import { GameEngine, TABLE_MODELS } from "./server/game";
import { ClientMsg } from "./server/types";

const __dirname = path.resolve();

const app = express();
const PORT = process.env.PORT || 3000;
const server = http.createServer(app);

const game = new GameEngine();

// ── Handlebars ────────────────────────────────────────────────────────────
app.engine(
  "hbs",
  engine({
    extname: ".hbs",
    defaultLayout: "app",
    helpers: {},
  })
);
app.set("view engine", "hbs");
app.set("views", path.join(__dirname, "views"));

// ── Middleware ─────────────────────────────────────────────────────────────
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, "views/public")));

// ── Routes ────────────────────────────────────────────────────────────────
app.get("/", (_req: Request, res: Response) => {
  res.render("index", {
    title: "Lucky One",
    tables: TABLE_MODELS,
  });
});

// ── WebSocket ─────────────────────────────────────────────────────────────
const wss = new WebSocketServer({ server });

wss.on("connection", (ws: WebSocket) => {
  const player = game.addPlayer(ws);
  console.log(`+ ${player.id}`);

  ws.send(
    JSON.stringify({
      type: "welcome",
      playerId: player.id,
      balance: player.balance,
      jackpot: game.getJackpot(),
      countdownEndsAt: game.getCountdownEndsAt(),
    })
  );

  ws.on("message", (raw: Buffer) => {
    let msg: ClientMsg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      ws.send(JSON.stringify({ type: "error", message: "Invalid JSON" }));
      return;
    }

    switch (msg.type) {
      case "join_table":
        game.joinTable(player.id, msg.buyIn);
        break;
      case "place_bet":
        game.placeBet(player.id);
        break;
      case "leave_table":
        game.leaveTable(player.id);
        break;
      default:
        ws.send(JSON.stringify({ type: "error", message: "Unknown message" }));
    }
  });

  ws.on("close", () => {
    console.log(`- ${player.id}`);
    game.removePlayer(player.id);
  });
});

// ── Start ─────────────────────────────────────────────────────────────────
server.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});

export default app;
