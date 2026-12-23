import { test } from "node:test";
import assert from "node:assert/strict";
import { openDatabase } from "../db.js";
import { DEMO_API, loadKey, planOrders, saveKey, sealer, sign, syncDemo } from "./bybit-demo.js";

const inst = new Map([["BTCUSDT", { qtyStep: "0.001", minQty: "0.001" }], ["XUSDT", { qtyStep: "1", minQty: "10" }]]);
const cyc = (symbol, direction, quantity, status = "OPEN", leverage = 5) => ({ symbol, direction, quantity, status, config: { leverage } });

test("signature follows Bybit v5 example", () => {
  // reference value computed with Python hmac: timestamp + key + recv_window + query
  assert.equal(sign("secret", "1658384314791XXXXXXXXXX5000category=option"), "a2004b073ba51362b16244df5db2f631fdebf428a53ebc525a71163cc8dee61e");
});

test("plan opens, tops up and closes to match the bot", () => {
  assert.deepEqual(planOrders([cyc("BTCUSDT", "SHORT", "0.0157")], [], inst),
    [{ symbol: "BTCUSDT", side: "Sell", qty: "0.016", reduceOnly: false, leverage: 5, currentLeverage: undefined }]);
  const top = planOrders([cyc("BTCUSDT", "SHORT", "0.05")], [{ symbol: "BTCUSDT", side: "Sell", size: "0.016", leverage: "5" }], inst);
  assert.equal(top[0].side, "Sell"); assert.equal(top[0].qty, "0.034"); assert.equal(top[0].reduceOnly, false);
  const close = planOrders([cyc("BTCUSDT", "SHORT", "0.05", "CLOSED")], [{ symbol: "BTCUSDT", side: "Sell", size: "0.05" }], inst);
  assert.deepEqual([close[0].side, close[0].qty, close[0].reduceOnly], ["Buy", "0.05", true]);
});

test("plan ignores coins the bot never traded and dust below the minimum lot", () => {
  assert.deepEqual(planOrders([], [{ symbol: "ETHUSDT", side: "Buy", size: "1" }], inst), []);
  assert.deepEqual(planOrders([cyc("XUSDT", "LONG", "4")], [], inst), []);
  assert.deepEqual(planOrders([cyc("BTCUSDT", "LONG", "0.0102")], [{ symbol: "BTCUSDT", side: "Buy", size: "0.01" }], inst), []);
});

test("keys are stored encrypted and read back", () => {
  const db = openDatabase(":memory:");
  const keys = sealer("test-secret");
  saveKey(db, keys, "a1", { key: "KEY123456789", secret: "SECRET123456789" });
  const raw = db.prepare("SELECT data FROM exchange_keys").get().data;
  assert.ok(!raw.includes("SECRET123456789"));
  assert.deepEqual(loadKey(db, keys, "a1"), { key: "KEY123456789", secret: "SECRET123456789" });
  assert.throws(() => loadKey(db, sealer("other"), "a1"));
  db.close();
});

test("sync sends a signed market order to the demo host only", async () => {
  const calls = [];
  let size = "0";
  const fetchImpl = async (url, init) => {
    const u = new URL(url);
    calls.push({ origin: u.origin, path: u.pathname, init });
    if (u.pathname === "/v5/order/create") size = JSON.parse(init.body).qty;
    const result = {
      "/v5/position/list": { list: size === "0" ? [] : [{ symbol: "BTCUSDT", side: "Sell", size, avgPrice: "100", unrealisedPnl: "0", leverage: "5" }] },
      "/v5/position/set-leverage": {},
      "/v5/order/create": { orderId: "o1" },
      "/v5/account/wallet-balance": { list: [{ totalEquity: "9990", totalAvailableBalance: "9000" }] },
    }[u.pathname];
    return { ok: true, json: async () => ({ retCode: 0, result }) };
  };
  const s = await syncDemo([cyc("BTCUSDT", "SHORT", "0.016")], { key: "K", secret: "S" }, inst, {}, fetchImpl, 1);
  assert.ok(calls.every((c) => c.origin === DEMO_API));
  const order = calls.find((c) => c.path === "/v5/order/create");
  assert.deepEqual(JSON.parse(order.init.body), { category: "linear", symbol: "BTCUSDT", side: "Sell", orderType: "Market", qty: "0.016", reduceOnly: false, positionIdx: 0 });
  assert.match(order.init.headers["X-BAPI-SIGN"], /^[0-9a-f]{64}$/);
  assert.equal(s.error, null);
  assert.equal(s.equity, "9990");
  assert.equal(s.positions[0].size, "0.016");
  assert.equal(s.log[0].orderId, "o1");
});

test("sync reports Bybit errors without throwing", async () => {
  const fetchImpl = async () => ({ ok: true, json: async () => ({ retCode: 10003, retMsg: "API key is invalid." }) });
  const s = await syncDemo([], { key: "K", secret: "S" }, inst, { keyMask: "K…K" }, fetchImpl, 5);
  assert.match(s.error, /10003/);
  assert.equal(s.keyMask, "K…K");
});
