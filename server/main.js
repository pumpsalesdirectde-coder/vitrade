// Точка входа: база, фоновый движок и HTTP-сервер в одном процессе.
// Локально слушает 127.0.0.1:4180. На хостинге (Render) задаются PORT, VITRADE_HOST=0.0.0.0,
// VITRADE_PUBLIC_URL и VITRADE_DB на постоянном диске.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openDatabase } from "./db.js";
import { startRunner } from "./runner.js";
import { createApi } from "./http.js";
import { guardedFetch } from "./net.js";
import { migrateAuth } from "./auth.js";
import { migrateWallet } from "./wallet.js";
import { createRangePaperService } from "./range-paper/service.js";
import { sealer } from "./exchange/bybit-demo.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const env = process.env;
const port = Number(env.PORT || env.VITRADE_PORT || 4180);
const host = env.VITRADE_HOST || "127.0.0.1";
const dbPath = env.VITRADE_DB || resolve(root, "data", "vitrade.sqlite");
mkdirSync(dirname(dbPath), { recursive: true });

// Секрет шифрования API-ключей: KEYS_SECRET или файл рядом с базой (создаётся один раз).
const secretFile = resolve(dirname(dbPath), "keys.secret");
if (!env.KEYS_SECRET && !existsSync(secretFile)) writeFileSync(secretFile, randomBytes(32).toString("hex"), { mode: 0o600 });
const keys = sealer(env.KEYS_SECRET || readFileSync(secretFile, "utf8").trim());

const db = openDatabase(dbPath);
migrateAuth(db);
migrateWallet(db);
const offline = env.VITRADE_OFFLINE === "1";
const rangePaper = createRangePaperService(db, { fetcher: guardedFetch, offline });
const stopPaper = rangePaper.start();
const stop = startRunner(db, guardedFetch, { offline, paperCycles: rangePaper.cycles, keys });
const server = createApi({
  db, keys, fetcher: guardedFetch, webRoot: resolve(root, "web", "dist"), port, rangePaper,
  publicUrl: (env.VITRADE_PUBLIC_URL || env.RENDER_EXTERNAL_URL || "").replace(/\/$/, ""),
  trustProxy: env.VITRADE_TRUST_PROXY === "1" || !!env.RENDER,
  maxUsers: Number(env.VITRADE_MAX_USERS || 0),
});

server.listen(port, host, () => console.log(`MIVTrade: http://${host}:${port}`));

function shutdown() {
  stopPaper();
  stop();
  server.close();
  setTimeout(() => {
    db.close();
    process.exit(0);
  }, 300);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
