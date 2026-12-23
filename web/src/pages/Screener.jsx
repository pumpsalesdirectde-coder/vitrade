import { useMemo, useState } from "react";
import { usePoll } from "../api.js";
import Hint from "../ui/Hint.jsx";
import { STRATEGY, coin, duration, money, pct, price, signed, tone, when } from "../format.js";

const STAGES = ["PUMP", "EARLY", "FLIP", "DUMP", "CRASH"];
// стратегия бота → стадия, по которой она входит
const STAGE_OF = { PUMP: "PUMP", EARLY: "EARLY", FLIP: "FLIP", FLIP_RISK: "FLIP", DUMP: "DUMP", DUMP_ACCEL: "DUMP", DUMP_REBOUND: "DUMP", CRASH: "CRASH" };
const EX = [["bybit", "BY", "Bybit"], ["binance", "BN", "Binance"], ["okx", "OK", "OKX"], ["bitget", "BG", "Bitget"], ["bingx", "BX", "BingX"]];

const direction = (stage) => (stage === "CRASH" ? "LONG" : "SHORT");
// те же правила, что coinPasses на сервере
const filterFail = (x) => x.symbolType === "innovation" ? "инновационная зона Bybit"
  : typeof x.btcCorr === "number" && x.btcCorr >= 0 && x.btcCorr < 0.2 ? `слабая связь с BTC (${x.btcCorr.toFixed(2)})` : "";
// сила: величина пампа (50% = 100), для отскока — глубина обвала
const strength = (x) => Math.max(0, Math.min(100, Math.round(((x.stage === "CRASH" ? x.stageDrop : x.stagePump) || 0) * 200)));
const rocket = (x) => Number(x.change) >= 50 || Number(x.accelerationGainPct) >= 10;

function AiChip({ v, stage }) {
  if (!v || v.seeded || v.stage !== stage) return <span className="muted">—</span>;
  // старую ошибку (старше 6 ч) не показываем: такую монету AI больше не спрашивает
  if (v.error) return Date.now() - v.at > 6 * 36e5 ? <span className="muted">—</span> : <span className="chip ai-chip" title={v.error}>ошибка</span>;
  const take = v.verdict === "take";
  return <span className={`chip ai-chip ${take ? "ai-take" : "ai-skip"}`} title={[v.news, ...(v.reasons || [])].filter(Boolean).join("\n")}>
    {take ? "брать" : "пропуск"} · {v.risk}
  </span>;
}

