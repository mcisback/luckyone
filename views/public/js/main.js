// Lucky One — Client-side JavaScript

var state = {
    playerId: null,
    balance: 0,
    jackpot: 0,
    // Room state
    inRoom: false,
    roomBuyIn: 0,
    opponentPresent: false,
    myBetPlaced: false,
    opponentBetPlaced: false,
    resolving: false,
    history: [],
    ws: null,
    // Countdown
    countdownEndsAt: null,
    countdownInterval: null,
};

// DOM
var $balance = document.getElementById("balance");
var $jackpot = document.getElementById("jackpot");
var $jackpotAlert = document.getElementById("jackpot-alert");
var $jackpotCountdown = document.getElementById("jackpot-countdown");
var $countdownSeconds = document.getElementById("countdown-seconds");
var $countdownFill = document.getElementById("countdown-fill");
var $connDot = document.getElementById("connection-dot");
var $viewLobby = document.getElementById("view-lobby");
var $viewRoom = document.getElementById("view-room");
var $roomBuyIn = document.getElementById("room-buyin");
var $youStatus = document.getElementById("you-status");
var $oppAvatar = document.getElementById("opponent-avatar");
var $oppLabel = document.getElementById("opponent-label");
var $oppStatus = document.getElementById("opponent-status");
var $roundResult = document.getElementById("round-result");
var $betArea = document.getElementById("bet-area");
var $betMessage = document.getElementById("bet-message");
var $btnBet = document.getElementById("btn-bet");
var $btnLeave = document.getElementById("btn-leave");
var $history = document.getElementById("round-history");
var $feed = document.getElementById("feed");

// WebSocket 
function connect() {
    var proto = location.protocol === "https:" ? "wss:" : "ws:";
    var ws = new WebSocket(proto + "//" + location.host);
    state.ws = ws;

    ws.onopen = function () {
        $connDot.classList.remove("bg-red-500");
        $connDot.classList.add("bg-green-500");
    };

    ws.onclose = function () {
        $connDot.classList.remove("bg-green-500");
        $connDot.classList.add("bg-red-500");
        resetToLobby();
        setTimeout(connect, 2000);
    };

    ws.onerror = function () { ws.close(); };
    ws.onmessage = function (ev) { handleMsg(JSON.parse(ev.data)); };
}

// Message handler────────────────────────────────────────────────
function handleMsg(msg) {
    switch (msg.type) {
        case "welcome":
            state.playerId = msg.playerId;
            state.balance = msg.balance;
            state.jackpot = msg.jackpot;
            renderBalance();
            renderJackpot();
            if (msg.countdownEndsAt) startCountdown(msg.countdownEndsAt);
            addFeed("Connected! Balance: " + msg.balance + " €");
            break;

        case "balance_updated":
            state.balance = msg.balance;
            renderBalance();
            break;

        case "jackpot_updated":
            state.jackpot = msg.jackpot;
            renderJackpot();
            break;

        case "room_joined":
            state.inRoom = true;
            state.roomBuyIn = msg.buyIn;
            state.opponentPresent = false;
            state.myBetPlaced = false;
            state.opponentBetPlaced = false;
            state.resolving = false;
            showRoom();
            break;

        case "opponent_joined":
            state.opponentPresent = true;
            state.myBetPlaced = false;
            state.opponentBetPlaced = false;
            showOpponentJoined();
            break;

        case "opponent_left":
            state.opponentPresent = false;
            state.myBetPlaced = false;
            state.opponentBetPlaced = false;
            state.resolving = false;
            showOpponentLeft();
            break;

        case "bet_placed":
            state.myBetPlaced = true;
            showBetState();
            break;

        case "opponent_ready":
            state.opponentBetPlaced = true;
            showBetState();
            break;

        case "round_result":
            state.resolving = false;
            state.myBetPlaced = false;
            state.opponentBetPlaced = false;
            state.balance = msg.yourBalance;
            renderBalance();
            showRoundResult(msg.result);
            pushHistory(msg.result);
            break;

        case "room_left":
            resetToLobby();
            break;

        case "jackpot_countdown":
            startCountdown(msg.endsAt);
            break;

        case "jackpot_extracted":
            stopCountdown();
            showJackpotWin(msg.extraction);
            break;

        case "feed":
            addFeed(msg.text);
            break;

        case "error":
            addFeed("⚠ " + msg.message, true);
            break;
    }
}

// View switching
function showLobby() {
    $viewLobby.classList.remove("hidden");
    $viewRoom.classList.add("hidden");
}

