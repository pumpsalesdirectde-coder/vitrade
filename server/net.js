// Сетевая политика: приложение ходит наружу только за публичными рыночными данными, только GET.
// Новые биржи добавляются в этот список явно.
const ALLOW = [
  { origin: "https://api.bybit.com", path: /^\/v5\/market\/(instruments-info|tickers|kline|funding\/history|mark-price-kline)$/ },
  // списки контрактов других бирж — только чтобы показать, где ещё торгуется монета
  { origin: "https://fapi.binance.com", path: /^\/fapi\/v1\/exchangeInfo$/ },
  { origin: "https://www.okx.com", path: /^\/api\/v5\/public\/instruments$/ },
  { origin: "https://api.bitget.com", path: /^\/api\/v2\/mix\/market\/contracts$/ },
  { origin: "https://open-api.bingx.com", path: /^\/openApi\/swap\/v2\/quote\/contracts$/ },
];

export async function guardedFetch(input, init = {}) {
  const u = new URL(String(input));
  const method = (init.method || "GET").toUpperCase();
  const rule = ALLOW.find((r) => r.origin === u.origin && r.path.test(u.pathname));
  if (!rule || method !== "GET" || init.body) throw Error(`Сетевой запрос запрещён политикой: ${method} ${u.origin}${u.pathname}`);
  return fetch(u, { signal: init.signal, redirect: "error" });
}
