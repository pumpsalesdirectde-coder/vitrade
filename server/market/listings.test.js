import { test } from "node:test";
import assert from "node:assert/strict";
import { baseCoin, collectListings, exchangesOf, LISTING_URLS } from "./listings.js";
import { guardedFetch } from "../net.js";

test("base coin strips USDT and the 1000x multiplier", () => {
  assert.equal(baseCoin("1000PEPEUSDT"), "PEPE");
  assert.equal(baseCoin("10000SATSUSDT"), "SATS");
  assert.equal(baseCoin("BTCUSDT"), "BTC");
  assert.equal(baseCoin("1INCHUSDT"), "1INCH");
});

test("listings keep the previous list when an exchange fails", async () => {
  const fetcher = async (url) => {
    if (url.includes("binance")) return { ok: true, json: async () => ({ symbols: [{ contractType: "PERPETUAL", quoteAsset: "USDT", status: "TRADING", baseAsset: "1000PEPE" }] }) };
    throw Error("down");
  };
  const l = await collectListings(fetcher, { sets: { okx: ["PEPE"] } });
  assert.deepEqual(l.sets, { binance: ["PEPE"], okx: ["PEPE"] });
  assert.deepEqual(exchangesOf("1000PEPEUSDT", l).sort(), ["binance", "okx"]);
});

test("network policy allows only the listing endpoints of other exchanges", async () => {
  for (const u of LISTING_URLS) await assert.doesNotReject(async () => { try { await guardedFetch(u, { signal: AbortSignal.abort() }); } catch (e) { if (/политикой/.test(e.message)) throw e; } });
  await assert.rejects(guardedFetch("https://fapi.binance.com/fapi/v1/order"), /политикой/);
});
