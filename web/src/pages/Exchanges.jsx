import { useState } from "react";
import { post } from "../api.js";
import { money, signed, tone, when } from "../format.js";
import Hint from "../ui/Hint.jsx";

const EXCHANGES = [
  { id: "bybit", name: "Bybit", status: "ready", note: "Цены, свечи и фандинг USDT-перпетуалов подключены. Demo-счёт подключается по API-ключу: бот торгует на демо-счёте Bybit." },
  { id: "okx", name: "OKX", status: "planned", note: "Публичные данные и Demo-режим — в плане работ." },
  { id: "binance", name: "Binance", status: "planned", note: "Публичные данные — в плане работ." },
  { id: "bitget", name: "Bitget", status: "planned", note: "Публичные данные — в плане работ." },
  { id: "bingx", name: "BingX", status: "planned", note: "Публичные данные — в плане работ." },
  { id: "hyperliquid", name: "Hyperliquid", status: "planned", note: "Публичные данные — в плане работ." },
];

function AccountRow({ a, refresh, onPick, setErr }) {
  const [edit, setEdit] = useState(false);
  const [name, setName] = useState(a.name);
  const act = async (path, data) => {
    try {
      await post(`/api/accounts/${a.id}/${path}`, data);
      setErr("");
      setEdit(false);
      refresh();
    } catch (e) {
      setErr(`${a.name}: ${e.message}`);
    }
  };
  const remove = async () => {
    const name = prompt(`Удалить счёт «${a.name}» полностью? Будут удалены ${a.bots.length} ботов, ${a.positions.length} открытых позиций и вся история сделок. Открытые позиции не закрываются по рынку. Для подтверждения введите точное название счёта:`);
    if (name === null) return;
    if (name !== a.name) { setErr('Название не совпадает — счёт не удалён'); return; }
    try {
      await post(`/api/accounts/${a.id}/delete`, { name });
      setErr('');
      refresh();
    } catch (e) {
      setErr(`${a.name}: ${e.message}`);
    }
  };
  // нажатие на счёт открывает его ботов
  const open = () => {
    if (a.archived || edit) return;
    onPick(a.id);
    location.hash = "#/bots";
  };
  const pnlPct = (Number(a.net) / Number(a.initial)) * 100;
  return (
    <tr className={a.archived ? "archived" : "clickable"} onClick={(e) => !e.target.closest("button, a, input, form") && open()}>
      <td>
        {edit ? (
          <form className="inline-form" onSubmit={(e) => { e.preventDefault(); act("rename", { name }); }}>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={64} autoFocus aria-label="Название счёта" />
            <button className="primary">Сохранить</button>
            <button type="button" className="ghost" onClick={() => setEdit(false)}>Отмена</button>
          </form>
        ) : <><button className="coin-link" onClick={open} disabled={a.archived} title="Открыть ботов этого счёта"><strong>{a.name}</strong></button>{a.archived && <span className="chip">в архиве</span>}<small className="sub muted">открыт {when(a.createdAt)}</small></>}
      </td>
      <td>{a.mode === "demo"
        ? <><span className="chip">Demo</span><small className="sub muted" title={a.demo?.error || ""}>{a.demo?.error ? <span className="down">ошибка: {a.demo.error}</span> : a.demo?.at ? `Bybit: ${money(a.demo.equity)}, сверено ${when(a.demo.at)}` : "ждёт первой сверки"}</small></>
        : <span className="chip paper-chip">Paper</span>}</td>
      <td className="num">{money(a.equity)}</td>
      <td className={`num ${tone(a.net)}`}><b>{signed(a.net)}</b></td>
      <td className={`num ${tone(a.net)}`}>{signed(pnlPct, 2, "%")}</td>
      <td className={`num ${tone(a.unrealized)}`}>{signed(a.unrealized)}</td>
      <td className="num">{a.bots.length}</td>
      <td className="num">{a.positions.length}</td>
      <td>
        <div className="row-actions">
          {!a.archived && <><a className="btn ghost" href="#/bots" onClick={() => onPick(a.id)}>Боты</a><a className="btn ghost" href="#/overview" onClick={() => onPick(a.id)}>Обзор</a></>}
          {!edit && <button className="ghost" onClick={() => setEdit(true)}>Переименовать</button>}
          {a.archived
            ? <button onClick={() => act("restore")}>Вернуть из архива</button>
            : <button className="ghost danger-text" onClick={() => confirm(`Отправить счёт «${a.name}» в архив? Боты остановятся, история сохранится.`) && act("archive")}>В архив</button>}
          {!edit && <button className="ghost danger-text" onClick={remove}>Удалить полностью</button>}
        </div>
      </td>
    </tr>
  );
}