function showRoom() {
    $viewLobby.classList.add("hidden");
    $viewRoom.classList.remove("hidden");
    $roomBuyIn.textContent = state.roomBuyIn + " €";
    $btnBet.textContent = "Bet " + state.roomBuyIn + " €";
    $roundResult.classList.add("hidden");

    // Reset opponent display
    $oppAvatar.className = "w-16 h-16 rounded-full bg-white/5 border-2 border-white/10 flex items-center justify-center mb-2 mx-auto opponent-empty";
    $oppLabel.textContent = "?";
    $oppStatus.textContent = "Waiting...";
    $oppStatus.className = "text-white/30 text-xs font-medium";

    $youStatus.textContent = "Joined";
    $youStatus.className = "text-green-400/70 text-xs font-medium";

    $betMessage.textContent = "Waiting for opponent to join...";
    $btnBet.classList.add("hidden");
}

function resetToLobby() {
    state.inRoom = false;
    state.roomBuyIn = 0;
    state.opponentPresent = false;
    state.myBetPlaced = false;
    state.opponentBetPlaced = false;
    state.resolving = false;
    showLobby();
}

// Room states
function showOpponentJoined() {
    $oppAvatar.className = "w-16 h-16 rounded-full bg-gradient-to-br from-red-400/30 to-red-600/20 border-2 border-red-500/40 flex items-center justify-center mb-2 mx-auto";
    $oppLabel.textContent = "P2";
    $oppLabel.className = "text-red-400 font-display font-bold text-lg";
    $oppStatus.textContent = "Joined";
    $oppStatus.className = "text-red-400/70 text-xs font-medium";

    $betMessage.textContent = "Opponent is here! Place your bet.";
    $btnBet.classList.remove("hidden");
    $btnBet.classList.remove("disabled");
    $btnBet.textContent = "Bet " + state.roomBuyIn + " €";
    $roundResult.classList.add("hidden");
}

function showOpponentLeft() {
    $oppAvatar.className = "w-16 h-16 rounded-full bg-white/5 border-2 border-white/10 flex items-center justify-center mb-2 mx-auto opponent-empty";
    $oppLabel.textContent = "?";
    $oppLabel.className = "text-white/30 text-2xl";
    $oppStatus.textContent = "Left";
    $oppStatus.className = "text-red-400/70 text-xs font-medium";

    $betMessage.textContent = "Opponent left. Waiting for a new one...";
    $btnBet.classList.add("hidden");
    $roundResult.classList.add("hidden");

    $youStatus.textContent = "Joined";
    $youStatus.className = "text-green-400/70 text-xs font-medium";
}

function showBetState() {
    if (state.myBetPlaced && state.opponentBetPlaced) {
        // Both ready — resolving
        state.resolving = true;
        $betMessage.textContent = "Both bets in — drawing winner...";
        $btnBet.classList.add("hidden");
        $youStatus.textContent = "Bet placed";
        $youStatus.className = "text-gold-400 text-xs font-semibold";
        $oppStatus.textContent = "Bet placed";
        $oppStatus.className = "text-gold-400 text-xs font-semibold";
    } else if (state.myBetPlaced) {
        $betMessage.textContent = "Waiting for opponent to bet...";
        $btnBet.classList.add("disabled");
        $btnBet.textContent = "Waiting...";
        $youStatus.textContent = "Bet placed";
        $youStatus.className = "text-gold-400 text-xs font-semibold";
    } else if (state.opponentBetPlaced) {
        $betMessage.textContent = "Opponent bet! Your turn.";
        $oppStatus.textContent = "Bet placed";
        $oppStatus.className = "text-gold-400 text-xs font-semibold";
    }
}

function showRoundResult(result) {
    var won = result.winnerId === state.playerId;
    var color = won ? "text-green-400" : "text-red-400";
    var emoji = won ? "🏆" : "😞";
    var text = won
        ? "You won +" + result.payout + " €!"
        : "You lost −" + state.roomBuyIn + " €";

    $roundResult.classList.remove("hidden");
    $roundResult.innerHTML =
        '<div class="py-3 ' + (won ? "result-win" : "result-lose") + '">' +
        '<span class="text-3xl">' + emoji + '</span>' +
        '<p class="font-display font-bold text-lg ' + color + ' italic mt-1">' + text + '</p>' +
        '<p class="text-white/30 text-xs mt-1">Pot: ' + result.pot + ' € → Jackpot +' + result.jackpotContribution + ' €</p>' +
        '</div>';

    // Reset for next round
    $youStatus.textContent = "Ready";
    $youStatus.className = "text-green-400/70 text-xs font-medium";
    $oppStatus.textContent = "Ready";
    $oppStatus.className = "text-red-400/70 text-xs font-medium";

    if (state.opponentPresent) {
        $betMessage.textContent = "Play again!";
        $btnBet.classList.remove("hidden", "disabled");
        $btnBet.textContent = "Bet " + state.roomBuyIn + " €";
    }
}

