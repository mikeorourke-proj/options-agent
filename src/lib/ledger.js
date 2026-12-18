/* ═══════════════════════════════════════════════════════════════════
   ledger.js — what the idea history records, and why each field is in it.

   Every field below exists to answer a specific question that has come up
   in design and could not be settled. Nothing is here for completeness.

     spot, band, weighted entry     did the ladder FILL? the single
                                    assumption the tool takes for free
     stop + provenance              did price stall at the wall, or go
                                    through it? the question about whether
                                    walls resist at all
     pStopped                       is the barrier model CALIBRATED? legs
                                    marked 25% should stop out a quarter of
                                    the time
     expectancy + raw + confidence  does the chain-quality shrink help or
                                    hurt the ordering?
     purity, conviction             do the two drift multipliers earn their
                                    place?
     score + parts                  do the six weights order legs better
                                    than EV/risk alone would?
     iv30, rv30, walls              enough to REPLAY the scoring from
                                    stored inputs, so an old note can be
                                    re-scored under new code

   Internal only. Nothing here appears in a published note.
   ═══════════════════════════════════════════════════════════════════ */
import RunLog from "./runlog.js";

const API = "/api/ledger";

/* A stable key per note: date plus a slug of the title. Printing the same
   note twice REPLACES its entry rather than creating a near-duplicate, which
   matters because a note is usually printed two or three times while the
   prose is being edited. */
export function ledgerKey(note) {
  /* The date is PARSED, not stripped to digits (0.43.0). "December 16, 2026"
     stripped to "162026" lost the month, so a same-titled note on 16 January
     would have replaced this one. Now "20261216". Entries already written
     under the old key keep it; only new prints use the new one. */
  const raw = note?.meta?.date;
  const t = raw ? Date.parse(raw) : NaN;
  const iso = !isNaN(t) ? new Date(t).toISOString().slice(0, 10)
            : /^\d{4}-\d{2}-\d{2}/.test(String(raw || "")) ? String(raw).slice(0, 10)
            : new Date().toISOString().slice(0, 10);
  const d = iso.replace(/-/g, "");
  const slug = (note?.meta?.title || "note").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  return `${d}-${slug}`;
}

/* Flatten the composed note into the record. Reads only what is already on
   the model — no recomputation, so the ledger cannot disagree with what was
   printed. */
export function buildRecord(note, { version } = {}) {
  const legs = (note?.themes || []).filter(t => t.etf?.tk).map(t => {
    const sh = t.etf.share, plan = t.etf.plan, tgt = t.etf.tgt;
    return {
      ticker: t.etf.tk, subject: t.subject, direction: t.direction,
      conviction: t.conviction || "medium",

      // execution — the fill-rate question
      spot: plan?.spot ?? null, execution: plan?.execution ?? null,
      rungs: (plan?.rungs || []).map(r => +Number(r.px).toFixed(4)),
      weightedEntry: plan?.entry ?? null,
      bandPct: plan?.bandPct ?? null,
      entryImprovementPct: plan?.entryImprovementPct ?? null,

      // levels — the wall-resistance question
      stop: plan?.stop ?? null, stopMode: plan?.mode ?? null,
      wall: plan?.wall ?? null, wallFrom: plan?.wallFrom ?? null,
      callWall: t.vol?.callWall ?? null, putWall: t.vol?.putWall ?? null,
      structural: tgt?.struct ?? null, structuralFrom: tgt?.structFrom ?? null,

      // scoring — the calibration questions
      score: sh?.score ?? null, expectancy: sh?.expectancy ?? null,
      expectancyRaw: sh?.expectancyRaw ?? null, evOnRisk: sh?.evOnRisk ?? null,
      pop: sh?.pop ?? null, pStopped: sh?.pStopped ?? null,
      riskPct: sh?.riskPct ?? null, riskSigma: sh?.riskSigma ?? null,
      purity: sh?.purity ?? null, purityFrom: sh?.purityFrom ?? null,
      confidence: sh?.confidence ?? null,
      parts: sh?.parts ?? null,

      // inputs — enough to replay under new code
      iv30: t.vol?.iv30 ?? null, rv30: t.vol?.rv30 ?? null,
      rr25: t.vol?.rr25 ?? null, sdPct: sh?.sdPct ?? null,

      options: (t.options || []).map(o => ({
        name: o.name, expiry: o.expiry, legs: o.legText,
        net: o.pricing?.net ?? null, risk: o.pricing?.risk ?? null,
        ev: o.econ?.ev ?? null, evRaw: o.econ?.evRaw ?? null,
        pop: o.econ?.pop ?? null, score: o.econ?.score ?? null,
      })),
    };
  });

  return {
    printedAt: new Date().toISOString(), version: version || null,
    title: note?.meta?.title || "Tactical Note", date: note?.meta?.date || null,
    holdWindow: note?.meta?.holdWindow ?? null,
    executeWindow: note?.meta?.executeWindow ?? null,
    correlation: note?.correlation
      ? { basket: note.correlation.basket, cluster: note.correlation.cluster,
          hedges: note.correlation.hedges, outliers: note.correlation.outliers,
          independentRiskPct: note.correlation.independentRiskPct,
          correlatedRiskPct: note.correlation.correlatedRiskPct }
      : null,
    excluded: note?.weakLegs || [],
    legs,
  };
}