export default function Exchanges({ state, refresh, onPick }) {
  const [form, setForm] = useState({ name: "", initial: "10000", apiKey: "", apiSecret: "" });
  const [open, setOpen] = useState(false); // false | "paper" | "demo"
  const [err, setErr] = useState("");
  const active = state.accounts.filter((a) => !a.archived);
  const create = async (e) => {
    e.preventDefault();
    try {
      const { id } = await post("/api/accounts", { ...form, exchange: "bybit", mode: open });
      setOpen(false);
      setForm({ name: "", initial: "10000", apiKey: "", apiSecret: "" });
      setErr("");
      onPick(id);
      refresh();
    } catch (x) {
      setErr(x.message);
    }
  };
  const removeExchange = async (exchange) => {
    const accounts = state.accounts.filter((a) => a.exchange === exchange.id);
    const name = prompt(`Удалить все ${accounts.length} счётов Bybit вместе с ботами, открытыми позициями и всей историей? Позиции не закрываются по рынку. Для подтверждения введите Bybit:`);
    if (name === null) return;
    if (name !== 'Bybit') { setErr('Подтверждение не совпало — счета не удалены'); return; }
    try {
      await post('/api/exchanges/bybit/delete', { confirm: name });
      setErr('');
      onPick('');
      refresh();
    } catch (e) { setErr(e.message); }
  };

  return (
    <div className="exchanges">
      <div className="tiles three">
        <div className="tile"><span>Всего счетов</span><b>{state.accounts.length}</b><small>в архиве {state.accounts.length - active.length}</small></div>
        <div className="tile"><span>Paper</span><b>{active.filter((a) => a.mode !== "demo").length} <small>из {state.limits.accounts}</small></b><small>виртуальный капитал, реальные цены</small></div>
        <div className="tile"><span>Demo</span><b>{active.filter((a) => a.mode === "demo").length}</b><small>демо-счета Bybit по API-ключу</small></div>
      </div>

      {EXCHANGES.map((x) => (
        <section key={x.id} className={`panel exchange ${x.status}`}>
          <header className="panel-head">
            <div className="ex-name">
              <b className="ex-logo">{x.name}</b>
              <span className={`state ${x.status === "ready" ? "live" : "off"}`}>{x.status === "ready" ? "Данные подключены" : "Скоро"}</span>
            </div>
            {x.status === "ready" && <div className="row-actions">
              {!open && <><button className="primary" onClick={() => setOpen("demo")}>Подключить demo-счёт</button><button onClick={() => setOpen("paper")}>Открыть paper-счёт</button></>}
            </div>}
          </header>
          <p className="muted small">{x.note}</p>
          {x.status === "ready" && (
            <>
              {open && (
                <form className="create-account" onSubmit={create}>
                  {open === "demo" && <p className="muted small" style={{ gridColumn: "1/-1" }}>
                    На bybit.com переключитесь в режим Demo Trading, откройте профиль → API и создайте системный ключ с правами «Ордера» и «Позиции» для USDT-контрактов. Ключ основного счёта не подойдёт: приложение ходит только на api-demo.bybit.com, реальные деньги ему недоступны. Капитал счёта берётся с демо-баланса Bybit. Бот сам выравнивает позиции по своим монетам: если закрыть их вручную на Bybit, бот откроет их снова.
                  </p>}
                  <label>Название<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required maxLength={64} placeholder="Например: Шорт стадии x3" autoFocus /></label>
                  {open === "demo"
                    ? <>
                      <label>API Key<input value={form.apiKey} onChange={(e) => setForm({ ...form, apiKey: e.target.value })} required autoComplete="off" spellCheck={false} /></label>
                      <label>API Secret<input type="password" value={form.apiSecret} onChange={(e) => setForm({ ...form, apiSecret: e.target.value })} required autoComplete="new-password" /></label>
                    </>
                    : <label>Стартовый капитал, USDT<input className="num" inputMode="decimal" value={form.initial} onChange={(e) => setForm({ ...form, initial: e.target.value })} /></label>}
                  <button className="primary">{open === "demo" ? "Проверить ключ и подключить" : "Открыть счёт"}</button>
                  <button type="button" className="ghost" onClick={() => setOpen(false)}>Отмена</button>
                </form>
              )}
              {err && <div className="banner">{err}</div>}
              <div className="table-wrap">
                <table className="grid-table">
                  <thead><tr><th>Счёт</th><th>Режим</th><th className="num"><Hint term="equity">Капитал</Hint></th><th className="num"><Hint term="pnl">PnL</Hint></th><th className="num">PnL, %</th><th className="num"><Hint term="unrealized">Плавающий</Hint></th><th className="num">Ботов</th><th className="num">Позиций</th><th /></tr></thead>
                  <tbody>{state.accounts.map((a) => <AccountRow key={a.id} a={a} refresh={refresh} onPick={onPick} setErr={setErr} />)}</tbody>
                </table>
              </div>
            </>
          )}
        </section>
      ))}
    </div>
  );
}
