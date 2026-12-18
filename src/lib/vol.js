/* ═══════════════════════════════════════════════════════════════════
   vol.js — options chain analytics

   Everything here is arithmetic on the chain. No model involvement:
   these numbers appear in a published note and must be reproducible
   and auditable.

   Filtering discipline matters more than the formulas. The probe
   returned a TLT 0DTE $67 call with delta 0.99 and IV of 492% — deep
   ITM near-expiry contracts carry garbage vols and will poison any
   average that does not exclude them.
   ═══════════════════════════════════════════════════════════════════ */
import RunLog from "./runlog.js";

const DAY = 864e5;
export const dte = (expiry, from = new Date()) =>
  Math.round((new Date(expiry + "T00:00:00Z") - from) / DAY);

/* Contracts usable for analytics: priced, with greeks, sane IV, and
   not so far ITM/OTM that the vol is meaningless. */
function usable(contracts, now) {
  return contracts.filter(c => {
    const g = c.greeks, d = c.details;
    if (!g || !d || typeof g.delta !== "number") return false;
    const iv = c.implied_volatility;
    if (!(iv > 0.02 && iv < 3.0)) return false;          // 2%–300%
    const ad = Math.abs(g.delta);
    if (ad < 0.02 || ad > 0.98) return false;            // drop deep wings/ITM
    const t = dte(d.expiration_date, now);
    return t >= 1 && t <= 400;
  });
}

/* IV at a target delta on one side of one expiry. INTERPOLATE ONLY.

   This used to sort by closeness to the target and take the two nearest,
   which does not require them to straddle it. On a sparse chain both land on
   the same side, the denominator collapses, and the weight runs far outside
   [0,1]: deltas of 0.30 and 0.31 against a 0.25 target give w = -5, a
   five-fold extrapolation of the vol difference. Both sides extrapolate
   independently and the errors compound in c25 - p25, which is how CIBR
   printed a 25-delta risk reversal of -20.58 on 15 Sep and -37.02 an hour
   later on 99 contracts, while SPY read -5.6 on 2,538.

   That number is not cosmetic: strategy.js switches structure on it at -3,
   and the Volatility panel now explains to the client why it matters.

   So: bracket the target and interpolate between the two sides. Where only
   one side exists, return that point's IV if it is close enough, and never
   project beyond it. */
export function ivAtDelta(list, targetAbsDelta) {
  const pts = list
    .map(c => ({ d: Math.abs(c.greeks?.delta ?? NaN), iv: c.implied_volatility }))
    .filter(p => p.d > 0 && p.iv > 0)
    .sort((a, b) => a.d - b.d);
  if (!pts.length) return null;

  let lo = null, hi = null;
  for (const p of pts) {
    if (p.d <= targetAbsDelta) lo = p;                 // nearest at or below
    if (p.d >= targetAbsDelta && hi === null) hi = p;  // nearest at or above
  }

  if (lo && hi && hi.d > lo.d) {
    const w = (targetAbsDelta - lo.d) / (hi.d - lo.d);   // always within [0,1]
    return lo.iv + w * (hi.iv - lo.iv);
  }
  const near = lo || hi;
  if (!near || Math.abs(near.d - targetAbsDelta) > 0.12) return null;
  return near.iv;
}

/* WALLS FOR THE PAGE (0.39.2) — separate from the walls above, on purpose.
   The block above runs only when more than ten usable near-dated contracts
   exist, and "usable" requires greeks. That is the right bar for GEX and
   for walls that set a plan and a stop, and the ranking is built on it.
   It is the wrong bar for telling a reader where open interest sits:
   JNK on 5 Oct had 41 contracts carrying open interest and printed no
   walls at all, because too few of them also had greeks.
   A wall is a fact about open interest, so these are taken from EVERY
   contract in the 7–45 day window that carries it — no greeks needed, no
   minimum count. Whether the result is big enough to mention is decided
   downstream by MIN_WALL_OI (environment.js), which is the analyst's rule:
   size, not count. Nothing in the ranking reads these fields. */
