// На каких ещё биржах торгуется монета (USDT-перпетуалы). Публичные GET, раз в 6 часов.
const SOURCES = {
  binance: ["https://fapi.binance.com/fapi/v1/exchangeInfo",
    (d) => d.symbols.filter((x) => x.contractType === "PERPETUAL" && x.quoteAsset === "USDT" && x.status === "TRADING").map((x) => x.baseAsset)],
  okx: ["https://www.okx.com/api/v5/public/instruments?instType=SWAP",
    (d) => d.data.filter((x) => x.settleCcy === "USDT" && x.state === "live").map((x) => x.ctValCcy)],
  bitget: ["https://api.bitget.com/api/v2/mix/market/contracts?productType=USDT-FUTURES",
    (d) => d.data.filter((x) => x.symbolStatus === "normal").map((x) => x.baseCoin)],
  bingx: ["https://open-api.bingx.com/openApi/swap/v2/quote/contracts",
    (d) => d.data.filter((x) => Number(x.status) === 1).map((x) => x.asset)],
};
export const LISTING_URLS = Object.values(SOURCES).map(([u]) => u);

/** 1000PEPE, 10000SATS → PEPE, SATS: множитель в тикере у бирж разный. */
export const baseCoin = (s) => String(s).replace(/USDT$/, "").replace(/^1[0]{3,}/, "").toUpperCase();

export async function collectListings(fetcher, prev = {}) {
  const sets = { ...(prev.sets || {}) };
  await Promise.all(Object.entries(SOURCES).map(async ([ex, [url, pick]]) => {
    try {
      const res = await fetcher(url, { signal: AbortSignal.timeout(1e4) });
      if (!res.ok) return;
      sets[ex] = [...new Set(pick(await res.json()).map(baseCoin))];
    } catch { /* биржа недоступна — оставляем прошлый список */ }
  }));
  return { at: Date.now(), sets };
}

export function exchangesOf(symbol, listings) {
  const b = baseCoin(symbol);
  return Object.entries(listings?.sets || {}).filter(([, list]) => list.includes(b)).map(([ex]) => ex);
}