// Jackpot alert
function showJackpotWin(extraction) {
    var isMe = extraction.winnerId === state.playerId;
    var text = isMe
        ? "🎰 YOU WON THE JACKPOT! +" + extraction.amount + " €!"
        : "🎰 Jackpot won: " + extraction.amount + " €";

    $jackpotAlert.textContent = text;
    $jackpotAlert.classList.remove("hidden");
    $jackpotAlert.className = isMe
        ? "mt-3 bg-green-500/20 backdrop-blur border border-green-400/30 text-green-300 rounded-xl px-4 py-3 text-sm font-bold animate-pulse"
        : "mt-3 bg-gold-400/20 backdrop-blur border border-gold-400/30 text-gold-300 rounded-xl px-4 py-3 text-sm font-semibold animate-pulse";

    addFeed(text, false, true);
    setTimeout(function () { $jackpotAlert.classList.add("hidden"); }, 8000);
}

// Countdown ──────────────────────────────────────────────────────────────
function startCountdown(endsAt) {
    state.countdownEndsAt = endsAt;
    $jackpotCountdown.classList.remove("hidden");

    if (state.countdownInterval) clearInterval(state.countdownInterval);
    tickCountdown();
    state.countdownInterval = setInterval(tickCountdown, 500);
}

function tickCountdown() {
    if (!state.countdownEndsAt) { stopCountdown(); return; }

    var remaining = Math.max(0, state.countdownEndsAt - Date.now());
    var secs = Math.ceil(remaining / 1000);
    $countdownSeconds.textContent = secs;

    var pct = Math.max(0, (remaining / 30000) * 100);
    $countdownFill.style.width = pct + "%";

    if (remaining <= 0) {
        stopCountdown();
    }
}

function stopCountdown() {
    state.countdownEndsAt = null;
    if (state.countdownInterval) {
        clearInterval(state.countdownInterval);
        state.countdownInterval = null;
    }
    $jackpotCountdown.classList.add("hidden");
    $countdownFill.style.width = "100%";
}

// Rendering 
function renderBalance() {
    $balance.textContent = state.balance.toLocaleString("de-DE", { minimumFractionDigits: 0 });
}

function renderJackpot() {
    $jackpot.textContent = state.jackpot.toLocaleString("de-DE", { minimumFractionDigits: 2 });
}

// History ──
function pushHistory(result) {
    state.history.unshift(result);
    if (state.history.length > 20) state.history.pop();
    renderHistory();
}

function renderHistory() {
    if (!state.history.length) {
        $history.innerHTML = '<p class="text-white/30 text-sm text-center italic">No rounds yet</p>';
        return;
    }
    $history.innerHTML = state.history.map(function (r) {
        var won = r.winnerId === state.playerId;
        var badge = won
            ? '<span class="bg-green-500/20 text-green-400 text-xs px-2 py-0.5 rounded-full font-semibold">WON +' + r.payout + ' €</span>'
            : '<span class="bg-red-500/20 text-red-400 text-xs px-2 py-0.5 rounded-full font-semibold">LOST</span>';
        var buyIn = r.pot / 2;
        return '<div class="flex items-center justify-between bg-black/15 border border-white/5 rounded-xl px-4 py-2">' +
            '<span class="text-white/60 text-sm">' + buyIn + ' € table</span>' + badge + '</div>';
    }).join("");
}

// Feed
function addFeed(text, isError, isSpecial) {
    var first = $feed.firstElementChild;
    if (first && first.tagName === "P" && first.classList.contains("italic")) {
        $feed.innerHTML = "";
    }
    var div = document.createElement("div");
    div.className = "feed-item text-sm px-3 py-1.5 rounded-lg ";
    if (isSpecial) div.className += "bg-gold-400/10 text-gold-300 font-semibold";
    else if (isError) div.className += "bg-red-500/10 text-red-400";
    else div.className += "bg-white/5 text-white/50";

    var t = new Date().toLocaleTimeString();
    div.innerHTML = '<span class="text-white/25 text-xs mr-2">' + t + '</span>' + text;
    $feed.prepend(div);
    while ($feed.children.length > 50) $feed.removeChild($feed.lastChild);
}

// Send helper
function wsSend(obj) {
    if (state.ws && state.ws.readyState === WebSocket.OPEN) {
        state.ws.send(JSON.stringify(obj));
    }
}

// Event listeners────────────────────────────────────────────────

// Table buttons (lobby)
document.addEventListener("click", function (e) {
    var btn = e.target.closest(".table-btn");
    if (!btn) return;
    var buyIn = parseInt(btn.getAttribute("data-buyin"));
    if (!isNaN(buyIn)) wsSend({ type: "join_table", buyIn: buyIn });
});

// Bet button
$btnBet.addEventListener("click", function () {
    if (state.myBetPlaced || state.resolving) return;
    wsSend({ type: "place_bet" });
});

// Leave button
$btnLeave.addEventListener("click", function () {
    wsSend({ type: "leave_table" });
});

// Start ────
connect();