function withDisplay(out, contracts, spot, now) {
    const callOI = {}, putOI = {};
    let n = 0;
    for (const c of contracts || []) {
      const oi = c?.open_interest || 0, k = c?.details?.strike_price, e = c?.details?.expiration_date;
      if (!(oi > 0) || k == null || !e) continue;
      const t = dte(e, now);
      if (t < 7 || t > 45) continue;
      const isCall = c.details.contract_type === "call";
      (isCall ? callOI : putOI)[k] = ((isCall ? callOI : putOI)[k] || 0) + oi;
      n++;
    }
    const rankD = (obj, keep) => Object.entries(obj).map(([k, v]) => ({ strike: Number(k), oi: v }))
      .filter(x => keep(x.strike)).sort((a, b) => b.oi - a.oi);
    const cw = spot ? rankD(callOI, k => k > spot) : [], pw = spot ? rankD(putOI, k => k < spot) : [];
    out.display = { contracts: n, callWalls: cw, putWalls: pw,
      callWall: cw[0]?.strike ?? null, callWallOI: cw[0]?.oi ?? 0,
      putWall: pw[0]?.strike ?? null, putWallOI: pw[0]?.oi ?? 0 };
    return out;
}

export function analyzeChain(ticker, contracts = [], spot = 0, now = new Date()) {
  const out = {
    ticker, spot, ok: false,
    iv30: null, rr25: null, put25: null, call25: null, termSlope: null, netGex: null,
    callWall: null, callWallOI: 0, callWallConc: 0,
    putWall: null, putWallOI: 0, putWallConc: 0,
    maxPain: null, expiries: [], contracts: 0, note: null,
  };
  /* TODAY'S OPTIONS VOLUME (0.46.4), across the contracts fetched — strikes
     inside the chain window, expiries 2 to 100 days out. Same-day and
     next-day expiries are not fetched, so on SPY and QQQ this misses most
     of the session's volume; it is recorded to build history, not printed. */
  let pv = 0, cvv = 0, poi = 0, coi = 0;
  for (const c of contracts) {
    const t = c.details?.contract_type, v = c.day?.volume || 0, oi = c.open_interest || 0;
    if (t === "put") { pv += v; poi += oi; } else if (t === "call") { cvv += v; coi += oi; }
  }
  out.putVolToday = pv; out.callVolToday = cvv; out.putOI = poi; out.callOI = coi;
  const list = usable(contracts, now);
  out.contracts = list.length;
  if (!spot || list.length < 30) { out.note = `only ${list.length} usable contracts`; return withDisplay(out, contracts, spot, now); }

  out.expiries = [...new Set(list.map(c => c.details.expiration_date))].sort();

  /* Open interest by expiry. Weeklies and monthlies sit side by side in the
     chain and look identical by date alone, but a weekly can carry OI of 4
     where the monthly carries thousands. Expiry choice must see this. */
  out.expiryOI = {};
  for (const c of list) {
    const e = c.details.expiration_date;
    out.expiryOI[e] = (out.expiryOI[e] || 0) + (c.open_interest || 0);
  }

  /* ── ATM IV on the front expiry ≥ 20 DTE (the standard 30-day proxy) */
  const frontExp = out.expiries.find(e => dte(e, now) >= 20) || out.expiries[out.expiries.length - 1];
  const front = list.filter(c => c.details.expiration_date === frontExp);
  const atm = front.filter(c => Math.abs(Math.abs(c.greeks.delta) - 0.5) < 0.12);
  if (atm.length) out.iv30 = +(atm.reduce((s, c) => s + c.implied_volatility, 0) / atm.length * 100).toFixed(1);

  /* ── 25-delta risk reversal: call IV minus put IV.
        Negative = puts bid (fear). Handbook treats extremes as contrarian. */
  const fc = front.filter(c => c.details.contract_type === "call");
  const fp = front.filter(c => c.details.contract_type === "put");
  const c25 = ivAtDelta(fc, 0.25), p25 = ivAtDelta(fp, 0.25);
  if (c25 != null && p25 != null) out.rr25 = +((c25 - p25) * 100).toFixed(2);
  /* The two legs of the risk reversal, kept (0.46.0) — Exhibit 2 prints
     them beside 25ΔRR so the reader sees the levels, not only the gap. */
  if (p25 != null) out.put25 = +(p25 * 100).toFixed(1);
  if (c25 != null) out.call25 = +(c25 * 100).toFixed(1);

  /* ── Term structure: front ATM IV over back ATM IV.
        < 0.90 backwardation (near-term fear), > 1.10 steep contango. */
  const backExp = out.expiries.find(e => dte(e, now) >= 75);
  if (backExp && out.iv30) {
    const back = list.filter(c => c.details.expiration_date === backExp &&
                                  Math.abs(Math.abs(c.greeks.delta) - 0.5) < 0.12);
    if (back.length) {
      const bIv = back.reduce((s, c) => s + c.implied_volatility, 0) / back.length * 100;
      if (bIv > 0) out.termSlope = +(out.iv30 / bIv).toFixed(3);
    }
  }

  /* ── Walls and GEX on 7–45 DTE, OI ≥ 10 (handbook near-dated window) */
  const near = list.filter(c => { const t = dte(c.details.expiration_date, now); return t >= 7 && t <= 45; })
                   .filter(c => (c.open_interest || 0) >= 10);
  if (near.length > 10) {
    const callOI = {}, putOI = {};
    let gex = 0;
    for (const c of near) {
      const k = c.details.strike_price, oi = c.open_interest || 0;
      const isCall = c.details.contract_type === "call";
      (isCall ? callOI : putOI)[k] = ((isCall ? callOI : putOI)[k] || 0) + oi;
      const g = Math.abs(c.greeks.gamma || 0) * oi * 100 * spot * spot * 0.01;
      gex += isCall ? g : -g;
    }
    out.netGex = Math.round(gex);

    /* Ranked, not just the maximum. The two filters below overlap by 4% of
       spot, so any strike between 0.98x and 1.02x is eligible to be BOTH
       walls — and whenever the dominant open interest sits near spot, both
       selectors land on it. SLV printed 60/60 that way, which left the
       bearish target 0.3% from spot and scored the leg at an expectancy of
       0.04. The ladder of strikes behind the top one is what lets targets()
       step past a degenerate wall. */
    const rank = (obj, keep) => {
      const ent = Object.entries(obj).map(([k, v]) => [Number(k), v]).filter(([k]) => keep(k));
      if (!ent.length) return [];
      const total = ent.reduce((s, [, v]) => s + v, 0);
      return ent.sort((a, b) => b[1] - a[1])
                .map(([strike, oi]) => ({ strike, oi, conc: total ? +(oi / total * 100).toFixed(1) : 0 }));
    };
    /* A call wall is resistance ABOVE spot and a put wall is support BELOW
       it. The old windows were 0.98x and 1.02x, which overlapped by 4% of
       spot, so any dominant strike near spot was eligible to be both — GLD
       printed 400/400 at a spot of 392.19 because 400 sat inside each. The
       strict test removes the collision at its source rather than stepping
       past it downstream. A wall that is technically beyond spot but too
       close to be useful is still handled by MIN_TARGET_TRAVEL in shares.js. */
    out.callWalls = rank(callOI, k => k > spot);
    out.putWalls  = rank(putOI,  k => k < spot);
    const top = (arr) => arr.length ? [arr[0].strike, arr[0].oi, arr[0].conc] : [null, 0, 0];
    [out.callWall, out.callWallOI, out.callWallConc] = top(out.callWalls);
    [out.putWall,  out.putWallOI,  out.putWallConc]  = top(out.putWalls);

    // max pain: strike minimising total intrinsic paid out
    const strikes = [...new Set([...Object.keys(callOI), ...Object.keys(putOI)].map(Number))]
      .filter(k => Math.abs(k - spot) / spot < 0.12).sort((a, b) => a - b);
    let best = null, bestPay = Infinity;
    for (const pin of strikes) {
      let pay = 0;
      for (const [k, oi] of Object.entries(callOI)) if (pin > +k) pay += (pin - +k) * oi;
      for (const [k, oi] of Object.entries(putOI))  if (+k > pin) pay += (+k - pin) * oi;
      if (pay < bestPay) { bestPay = pay; best = pin; }
    }
    out.maxPain = best;
  }

  withDisplay(out, contracts, spot, now);

  out.ok = out.iv30 != null;
  RunLog.fact(`vol.${ticker}`, { iv30: out.iv30, rr25: out.rr25, put25: out.put25, call25: out.call25, term: out.termSlope, callWall: out.callWall, putWall: out.putWall },
              { src: "chain", usable: list.length, frontExp });
  return out;
}

