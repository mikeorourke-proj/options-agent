/* series-close-background.mjs — records one full-session row per grade A
   and B fund into the ledger store's series/<TK> documents (0.46.6).
   Same chain fetch and the same analyzeChain as the app, so a row written
   here and a row written by a run are measured the same way. */
import { getStore } from "@netlify/blobs";
import { ETF_UNIVERSE } from "../../src/data/etf-universe.js";
import { analyzeChain } from "../../src/lib/vol.js";

const nyDate = (d = new Date()) => d.toLocaleDateString("en-CA", { timeZone: "America/New_York" });

export default async () => {
  const base = process.env.URL || process.env.DEPLOY_PRIME_URL || "https://0ptions-agent.netlify.app";
  const store = getStore("tactical-ledger");
  const date = nyDate();
  const funds = ETF_UNIVERSE.filter(e => /^[AB]$/.test(e.liq) && !e.lev).map(e => e.t);
  const done = [], failed = [];
  for (const tk of funds) {
    try {
      const q = await (await fetch(`${base}/.netlify/functions/mkt?route=quote&ticker=${tk}`)).json();
      const spot = q?.price;
      if (!(spot > 0)) throw new Error("no price");
      const ch = await (await fetch(`${base}/.netlify/functions/mkt?route=chain&ticker=${tk}&spot=${spot}`)).json();
      const v = analyzeChain(tk, ch?.contracts || [], spot);
      const k = `series/${tk}`;
      const doc = (await store.get(k, { type: "json" })) || { ticker: tk, days: {} };
      doc.days[date] = {
        date, asOf: new Date().toISOString(), final: true, source: "close-job",
        grade: null, put25: v.put25 ?? null, call25: v.call25 ?? null,
        skewRatio: v.put25 > 0 && v.call25 > 0 ? +(v.put25 / v.call25).toFixed(3) : null,
        iv30: v.iv30 ?? null, rr25: v.rr25 ?? null,
        putVol: v.putVolToday ?? null, callVol: v.callVolToday ?? null,
        putOI: v.putOI ?? null, callOI: v.callOI ?? null,
      };
      const keep = Object.keys(doc.days).sort().slice(-400);
      doc.days = Object.fromEntries(keep.map(d => [d, doc.days[d]]));
      await store.setJSON(k, doc);
      done.push(tk);
    } catch (e) { failed.push(`${tk}: ${e.message}`); }
  }
  await store.setJSON(`series-runs/${date}`, { date, at: new Date().toISOString(), done, failed });
};