export async function record(note, { version } = {}) {
  const key = ledgerKey(note);
  const body = JSON.stringify({ key, note: buildRecord(note, { version }) });
  /* ONE RETRY (0.44.1). 16 Dec a save failed with Netlify's generic 500
     thirteen minutes after the same key saved cleanly — a platform blip,
     not a fault in the record. A second attempt 2s later covers that; a
     record that fails twice is reported to the caller so the screen can
     say so, rather than only the run log. Still never blocks a print. */
  let last = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body });
      if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 200)}`);
      const out = await res.json();
      RunLog.info("ui", "ledger.recorded", { key, entries: out.count, ...(attempt > 1 ? { attempt } : {}) });
      return out;
    } catch (e) {
      last = String(e?.message || e);
      if (attempt === 1) { RunLog.info("ui", "ledger.retry", { key, error: last }); await new Promise(r => setTimeout(r, 2000)); }
    }
  }
  RunLog.warn("ui", "ledger.failed", { key, error: last, attempts: 2 });
  return { failed: true, error: last };
}

export async function listEntries() {
  const res = await fetch(API);
  if (!res.ok) throw new Error(`${res.status}`);
  return (await res.json()).entries || [];
}

export async function readEntry(key) {
  const res = await fetch(`${API}?key=${encodeURIComponent(key)}`);
  if (!res.ok) throw new Error(`${res.status}`);
  return res.json();
}

export async function removeEntry(key) {
  const res = await fetch(`${API}?key=${encodeURIComponent(key)}`, { method: "DELETE" });
  if (!res.ok) throw new Error(`${res.status}`);
  return res.json();
}

/* One row per LEG, which is the unit the monthly review works in — replay
   asks what happened to a position, not to a note. */
export function toCsv(records) {
  const cols = ["printedAt", "date", "title", "version", "ticker", "subject", "direction",
    "conviction", "spot", "execution", "weightedEntry", "entryImprovementPct", "bandPct",
    "stop", "stopMode", "wall", "wallFrom", "callWall", "putWall",
    "score", "expectancy", "expectancyRaw", "evOnRisk", "pop", "pStopped",
    "riskPct", "riskSigma", "purity", "confidence", "iv30", "rv30", "rr25", "sdPct"];
  const esc = v => v == null ? "" : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v);
  const rows = [cols.join(",")];
  for (const r of records)
    for (const l of r.legs || [])
      rows.push(cols.map(c => esc(c in l ? l[c] : r[c])).join(","));
  return rows.join("\n");
}


/* DAILY SERIES (0.46.4). Fire-and-forget after every chain read: the
   25-delta put/call ratio and today's options volume for the fund, keyed by
   the New York date. Never blocks the screen; a failure is logged only. */
export function recordSeries(tk, liq, v) {
  if (!tk || !v) return;
  const date = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const et = new Date(new Date().toLocaleString("en-US", { timeZone: "America/New_York" }));
  const row = {
    asOf: new Date().toISOString(), grade: liq || null,
    /* After 4:15 pm New York the session's volume is complete. */
    final: et.getHours() * 60 + et.getMinutes() >= 16 * 60 + 15,
    put25: v.put25 ?? null, call25: v.call25 ?? null,
    skewRatio: v.put25 > 0 && v.call25 > 0 ? +(v.put25 / v.call25).toFixed(3) : null,
    iv30: v.iv30 ?? null, rr25: v.rr25 ?? null,
    putVol: v.putVolToday ?? null, callVol: v.callVolToday ?? null,
    putOI: v.putOI ?? null, callOI: v.callOI ?? null,
  };
  fetch(`${API}?series=${encodeURIComponent(tk)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ date, ...row }) })
    .then(r => RunLog.info("api", "series.recorded", { tk, date, ok: r.ok, skewRatio: row.skewRatio, putVol: row.putVol, callVol: row.callVol }))
    .catch(e => RunLog.info("api", "series.failed", { tk, error: String(e?.message || e) }));
}

/* OPTIONS VOLUME AGAINST ITS 20-SESSION AVERAGE (0.46.6). Reads the fund's
   series, averages the last 20 FULL sessions before today, and returns
   today's figures beside them. Fewer than 20 full sessions → no average,
   and the note says nothing about volume. */
export async function volumeHistory(tk, today) {
  try {
    const res = await fetch(`${API}?series=${encodeURIComponent(tk)}`);
    if (!res.ok) return null;
    const doc = await res.json();
    const date = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
    const past = Object.values(doc.days || {}).filter(r => r.final && r.date < date && r.putVol != null && r.callVol != null)
      .sort((a, b) => a.date.localeCompare(b.date)).slice(-20);
    const out = { days: past.length };
    if (past.length >= 20) {
      out.putAvg = Math.round(past.reduce((s, r) => s + r.putVol, 0) / past.length);
      out.callAvg = Math.round(past.reduce((s, r) => s + r.callVol, 0) / past.length);
    }
    RunLog.info("api", "series.history", { tk, fullSessions: past.length, putAvg: out.putAvg ?? null, callAvg: out.callAvg ?? null,
      putToday: today?.putVolToday ?? null, callToday: today?.callVolToday ?? null });
    return out;
  } catch (e) { RunLog.info("api", "series.history.failed", { tk, error: String(e?.message || e) }); return null; }
}