/* Realised vol from daily closes, annualised. */
/* The longest realised window the history actually supports, for vehicles
   too young to have 30 sessions. Kept separate from realisedVol on purpose:
   that function's 30-day number is compared against IV30 in the structure
   notes, and quietly returning a 22-day figure there would make the two
   incomparable. This one reports the window it used so the note can say so.

   A fund that launched five weeks ago has neither an option chain nor 30
   days of history, which is exactly the case the shares-only fallback
   exists for — NCLD produced a plan and then scored null because rv30 was
   null, and dropped out of the ETF table a second time. */
export function realisedVolAvailable(bars = [], { max = 30, min = 10 } = {}) {
  const window = Math.min(max, bars.length - 1);
  if (window < min) return null;
  return { rv: realisedVol(bars, window), window };
}

export function realisedVol(bars = [], window = 30) {
  if (bars.length < window + 1) return null;
  const px = bars.slice(-(window + 1)).map(b => b.c);
  const r = [];
  for (let i = 1; i < px.length; i++) r.push(Math.log(px[i] / px[i - 1]));
  const m = r.reduce((a, b) => a + b, 0) / r.length;
  const v = r.reduce((a, b) => a + (b - m) ** 2, 0) / (r.length - 1);
  return +(Math.sqrt(v * 252) * 100).toFixed(1);
}

