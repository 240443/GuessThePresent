// =============================================================
//  SERVER – běží na Vercelu, do prohlížeče se tenhle kód NIKDY nepošle.
//  Proto jsou tady tajná data: odpověď, skryté stopy, budoucí nápovědy.
//
//  Adresa: /api/game
//    GET  /api/game          -> stav hry (odemčené nápovědy, čas, počet stop)
//    POST /api/game {guess}  -> vyhodnocení tipu
// =============================================================

const PUZZLE = {
  // ---------- ČASOVÁNÍ (tady se nastavuje reset) ----------
  // startTime = začátek první periody, určuje i čas denního resetu.
  // "auto" = TESTOVACÍ REŽIM: hra začne, když stránku poprvé otevřeš
  //          (reset: přidej do adresy ?reset)
  //
  //   TESTOVÁNÍ:     startTime: "auto", periodMinutes: 1
  //   OSTRÝ PROVOZ:  startTime: "2026-12-14T07:00:00+01:00", periodMinutes: 24 * 60
  startTime: "2026-12-13T07:00:00+01:00",
  periodMinutes: 24 * 60,

  maxAttemptsPerPeriod: 15,

  // Výhra: tip obsahuje některou frázi, nebo se od ní liší max. o 2 překlepy
  answer: {
    label: "Novellista Citrus Affair",
    accept: ["novellista citrus affair", "citrus affair"],
  },

  // Skryté stopy (dlaždice). Zazelená se, když tip ZAČÍNÁ některým kmenem.
  // Většina nápověd přímo odpovídá nějaké stopě (citron -> Citrus, fancy -> Niche...),
  // Voňavka, Sklo a Novellista se musí odvodit.
  keywords: [
    // --- co to je ---
    { id: "vonavka",    label: "Voňavka",    stems: ["vonav", "parfem", "vune", "vonn", "toaletn", "kolinsk", "edp", "edt", "kosmet", "sprej"] },
    { id: "kuze",       label: "Kůže",       stems: ["kuz", "pokozk", "zapest", "telo"] },
    { id: "sklo",       label: "Sklo",       stems: ["sklo", "sklen", "flakon", "lahev", "lahv", "kristal"] },
    { id: "niche",      label: "Niche",      stems: ["niche", "nisov", "fancy", "luxus", "exkluziv", "premi", "elegan"] },
    { id: "unisex",     label: "Unisex",     stems: ["unisex", "neutral"] },
    // --- jak voní (tóny parfému) ---
    { id: "citrus",     label: "Citrus",     stems: ["citrus", "citron", "mandarin", "bergamot", "grep", "pomeranc", "limet", "kysel"] },
    { id: "svezi",      label: "Svěží",      stems: ["svez", "osvez", "fresh", "lehk", "vzdusn"] },
    { id: "kvetiny",    label: "Květiny",    stems: ["kvet", "ruz", "jasmin", "floral"] },
    { id: "zazvor",     label: "Zázvor",     stems: ["zazvor", "koren", "ginger"] },
    { id: "drevo",      label: "Dřevo",      stems: ["drev", "santal", "sandal", "cedr"] },
    { id: "pizmo",      label: "Pižmo",      stems: ["pizm", "musk"] },
    // --- atmosféra ---
    { id: "italie",     label: "Itálie",     stems: ["ital", "amalf", "sicil", "capri", "toskan", "neapol", "benat", "milan"] },
    { id: "more",       label: "Moře",       stems: ["more", "pobrez", "plaz", "dovolen", "pristav", "vln"] },
    { id: "leto",       label: "Léto",       stems: ["leto", "letn", "slun"] },
    { id: "afera",      label: "Aféra",      stems: ["afer", "affair", "romanek", "milenec", "nevera", "skandal", "laska", "romant", "flirt", "vasniv"] },
    // --- jméno ---
    { id: "roman",      label: "Román",      stems: ["roman", "kniha", "knizk", "spisovat", "novela", "literat", "pribeh", "cten"] },
    { id: "goethe",     label: "Goethe",     stems: ["goethe", "gete", "mignon", "basen", "basnik"] },
    { id: "notino",     label: "Notino",     stems: ["notin"] },
    { id: "novellista", label: "Novellista", stems: ["novellist", "novelist"] },
  ],

  // Jedna nápověda na periodu, v tomhle pořadí. Počet nápověd = délka hry.
  clues: [
    "kůže", "fancy", "citron", "kapky", "nos", "svěží",
    "Itálie", "aféra", "Amalfi", "spisovatel", "Notino", "Mignon",
  ],
};


