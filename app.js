// =============================================================
//  HÁDEJ DÁREK – frontend (běží v prohlížeči)
//
//  Tady už nejsou žádná tajná data. Odpověď, stopy i budoucí nápovědy
//  zná jen server (api/game.js). Prohlížeč se ho jen ptá:
//    GET  /api/game   -> "co je teď odemčené?"
//    POST /api/game   -> "je tenhle tip správně?"
// =============================================================

const API = "/api/game";
const STORAGE_KEY = "hadej-darek-v3";
const START_KEY = "hadej-darek-test-start";

const params = new URLSearchParams(location.search);

// index.html?reset vymaže postup i testovací start
if (params.has("reset")) {
  localStorage.removeItem(STORAGE_KEY);
  localStorage.removeItem(START_KEY);
}

// Testovací start ("auto" režim na serveru). V ostrém provozu ho server ignoruje.
function getTestStart() {
  let saved = Number(localStorage.getItem(START_KEY));
  if (!saved) {
    saved = Date.now();
    localStorage.setItem(START_KEY, String(saved));
  }
  return saved;
}
const testStart = getTestStart();


// =============================================================
//  1) STAV
// =============================================================

// server = poslední odpověď z GET /api/game (null, dokud nepřijde)
let server = null;

// Rozdíl mezi hodinami serveru a prohlížeče. Hodiny v telefonu můžou
// být posunuté – odpočet proto počítáme podle času serveru.
let clockOffset = 0;
const now = () => Date.now() + clockOffset;

// Postup hráčky – uložený v prohlížeči
function freshState() {
  // found: objevené stopy [{id, label}], guesses: { "0": [tipy v 1. periodě], ... }
  return { found: [], guesses: {}, won: false, answer: null };
}
function loadState() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) ?? freshState();
  } catch {
    return freshState();
  }
}
function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

let state = loadState();
let justFound = [];  // id stop objevených teď – kvůli animaci
let sending = false; // čekáme na odpověď serveru?


// =============================================================
//  2) KOMUNIKACE SE SERVEREM
// =============================================================

async function loadServerState() {
  const response = await fetch(`${API}?start=${testStart}`);
  if (!response.ok) throw new Error(`Server vrátil ${response.status}`);
  server = await response.json();
  clockOffset = server.now - Date.now();
}

async function sendGuess(guess) {
  const response = await fetch(API, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ guess, start: testStart }),
  });
  if (!response.ok) throw new Error(`Server vrátil ${response.status}`);
  return response.json();
}


// =============================================================
//  3) ČAS (počítá se z údajů od serveru)
// =============================================================

function periodMs() {
  return server.periodMinutes * 60 * 1000;
}
function currentPeriod() {
  return Math.floor((now() - server.start) / periodMs());
}
function endTime() {
  return server.start + server.total * periodMs();
}

// Štítek u starší nápovědy: denní hra "15. 12.", testovací "18:05"
function periodLabel(i) {
  const daily = server.periodMinutes >= 24 * 60;
  const opts = daily ? { day: "numeric", month: "numeric" } : { hour: "2-digit", minute: "2-digit" };
  return new Intl.DateTimeFormat("cs-CZ", { timeZone: "Europe/Prague", ...opts })
    .format(new Date(server.start + i * periodMs()));
}

// 3725000 ms -> "1:02:05"
function formatDuration(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = n => String(n).padStart(2, "0");
  return (d > 0 ? `${d} d ` : "") + `${h}:${pad(m)}:${pad(s)}`;
}

// Stejná normalizace jako na serveru – jen kvůli kontrole opakovaných tipů
function normalize(text) {
  return text.toLowerCase().normalize("NFD")
    .replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]/g, "");
}


// =============================================================
//  4) VYKRESLENÍ
// =============================================================

const $ = id => document.getElementById(id);

// textContent, NE innerHTML – text od uživatele se nikdy nespustí jako kód
function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function render() {
  if (!server) return;

  const p = currentPeriod();
  const started = p >= 0;
  const ended = Boolean(server.reveal);
  const gameOver = state.won || ended;
  const periodGuesses = state.guesses[p] ?? [];
  const attemptsLeft = server.maxAttempts - periodGuesses.length;

  // --- hlavička ---
  $("progress").textContent =
    !started ? "Hra ještě nezačala"
    : ended  ? "Hra skončila 🎄"
    : `Nápověda ${Math.min(p + 1, server.total)} z ${server.total}`;

  // --- nápovědy (server posílá jen ty odemčené) ---
  const clues = server.clues;
  $("today-clue").textContent =
    clues.length === 0 ? "Už brzy…"
    : ended ? "🎄"
    : clues[clues.length - 1];

  const past = $("past-clues");
  past.replaceChildren();
  const lastPast = ended ? clues.length - 1 : clues.length - 2;
  for (let i = lastPast; i >= 0; i--) {
    const li = el("li", `${periodLabel(i)} `);
    li.append(el("b", clues[i]));
    past.append(li);
  }

  // --- dlaždice: nejdřív objevené, pak "?" za zbývající ---
  const tiles = $("tiles");
  tiles.replaceChildren();
  const shown = ended ? server.reveal.tiles
    : state.won && state.allTiles ? state.allTiles
    : state.found;
  shown.forEach(k => {
    const cls = "tile found" + (justFound.includes(k.id) ? " pop" : "");
    tiles.append(el("div", k.label, cls));
  });
  for (let i = shown.length; i < server.tileCount; i++) {
    tiles.append(el("div", "?", "tile"));
  }
  justFound = [];

  // --- pokusy ---
  const attempts = $("attempts");
  attempts.replaceChildren(el("span", "Pokusy:"));
  for (let i = 0; i < server.maxAttempts; i++) {
    attempts.append(el("span", undefined, "dot" + (i < periodGuesses.length ? " used" : "")));
  }

  // --- historie tipů v aktuální periodě ---
  const icons = { win: "🎁", keyword: "✅", miss: "✖️" };
  const history = $("history");
  history.replaceChildren();
  periodGuesses.forEach(g => {
    const li = el("li");
    li.append(el("span", g.text), el("span", icons[g.result]));
    history.append(li);
  });

  // --- formulář ---
  const disabled = sending || !started || gameOver || attemptsLeft <= 0;
  $("guess-input").disabled = disabled;
  $("guess-button").disabled = disabled;
  $("guess-input").placeholder =
    started && !gameOver && attemptsLeft <= 0 ? "Další pokusy po odpočtu ⏳" : "Tvůj tip…";

  // --- výhra / odhalení ---
  $("win").classList.toggle("hidden", !gameOver);
  if (state.won) {
    $("win-title").textContent = "Uhodla jsi!";
    $("win-text").textContent = `Je to ${state.answer}. Dárek můžeš dostat hned 🎁`;
  } else if (ended) {
    $("win-title").textContent = "Odhalení";
    $("win-text").textContent = `Byl to dárek: ${server.reveal.answer}. Najdeš ho pod stromečkem 🎄`;
  }

  renderTimer();
}