/* Expiry candidates, in preference order.

   Two failure modes to avoid. Taking the first expiry past the catalyst
   lands on a weekly whose strikes carry almost no open interest, and every
   structure then fails the liquidity gate. Taking the single most liquid
   expiry overshoots — reaching a monthly 37 days past a 5-day catalyst
   means paying weeks of premium you did not need.

   So return a ranked list: nearest first, skipping expiries too thin to
   support a spread, and let pricing walk it until one clears the gate. */
export function rankExpiries(expiries = [], catalystDate, horizon = "weeks",
                             buffer = 5, now = new Date(), expiryOI = null) {
  if (!expiries.length) return [];
  const target = catalystDate
    ? dte(catalystDate, now) + buffer
    : ({ days: 10, weeks: 35, months: 90 })[horizon] || 35;
  const span = ({ days: 30, weeks: 45, months: 75 })[horizon] || 45;

  const fwd = expiries.filter(e => dte(e, now) >= Math.max(target, 2));
  if (!fwd.length) return [expiries[expiries.length - 1]];
  if (!expiryOI) return fwd.slice(0, 4);

  const win = fwd.filter(e => dte(e, now) <= target + span);
  const pool = win.length ? win : fwd.slice(0, 3);
  /* Absolute floor, not a share of the largest: a dominant monthly would
     otherwise disqualify weeklies that are perfectly tradeable. Per-leg OI
     is checked downstream, so this only needs to skip the truly dead. */
  const viable = pool.filter(e => (expiryOI[e] || 0) >= 4000);
  const deepest = pool.reduce((a, b) => (expiryOI[b] || 0) > (expiryOI[a] || 0) ? b : a);

  /* Take the nearest few that clear the floor, THEN guarantee the deepest
     expiry is among them. The old code appended the fallback and sliced to
     four afterwards, which defeated it: GLD's deepest expiry carried 191,992
     contracts, sat ninth by date, and was sliced away — so the gate tried
     four consecutive dailies holding 10, 0, 1 and 5 contracts on the
     thinnest leg, blocked every structure, and a grade-A name with 1,847
     usable contracts came out shares-only.
     The floor is on WHOLE-EXPIRY open interest, which is a weak signal: a
     1,018-contract expiry spread over a hundred strikes has nothing at any
     one of them. Per-leg OI is still the real gate downstream, so this only
     has to skip the obviously dead. */
  const head = (viable.length ? viable : pool).slice(0, 3);
  const ordered = head.includes(deepest) ? [...head] : [...head, deepest];
  if (!ordered.length) ordered.push(pool[0]);

  RunLog.info("calc", "expiry.rank", {
    target, horizon, order: ordered.map(e => `${e}:${expiryOI[e] || 0}`),
  });
  return ordered.slice(0, 4);
}

