// Demo-счёт Bybit по API-ключу. Адрес зашит: только api-demo.bybit.com, реальные деньги недоступны.
// Движок решает как раньше; здесь позиция на Bybit подтягивается к позиции бота рыночными ордерами.
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from "node:crypto";
import { D } from "../engine/accounting.js";

export const DEMO_API = "https://api-demo.bybit.com";
const PATHS = new Set(["/v5/account/wallet-balance", "/v5/position/list", "/v5/order/create", "/v5/position/set-leverage"]);

export const sign = (secret, payload) => createHmac("sha256", secret).update(payload).digest("hex");

export async function demoCall({ key, secret }, method, path, params = {}, fetchImpl = fetch) {
  if (!PATHS.has(path)) throw Error(`Запрос к Bybit Demo запрещён: ${path}`);
  const ts = String(Date.now()), recv = "5000";
  const query = method === "GET" ? new URLSearchParams(params).toString() : "";
  const body = method === "POST" ? JSON.stringify(params) : "";
  const headers = { "X-BAPI-API-KEY": key, "X-BAPI-TIMESTAMP": ts, "X-BAPI-RECV-WINDOW": recv, "X-BAPI-SIGN": sign(secret, ts + key + recv + (query || body)) };
  if (body) headers["Content-Type"] = "application/json";
  const res = await fetchImpl(DEMO_API + path + (query ? `?${query}` : ""), { method, headers, body: body || undefined, signal: AbortSignal.timeout(8e3), redirect: "error" });
  if (!res.ok) throw Error(`Bybit Demo HTTP ${res.status}`);
  const data = await res.json();
  if (data.retCode !== 0) throw Object.assign(Error(`Bybit Demo: ${data.retMsg || "ошибка"} (${data.retCode})`), { code: data.retCode });
  return data.result;
}

export async function demoWallet(creds, fetchImpl) {
  const w = (await demoCall(creds, "GET", "/v5/account/wallet-balance", { accountType: "UNIFIED" }, fetchImpl)).list?.[0] || {};
  return { equity: w.totalEquity || "0", available: w.totalAvailableBalance || "0" };
}

// shortcut: одна страница до 200 позиций; если монет больше — добавить курсор.
export const demoPositions = async (creds, fetchImpl) =>
  (await demoCall(creds, "GET", "/v5/position/list", { category: "linear", settleCoin: "USDT", limit: "200" }, fetchImpl)).list || [];

/** AES-256-GCM: ключи биржи лежат в базе только зашифрованными. */
export function sealer(secretText) {
  const k = createHash("sha256").update(String(secretText)).digest();
  return {
    seal(obj) {
      const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", k, iv);
      const enc = Buffer.concat([c.update(JSON.stringify(obj), "utf8"), c.final()]);
      return [iv, c.getAuthTag(), enc].map((b) => b.toString("base64")).join(".");
    },
    open(s) {
      const [iv, tag, enc] = s.split(".").map((p) => Buffer.from(p, "base64"));
      const d = createDecipheriv("aes-256-gcm", k, iv);
      d.setAuthTag(tag);
      return JSON.parse(Buffer.concat([d.update(enc), d.final()]).toString("utf8"));
    },
  };
}

export const saveKey = (db, keys, id, creds) =>
  db.prepare("INSERT INTO exchange_keys(account_id, data) VALUES(?,?) ON CONFLICT(account_id) DO UPDATE SET data=excluded.data").run(id, keys.seal(creds));
export function loadKey(db, keys, id) {
  const row = db.prepare("SELECT data FROM exchange_keys WHERE account_id=?").get(id);
  return row ? keys.open(row.data) : null;
}
export const maskKey = (key) => `${key.slice(0, 4)}…${key.slice(-4)}`;

/**
 * Какие ордера нужны, чтобы позиция на Bybit совпала с ботом. Трогаем только монеты, которыми торговал бот.
 * Цель округляется до шага лота; остаток меньше минимального лота не отправляем (кроме закрытия в ноль).
 */
export function planOrders(cycles, positions, instruments) {
  const want = new Map(), lev = new Map();
  for (const c of cycles) {
    if (!want.has(c.symbol)) want.set(c.symbol, D(0));
    if (c.status === "CLOSED") continue;
    want.set(c.symbol, want.get(c.symbol).plus(c.direction === "LONG" ? c.quantity : D(c.quantity).neg()));
    lev.set(c.symbol, Math.max(lev.get(c.symbol) || 1, Number(c.config.leverage) || 1));
  }
  const have = new Map(positions.map((p) => [p.symbol, p]));
  const orders = [];
  for (const [symbol, target] of want) {
    const inst = instruments.get(symbol), p = have.get(symbol);
    if (!inst || !D(inst.qtyStep || 0).gt(0)) continue;
    const step = D(inst.qtyStep);
    const now = D(p?.size || 0).times(p?.side === "Sell" ? -1 : 1);
    const goal = target.div(step).round().times(step);
    const diff = goal.minus(now);
    if (diff.isZero()) continue;
    const reduceOnly = !now.isZero() && diff.isNeg() !== now.isNeg() && diff.abs().lte(now.abs());
    if (!(reduceOnly && goal.isZero()) && diff.abs().lt(inst.minQty || step)) continue;
    orders.push({
      symbol, side: diff.isPos() ? "Buy" : "Sell", qty: diff.abs().toFixed(), reduceOnly,
      leverage: reduceOnly ? null : lev.get(symbol) || null, currentLeverage: p?.leverage,
    });
  }
  return orders;
}

/** Один круг сверки демо-счёта. Возвращает статус для интерфейса; ошибки не бросает. */
export async function syncDemo(cycles, creds, instruments, prev = {}, fetchImpl = fetch, now = Date.now()) {
  const log = [...(prev.log || [])];
  let error = null;
  try {
    const positions = await demoPositions(creds, fetchImpl);
    for (const o of planOrders(cycles, positions, instruments).slice(0, 10)) {
      try {
        if (o.leverage && String(o.leverage) !== String(o.currentLeverage)) {
          try {
            await demoCall(creds, "POST", "/v5/position/set-leverage", { category: "linear", symbol: o.symbol, buyLeverage: String(o.leverage), sellLeverage: String(o.leverage) }, fetchImpl);
          } catch (e) { if (e.code !== 110043) throw e; } // 110043 — плечо уже такое
        }
        const r = await demoCall(creds, "POST", "/v5/order/create", {
          category: "linear", symbol: o.symbol, side: o.side, orderType: "Market", qty: o.qty, reduceOnly: o.reduceOnly, positionIdx: 0,
        }, fetchImpl);
        log.push({ at: now, symbol: o.symbol, side: o.side, qty: o.qty, orderId: r.orderId });
      } catch (e) {
        error = `${o.symbol}: ${e.message}`;
        log.push({ at: now, symbol: o.symbol, side: o.side, qty: o.qty, error: e.message });
      }
    }
    const after = await demoPositions(creds, fetchImpl);
    const wallet = await demoWallet(creds, fetchImpl);
    return {
      ...prev, ...wallet, at: now, error, errorAt: error ? now : prev.errorAt, log: log.slice(-30),
      positions: after.filter((p) => D(p.size || 0).gt(0)).map((p) => ({ symbol: p.symbol, side: p.side, size: p.size, avgPrice: p.avgPrice, pnl: p.unrealisedPnl, leverage: p.leverage })),
    };
  } catch (e) {
    return { ...prev, at: now, error: e.message, errorAt: now, log: log.slice(-30) };
  }
}
