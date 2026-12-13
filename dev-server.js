// =============================================================
//  Lokální testovací server – jen pro tvůj počítač, na Vercelu se nepoužívá.
//
//  Spuštění (potřebuješ nainstalovaný Node.js):
//      node dev-server.js
//  a otevři http://localhost:3000
//
//  Dělá totéž co Vercel: posílá soubory (index.html, app.js...) a požadavky
//  na /api/game předá funkci z api/game.js.
// =============================================================

import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = 3000;
const TYPES = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript" };
const PUBLIC = ["/index.html", "/style.css", "/app.js"]; // nic jiného neposíláme

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);

  // --- API ---
  if (url.pathname === "/api/game") {
    // Doplníme pomocníky, které Vercel dává funkcím automaticky
    req.query = Object.fromEntries(url.searchParams);
    let raw = "";
    for await (const chunk of req) raw += chunk;
    try { req.body = raw ? JSON.parse(raw) : {}; } catch { req.body = {}; }
    res.status = code => { res.statusCode = code; return res; };
    res.json = data => {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(data));
    };
    // Při každém požadavku načteme api/game.js znovu – změny se projeví bez restartu
    const { default: handler } = await import(`./api/game.js?v=${Date.now()}`);
    return handler(req, res);
  }

  // --- Statické soubory ---
  const file = url.pathname === "/" ? "/index.html" : url.pathname;
  if (!PUBLIC.includes(file)) {
    res.statusCode = 404;
    return res.end("Nenalezeno");
  }
  res.setHeader("Content-Type", TYPES[path.extname(file)] + "; charset=utf-8");
  res.end(await readFile(path.join(ROOT, file)));
}).listen(PORT, () => {
  console.log(`Běží na http://localhost:${PORT}  (ukončení: Ctrl+C)`);
});