/* Back-compat single pick. */
export function chooseExpiry(expiries, catalystDate, horizon, buffer, now, expiryOI) {
  return rankExpiries(expiries, catalystDate, horizon, buffer, now, expiryOI)[0] || null;
}


/* ═══════════════════════════════════════════════════════════════════
   How well the chain is known.

   Every view-conditional number in the tool is read off the chain — the
   volatility level, the 25-delta skew, the walls, the expiry ladder. On SPY
   those are measurements. On CIBR, 91 contracts with greeks across three
   expiries, they are estimates with wide error bars, and the ranking has
   been treating the two identically.

   The history is specific. CIBR printed a 25-delta risk reversal of -20.58
   on 15 Sep and -37.02 an hour later; the extrapolation bug behind those is
   fixed, but the underlying thinness is not, and the same chain now reads
   -2.26 to -2.96 run to run while SPY holds -5.5 to -5.7. The reading moves
   because there is little there to read.

   So the response is not to distrust thin chains categorically — grade C is
   still tradable — but to SHRINK the view-conditional edge toward zero in
   proportion to how little the estimate rests on. An expectancy of 5.4 +/- 2
   should rank below one of 4.0 +/- 0.3, and nothing in the composite could
   previously express that.

   The shape is deliberately gentle and bounded: a deep chain is barely
   touched, the thinnest usable chain keeps about two-thirds of its edge.
   The floor is a judgement, not a measurement, and stays one until the
   ledger has enough resolved legs to calibrate it. ═══════════════════════ */
export const CONFIDENCE_FLOOR = 0.65;

export function chainConfidence(q) {
  if (!q) return { confidence: 1, from: "none", reason: "no chain — realised vol carries no chain estimate" };

  const greeks = q.withGreeks ?? q.fetched ?? 0;
  const exps = q.expiriesOver20d ?? q.expiries ?? 0;

  /* Contracts carrying greeks is the binding input: IV, delta and gamma all
     come from them, and a contract without greeks contributes nothing to any
     estimate. Log-scaled, because 200 -> 400 matters far more than
     2000 -> 2200. Full marks from 1,500. */
  const depth = greeks <= 0 ? 0
    : Math.max(0, Math.min(1, (Math.log10(greeks) - 1.7) / (Math.log10(1500) - 1.7)));

  /* Expiries beyond 20 days: the term structure, and the ladder rankExpiries
     has to choose from. One usable expiry is a corner, not a curve. */
  const span = Math.max(0, Math.min(1, ((exps || 0) - 1) / 4));

  const raw = 0.75 * depth + 0.25 * span;
  const confidence = +(CONFIDENCE_FLOOR + (1 - CONFIDENCE_FLOOR) * raw).toFixed(3);
  return {
    confidence, from: "chain", greeks, expiriesOver20d: exps,
    depth: +depth.toFixed(2), span: +span.toFixed(2),
    thin: confidence < 0.85,
  };
}