function renderTimer() {
  const next = $("next");
  if (!server || state.won || server.reveal) {
    next.replaceChildren();
    return;
  }
  const t = now();
  const p = currentPeriod();
  let label, target;
  if (p < 0) {
    label = "Hra začíná za";
    target = server.start;
  } else if (p + 1 >= server.total) {
    label = "Odhalení za";
    target = endTime();
  } else {
    label = "Další nápověda a pokusy za";
    target = server.start + (p + 1) * periodMs();
  }
  next.replaceChildren(`${label} `, el("b", formatDuration(target - t)));
}

function showFeedback(text, kind) {
  const f = $("feedback");
  f.textContent = text;
  f.className = "feedback " + kind;
}


// =============================================================
//  5) UDÁLOSTI
// =============================================================

$("guess-form").addEventListener("submit", async event => {
  event.preventDefault();
  if (!server || sending) return;

  const p = currentPeriod();
  const input = $("guess-input");
  const raw = input.value.trim();
  if (!normalize(raw)) return;

  const periodGuesses = state.guesses[p] ?? [];
  if (periodGuesses.length >= server.maxAttempts) return;

  // Stejný tip dvakrát za periodu pokus nespotřebuje
  if (periodGuesses.some(g => normalize(g.text) === normalize(raw))) {
    showFeedback("Tohle už jsi zkoušela 😉", "info");
    return;
  }

  // Zeptáme se serveru. "await" = počkej na odpověď, stránka mezitím nezamrzne.
  sending = true;
  render();
  let result;
  try {
    result = await sendGuess(raw);
  } catch (err) {
    console.error(err);
    showFeedback("Něco se pokazilo, zkus to znovu. Pokus se nepočítá.", "info");
    sending = false;
    render();
    return;
  }
  sending = false;

  if (result.type === "keyword") {
    const knownIds = state.found.map(k => k.id);
    const newHits = result.hits.filter(k => !knownIds.includes(k.id));
    // Už objevená stopa pokus nespotřebuje
    if (newHits.length === 0) {
      showFeedback(`„${result.hits[0].label}“ už máš objevené 👍`, "info");
      input.value = "";
      render();
      return;
    }
    state.found.push(...newHits);
    justFound = newHits.map(k => k.id);
    showFeedback(`Trefa! Nová stopa: ${newHits.map(k => k.label).join(", ")}`, "good");
  } else if (result.type === "win") {
    state.won = true;
    state.answer = result.answer;
    state.allTiles = result.tiles;
    showFeedback("🎉🎉🎉", "good");
  } else {
    showFeedback("Tohle to není… zkus jiný směr.", "bad");
  }

  periodGuesses.push({ text: raw, result: result.type });
  state.guesses[p] = periodGuesses;
  saveState();
  input.value = "";
  render();
  input.focus();
});

// Tikání: každou sekundu odpočet. Když začne nová perioda nebo skončí hra,
// zeptáme se serveru na novou nápovědu.
let lastPeriod = null;
setInterval(async () => {
  if (!server) return;
  const p = currentPeriod();
  const shouldEnd = now() >= endTime() && !server.reveal;
  if (p !== lastPeriod || shouldEnd) {
    lastPeriod = p;
    try {
      await loadServerState();
      // Hodiny serveru a prohlížeče se můžou lišit o zlomek sekundy. Když server
      // novou nápovědu ještě nepustil, zkusíme to za sekundu znovu.
      const expected = Math.min(Math.max(p + 1, 0), server.total);
      if (server.clues.length < expected) lastPeriod = null;
      showFeedback("", "info");
      render();
    } catch (err) {
      console.error(err);
    }
  } else {
    renderTimer();
  }
}, 1000);

// Start: načti stav ze serveru a vykresli
(async () => {
  try {
    await loadServerState();
    lastPeriod = currentPeriod();
    render();
  } catch (err) {
    console.error(err);
    $("today-clue").textContent = "Server neodpovídá 😕";
  }
})();
