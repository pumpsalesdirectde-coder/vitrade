import { test } from "node:test";
import assert from "node:assert/strict";
import { activeStages, needsVerdict, parseVerdict, tokenCost } from "./shadow.js";
import { advance, command, createBot, newAccount, DEFAULT_CONFIG } from "../engine/engine.js";

test("parseVerdict takes the last JSON object and validates fields", () => {
  assert.deepEqual(parseVerdict('Нашёл новость. {"verdict":"skip","risk":80,"news":"листинг на Binance","reasons":["катализатор"]}'),
    { verdict: "skip", risk: 80, news: "листинг на Binance", reasons: ["катализатор"] });
  assert.equal(parseVerdict('{"verdict":"maybe","risk":10}'), null);
  assert.equal(parseVerdict('{"verdict":"take","risk":150}'), null);
  assert.equal(parseVerdict("нет json"), null);
});

test("verdict is requested only for fresh signals of traded stages, once per signal", () => {
  const stages = activeStages([{ bots: [{ enabled: true, config: { mode: "auto", stages: { DUMP_ACCEL: true, PUMP: false } } },
    { enabled: false, config: { mode: "auto", stages: { FLIP: true } } }] }]);
  assert.deepEqual([...stages], ["DUMP"]);
  const now = 10 * 36e5, q = { symbol: "X", stage: "DUMP", stageAt: now - 1000 };
  assert.equal(needsVerdict(q, null, stages, now), true);
  assert.equal(needsVerdict({ ...q, stage: "FLIP" }, null, stages, now), false);
  assert.equal(needsVerdict({ ...q, stageAt: now - 5e6 }, null, stages, now), false);
  assert.equal(needsVerdict(q, { stage: "DUMP", at: now - 36e5 }, stages, now), false);
  assert.equal(needsVerdict(q, { stage: "DUMP", at: now - 7 * 36e5 }, stages, now), true);
  assert.equal(needsVerdict(q, { stage: "DUMP", at: now - 10 * 6e4, error: "credit balance is too low" }, stages, now), false);
  assert.equal(needsVerdict(q, { stage: "DUMP", at: now - 31 * 6e4, error: "credit balance is too low" }, stages, now), true, "errors are retried after 30 minutes");
  assert.equal(needsVerdict({ ...q, btcCorr: 0.1 }, null, stages, now), false, "coins the filter rejects are not asked");
  assert.equal(needsVerdict({ ...q, symbolType: "innovation" }, null, stages, now), false);
});

test("open stage trade picks up a late shadow verdict without changing trading", () => {
  const a = newAccount("ai", "local", "AI", "market", 0);
  const b = createBot(a, { ...DEFAULT_CONFIG, mode: "auto", stages: { ...DEFAULT_CONFIG.stages, DUMP_ACCEL: true },
    steps: 7, entryPct: "12.5", orderPcts: Array(8).fill("12.5") }, 0);
  command(a, b.id, "start", {}, 0);
  const q = (now, extra) => ({ XUSDT: { symbol: "XUSDT", mark: "100", bid: "100", ask: "100", at: now, source: "market", turnover: "1", stage: "DUMP", stageAt: 36e5, ...extra } });
  advance(a, q(36e5 + 1), 36e5 + 1);
  assert.equal(a.cycles[0].ai, undefined);
  advance(a, q(36e5 + 60e3, { aiVerdict: { verdict: "skip", risk: 75, news: "n", reasons: [], stage: "DUMP", at: 36e5 + 50e3 } }), 36e5 + 60e3);
  assert.equal(a.cycles[0].ai.verdict, "skip");
  assert.equal(a.cycles[0].status, "OPEN");
});

test("token cost uses Haiku 5.5 prices", () => {
  assert.ok(Math.abs(tokenCost({ inTok: 1e6, outTok: 1e6 }) - 0.6) < 1e-12);
});