// ---------- Čas ----------

function getStart(clientStart) {
  if (PUZZLE.startTime === "auto") {
    const n = Number(clientStart);
    return Number.isFinite(n) && n > 0 ? n : Date.now();
  }
  return Date.parse(PUZZLE.startTime);
}

function timeline(now, start) {
  const periodMs = PUZZLE.periodMinutes * 60 * 1000;
  const total = PUZZLE.clues.length;
  const end = start + total * periodMs;
  const period = Math.floor((now - start) / periodMs); // záporné = ještě nezačala
  const unlockedCount = Math.min(Math.max(period + 1, 0), total);
  return { periodMs, total, end, period, unlockedCount, ended: now >= end };
}


// ---------- Porovnávání textu (stejné jako v kroku 1) ----------

function normalize(text) {
  return String(text)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]/g, "");
}

function levenshtein(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) =>
    [i, ...new Array(b.length).fill(0)]
  );
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
  }
  return dp[a.length][b.length];
}

function matchesStem(guess, stem) {
  if (guess.startsWith(stem)) return true;
  if (stem.length < 5 || guess.length < stem.length - 1) return false;
  for (const len of [stem.length - 1, stem.length, stem.length + 1]) {
    if (levenshtein(guess.slice(0, len), stem) <= 1) return true;
  }
  return false;
}

function matchesAnswer(g) {
  return PUZZLE.answer.accept.some(a => {
    const n = normalize(a);
    return g.includes(n) || (n.length >= 10 && levenshtein(g, n) <= 2);
  });
}

function evaluateGuess(raw) {
  const g = normalize(raw);
  if (!g) return { type: "miss" };
  if (matchesAnswer(g)) return { type: "win" };
  const hits = PUZZLE.keywords.filter(k =>
    k.stems.some(s => matchesStem(g, normalize(s)))
  );
  return hits.length > 0 ? { type: "keyword", hits } : { type: "miss" };
}


// ---------- Obsluha požadavků ----------
// Vercel zavolá tuhle funkci pro každý požadavek na /api/game.
// req = co přišlo z prohlížeče, res = co pošleme zpátky.

export default function handler(req, res) {
  res.setHeader("Cache-Control", "no-store"); // vždy čerstvá data, nic necachovat

  const now = Date.now(); // čas serveru – hráčka ho změnou hodin v telefonu neobejde

  if (req.method === "GET") {
    const start = getStart(req.query.start);
    const t = timeline(now, start);

    const body = {
      now,
      start,
      periodMinutes: PUZZLE.periodMinutes,
      total: t.total,
      maxAttempts: PUZZLE.maxAttemptsPerPeriod,
      tileCount: PUZZLE.keywords.length,
      clues: PUZZLE.clues.slice(0, t.unlockedCount), // jen odemčené!
    };
    // Odpověď a všechny stopy pošleme až po konci hry
    if (t.ended) {
      body.reveal = {
        answer: PUZZLE.answer.label,
        tiles: PUZZLE.keywords.map(k => ({ id: k.id, label: k.label })),
      };
    }
    return res.status(200).json(body);
  }

  if (req.method === "POST") {
    const guess = String(req.body?.guess ?? "").slice(0, 60);
    const t = timeline(now, getStart(req.body?.start));

    if (t.period < 0 || t.ended) {
      return res.status(400).json({ error: "Hra teď neběží" });
    }

    const result = evaluateGuess(guess);

    // Uvidíš ve Vercel dashboardu v záložce Logs
    console.log(`[tip] nápověda ${t.period + 1}: "${guess}" -> ${result.type}`);

    const body = { type: result.type };
    if (result.type === "keyword") {
      body.hits = result.hits.map(k => ({ id: k.id, label: k.label })); // kmeny neposíláme
    }
    if (result.type === "win") {
      body.answer = PUZZLE.answer.label;
      body.tiles = PUZZLE.keywords.map(k => ({ id: k.id, label: k.label }));
    }
    return res.status(200).json(body);
  }

  res.status(405).json({ error: "Povolené jsou jen GET a POST" });
}