export default function Screener({ state }) {
  const { data } = usePoll("/api/market", 15000);
  const [view, setView] = useState("stages");
  const [q, setQ] = useState("");
  const [ex, setEx] = useState("");
  const held = useMemo(() => {
    const m = {};
    for (const a of state.accounts) for (const p of a.positions) (m[p.symbol] ||= []).push(a.name);
    return m;
  }, [state]);
  const watched = useMemo(() => {
    const s = new Set();
    for (const a of state.accounts) if (!a.archived) for (const b of a.bots) if (b.enabled && b.config.mode === "auto")
      for (const [k, on] of Object.entries(b.config.stages || {})) if (on && STAGE_OF[k]) s.add(STAGE_OF[k]);
    return s;
  }, [state]);
  const quotes = data?.quotes || [];
  const now = Date.now();
  const live = (x) => !!x.stage && now - (x.stageAt || 0) < 42e5;
  const signals = quotes.filter(live);
  const botTakes = (x) => live(x) && watched.has(x.stage) && !filterFail(x);
  const counts = Object.fromEntries(STAGES.map((s) => [s, quotes.filter((x) => x.stage === s).length]));
  const rows = quotes
    .filter((x) => (view === "stages" ? !!x.stage : view === "rsi" ? x.eligible : view === "movers" ? Math.abs(Number(x.change)) >= 10 : STAGES.includes(view) ? x.stage === view : true))
    .filter((x) => !q || x.symbol.includes(q.toUpperCase()))
    .filter((x) => !ex || x.ex?.includes(ex));

  return (
    <div className="screener">
      <section className="panel checker-hero">
        <div className="hero-main">
          <span className="muted small"><i className={`dot ${data?.health?.status === "connected" ? "live" : "off"}`} /> Рынок сейчас</span>
          <div className="hero-count"><b>{signals.length}</b><span>монет со стадией<small className="muted">обновлено {when(data?.health?.at)}, охват {quotes.length} монет</small></span></div>
        </div>
        <div className="hero-tiles">
          <div><b>{signals.filter((x) => direction(x.stage) === "LONG").length}</b><span>Лонг</span></div>
          <div><b>{signals.filter((x) => direction(x.stage) === "SHORT").length}</b><span>Шорт</span></div>
          <div title="Монеты, которые сейчас может взять хотя бы один ваш авто-бот"><b>{signals.filter(botTakes).length}</b><span>Возьмут боты</span></div>
          <div title="Теневой AI: проверка новостей по монетам, которые прошли правила"><b>{signals.filter((x) => x.aiVerdict?.verdict === "take" && x.aiVerdict.stage === x.stage).length}</b><span>AI: брать</span></div>
        </div>
      </section>

      <section className="panel">
        <div className="stage-strip">
          {STAGES.map((s) => (
            <button key={s} className={`stage-card ${view === s ? "on" : ""}`} onClick={() => setView(view === s ? "stages" : s)}>
              <span>{STRATEGY[s].name}</span>
              <b>{counts[s]}</b>
              <small>{STRATEGY[s].about}</small>
            </button>
          ))}
        </div>
      </section>

      <section className="panel">
        <header className="panel-head">
          <div className="seg" role="group" aria-label="Выборка">
            {[["stages", "Со стадией"], ["movers", "Движение 10%+"], ["rsi", "Топ-50 для RSI"], ["all", "Все"]].map(([k, l]) => (
              <button key={k} aria-pressed={view === k} onClick={() => setView(k)}>{l}</button>
            ))}
          </div>
          <div className="seg" role="group" aria-label="Биржа">
            {EX.map(([k, , l]) => <button key={k} aria-pressed={ex === k} onClick={() => setEx(ex === k ? "" : k)}>{l}</button>)}
          </div>
          <input className="search" placeholder="Монета" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Поиск монеты" />
        </header>
        <p className="muted small">
          Стадия пересчитывается раз в час по закрытым часовым свечам, RSI — каждые 5 минут. Значки бирж: где ещё торгуется USDT-перпетуал монеты{data && !data.listed ? " (списки бирж загружаются)" : ""}.
          {" "}✓ — монету сейчас может взять ваш авто-бот, ⚠ — её отсекает фильтр рискованных монет, 🚀 — монета резко растёт (24 ч ≥ 50% или 10% за час), шорт опасен.
          Колонка AI — теневой вердикт по новостям, на сделки не влияет.
        </p>
        {rows.length === 0 ? <p className="empty-line">{data ? "Под этот фильтр сейчас монет нет." : "Загрузка рынка…"}</p> : (
          <div className="table-wrap">
            <table className="grid-table checker">
              <thead>
                <tr><th>#</th><th>Монета</th><th>Биржи</th><th>Напр.</th><th><Hint term="stage">Стадия</Hint></th><th>Сила</th><th>AI</th><th className="num"><Hint term="funding">Фандинг</Hint></th><th className="num">24 ч</th><th className="num"><Hint term="turnover">Оборот</Hint></th><th className="num">В сигнале</th></tr>
              </thead>
              <tbody>
                {rows.slice(0, 300).map((x, i) => {
                  const s = strength(x), fail = filterFail(x);
                  return (
                    <tr key={x.symbol}>
                      <td className="muted">{i + 1}</td>
                      <td><strong title={`Цена ${price(x.mark)}, корреляция с BTC ${typeof x.btcCorr === "number" ? x.btcCorr.toFixed(2) : "—"}${x.rsi !== undefined && x.eligible ? `, RSI ${x.rsi.toFixed(0)}` : ""}`}>{coin(x.symbol)}</strong>{held[x.symbol] && <i className="dot live held" title={`Открыта на счетах: ${held[x.symbol].join(", ")}`} />}</td>
                      <td><span className="ex-badges">{EX.map(([k, short, l]) => <span key={k} className={x.ex?.includes(k) ? "on" : ""} title={`${l}: ${x.ex?.includes(k) ? "есть" : "нет"}`}>{short}</span>)}</span></td>
                      <td>{x.stage ? <span className={`chip dir-${direction(x.stage)}`}>{direction(x.stage)}</span> : <span className="muted">—</span>}</td>
                      <td>{x.stage ? <span className={`chip stage-${x.stage}`}>{STRATEGY[x.stage].short}</span> : <span className="muted">—</span>}{rocket(x) && <span className="rocket" title={`Резкий рост: 24 ч ${signed(x.change, 1, "%")}`}>🚀</span>}</td>
                      <td>{x.stage ? <span className="strength" title={`Сила ${s}: ${x.stage === "CRASH" ? "обвал" : "памп"} ${pct(((x.stage === "CRASH" ? x.stageDrop : x.stagePump) || 0) * 100, 0)}, от вершины ${pct((x.stageDrop || 0) * 100, 1)}`}>
                        <span className="mark" title={fail ? `Фильтр: ${fail}` : botTakes(x) ? "Может взять ваш авто-бот" : ""}>{fail ? "⚠" : botTakes(x) ? "✓" : "–"}</span>
                        <span className="bar"><i style={{ width: `${s}%` }} /></span><b>{s}</b>
                      </span> : <span className="muted">—</span>}</td>
                      <td><AiChip v={x.aiVerdict} stage={x.stage} /></td>
                      <td className={`num ${tone(-x.fundingRate)}`}>{x.fundingRate !== undefined ? <>{signed(Number(x.fundingRate) * 100, 4, "%")}<small className="muted">/{x.intervalHours}ч</small></> : "—"}</td>
                      <td className={`num ${tone(x.change)}`}>{signed(x.change, 1, "%")}</td>
                      <td className="num">{money(Number(x.turnover) / 1e6, 1, "")} млн $</td>
                      <td className="num">{x.stage && x.stageSince ? duration(x.stageSince) : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
