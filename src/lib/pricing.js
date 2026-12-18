/* ═══════════════════════════════════════════════════════════════════
   pricing.js — strike selection and view-conditional economics

   Why the ranking is conditional on the thesis
   -------------------------------------------
   Priced off implied vol, every structure has a risk-neutral expected
   value of zero. Ranking on that ties everything. The edge is not in the
   market's distribution, it is in yours — so the distribution is shifted
   by the move the stated conviction implies, and structures are scored on
   how well they monetise THAT move.

   This resolves the convexity question honestly: a large expected move
   favours the outright, a modest one favours the spread. Nothing needs to
   be hard-coded about which is "better".
   ═══════════════════════════════════════════════════════════════════ */
import RunLog from "./runlog.js";

const SQ2PI = Math.sqrt(2 * Math.PI);
const pdf = x => Math.exp(-x * x / 2) / SQ2PI;

/* Normalisation bands, shared with shares.js so the ETF leg and the option
   legs are scored on one scale. Widened from the original ranges, which
   clipped every share expression to 1.000 and destroyed discrimination. */
export const NORM = {
  evOnRisk:  [-0.25, 1.50],
  pop:       [0.20, 0.85],
  convexity: [0.15, 0.85],
  carry:     [0.05, 0.60],
  exec:      [0.02, 0.25],
  riskDef:   [0.00, 1.00],
};
/* riskDef credits a loss that is a number rather than a hope. Without it
   shares took 0.30 of the composite on convexity and carry before any
   economics ran, and options could almost never rank above the underlying
   — which made the note's order a foregone conclusion. */
export const WEIGHTS_SCORE = { evOnRisk: .32, pop: .22, convexity: .13, carry: .13, exec: .10, riskDef: .10 };
export const nz = (x, [a, b]) => Math.max(0, Math.min(1, (x - a) / (b - a)));

/* Abramowitz-Stegun 7.1.26 normal CDF, ~1e-7 accuracy. */
export function N(x) {
  const s = x < 0 ? -1 : 1; x = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t
              - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return 0.5 * (1 + s * y);
}

export function bs(S, K, T, sig, type, r = 0.045) {
  if (T <= 0 || sig <= 0) return Math.max(0, type === "call" ? S - K : K - S);
  const d1 = (Math.log(S / K) + (r + sig * sig / 2) * T) / (sig * Math.sqrt(T));
  const d2 = d1 - sig * Math.sqrt(T);
  const df = Math.exp(-r * T);
  return type === "call" ? S * N(d1) - K * df * N(d2)
                         : K * df * N(-d2) - S * N(-d1);
}

/* Mark for a contract. Prefer a real quote mid; fall back to last trade;
   fall back to theoretical. Which source was used is carried through so
   the note can disclose it. */
export function mark(c, S, T) {
  const q = c.last_quote;
  if (q && q.bid > 0 && q.ask > 0 && q.ask >= q.bid) {
    const mid = (q.bid + q.ask) / 2;
    return { px: mid, spread: q.ask - q.bid, src: "quote" };
  }
  const px = c.day?.close ?? c.day?.vwap;
  if (px > 0) return { px, spread: null, src: "last" };
  const iv = c.implied_volatility;
  if (iv > 0) return { px: bs(S, c.details.strike_price, T, iv, c.details.contract_type), spread: null, src: "model" };
  return null;
}

const yrs = expiry => Math.max(1 / 365, (new Date(expiry + "T21:00:00Z") - Date.now()) / (365 * 864e5));

/* Nearest contract to a target delta, on one side of one expiry. */
function byDelta(list, type, target) {
  const side = list.filter(c => c.details.contract_type === type && c.greeks?.delta != null);
  if (!side.length) return null;
  return side.reduce((a, b) =>
    Math.abs(Math.abs(b.greeks.delta) - target) < Math.abs(Math.abs(a.greeks.delta) - target) ? b : a);
}

/* Nearest listed strike to a level — used to anchor short legs to walls,
   which is the defensible version of "sell the 102 call". */
function byStrike(list, type, level) {
  const side = list.filter(c => c.details.contract_type === type);
  if (!side.length || !level) return null;
  return side.reduce((a, b) =>
    Math.abs(b.details.strike_price - level) < Math.abs(a.details.strike_price - level) ? b : a);
}

/* ── Strike selection per structure ─────────────────────────────── */
export function buildLegs(structureId, contracts, expiry, spot, v) {
  const exp = contracts.filter(c => c.details?.expiration_date === expiry && c.greeks?.delta != null);
  if (exp.length < 4) return null;
  const L = (c, qty) => c && { qty, c, type: c.details.contract_type, k: c.details.strike_price };

  switch (structureId) {
    case "long_call":   { const a = byDelta(exp, "call", 0.50); return a && [L(a, +1)]; }
    case "long_put":    { const a = byDelta(exp, "put", 0.50);  return a && [L(a, +1)]; }
    case "call_spread": {
      const lo = byDelta(exp, "call", 0.50);
      const hi = byStrike(exp, "call", v.callWall) || byDelta(exp, "call", 0.25);
      return lo && hi && hi.details.strike_price > lo.details.strike_price ? [L(lo, +1), L(hi, -1)] : null;
    }
    case "put_spread": {
      const hi = byDelta(exp, "put", 0.50);
      const lo = byStrike(exp, "put", v.putWall) || byDelta(exp, "put", 0.25);
      return hi && lo && lo.details.strike_price < hi.details.strike_price ? [L(hi, +1), L(lo, -1)] : null;
    }
    case "call_spread_bear": {
      const sh = byStrike(exp, "call", v.callWall) || byDelta(exp, "call", 0.30);
      const lg = byDelta(exp, "call", 0.15);
      return sh && lg && lg.details.strike_price > sh.details.strike_price ? [L(sh, -1), L(lg, +1)] : null;
    }
    case "risk_reversal": {
      const p = byDelta(exp, "put", 0.25), c = byDelta(exp, "call", 0.25);
      return p && c ? [L(p, -1), L(c, +1)] : null;
    }
    case "put_backspread": {
      const sh = byDelta(exp, "put", 0.40), lg = byDelta(exp, "put", 0.20);
      return sh && lg && lg.details.strike_price < sh.details.strike_price ? [L(sh, -1), L(lg, +2)] : null;
    }
    case "straddle": {
      const c = byDelta(exp, "call", 0.50), p = byDelta(exp, "put", 0.50);
      return c && p ? [L(c, +1), L(p, +1)] : null;
    }
    case "iron_fly": {
      const c = byStrike(exp, "call", v.maxPain), p = byStrike(exp, "put", v.maxPain);
      const cw = byDelta(exp, "call", 0.15), pw = byDelta(exp, "put", 0.15);
      return c && p && cw && pw ? [L(c, -1), L(p, -1), L(cw, +1), L(pw, +1)] : null;
    }
    default: return null;
  }
}

const payoff = (legs, S) => legs.reduce((s, l) =>
  s + l.qty * 100 * Math.max(0, l.type === "call" ? S - l.k : l.k - S), 0);

/* ── Price the structure and derive its P&L geometry ────────────── */
export function priceStructure(legs, spot, expiry) {
  const T = yrs(expiry);
  let net = 0, spreadCost = 0, minOI = Infinity, srcs = new Set(), theta = 0;
  const legDetail = [];
  for (const l of legs) {
    const m = mark(l.c, spot, T);
    if (!m) return null;
    net += l.qty * m.px * 100;                       // >0 debit, <0 credit
    spreadCost += Math.abs(l.qty) * (m.spread ?? m.px * 0.04) * 100 * 0.5;
    theta += l.qty * (l.c.greeks?.theta || 0) * 100;
    minOI = Math.min(minOI, l.c.open_interest || 0);
    srcs.add(m.src);
    legDetail.push({
      action: l.qty > 0 ? "Buy" : "Sell", qty: Math.abs(l.qty),
      strike: l.k, type: l.type === "call" ? "call" : "put",
      px: +m.px.toFixed(2), delta: +(l.c.greeks?.delta ?? 0).toFixed(3),
      iv: l.c.implied_volatility ? +(l.c.implied_volatility * 100).toFixed(1) : null,
      oi: l.c.open_interest || 0, src: m.src,
      moneyness: +(((l.k - spot) / spot) * 100).toFixed(1),
    });
  }

  // Scan the payoff to get max gain, max loss and breakevens without
  // special-casing every structure.
  const lo = spot * 0.55, hi = spot * 1.55, steps = 900;
  let maxG = -Infinity, maxL = Infinity;
  const be = []; let prev = null;
  for (let i = 0; i <= steps; i++) {
    const S = lo + (hi - lo) * i / steps;
    const pl = payoff(legs, S) - net;
    if (pl > maxG) maxG = pl;
    if (pl < maxL) maxL = pl;
    if (prev !== null && Math.sign(pl) !== Math.sign(prev) && prev !== 0) {
      const Sp = lo + (hi - lo) * (i - 1) / steps;
      be.push(+(Sp + (S - Sp) * Math.abs(prev) / (Math.abs(prev) + Math.abs(pl))).toFixed(2));
    }
    prev = pl;
  }
  const risk = Math.max(1, -maxL);
  /* MAX LOSS FOR THE PAGE. Rule 2220 wants the loss beside the gain, and the
     scan above only runs 0.55x–1.55x spot. For every debit structure the
     worst case sits inside that window and maxL is exact. A naked short leg
     is different: a short call loses without limit above the window, and a
     short put keeps losing all the way to zero. The scan's edge value would
     print a finite, understated loss, which is worse than printing none.
     `risk` is deliberately left as it was — it feeds the ranking, and the
     ranking is frozen; this is display only. */
  const plLo = payoff(legs, lo) - net, plLo2 = payoff(legs, lo * 0.98) - net;
  const plHi = payoff(legs, hi) - net, plHi2 = payoff(legs, hi * 1.02) - net;
  const lossUnbounded = plHi2 < plHi - 1e-9;                 // still falling past the top of the scan
  /* MAX GAIN (0.44.4). Only a payoff still RISING past the top of the scan
     is unbounded — a net-long call. Below spot the most any put can pay is
     the stock at zero, so a payoff still rising at the bottom edge (long
     put, backspread) has a finite maximum at S = 0. Until 0.44.4 a maximum
     first reached at either scan edge was "uncapped": a put spread, flat at
     its maximum below the lower strike, printed "uncapped" on screen. */
  const gainUnbounded = plHi2 > plHi + 1e-9;
  const maxGain = gainUnbounded ? maxG
    : Math.max(maxG, plLo2 > plLo + 1e-9 ? payoff(legs, 0) - net : maxG);
  const maxLossFull = lossUnbounded ? -Infinity
    : Math.min(maxL, plLo2 < plLo - 1e-9 ? payoff(legs, 0) - net : maxL);
  return {
    net, debit: net > 0 ? net : 0, credit: net < 0 ? -net : 0,
    maxGain, maxLoss: maxL, risk, breakevens: be,
    lossUnbounded, maxLossFull,
    gainUnbounded,
    uncapped: gainUnbounded,
    rr: gainUnbounded ? null : +(maxGain / risk).toFixed(2),
    maxGainDisplay: gainUnbounded ? Infinity : maxGain,
    theta, minOI, spreadCost, T, legDetail,
    priceSource: srcs.has("quote") ? "quote" : srcs.has("last") ? "last trade" : "model",
    payoffAt: S => payoff(legs, S) - net,

    /* Mark-to-market at a HORIZON, with tLeft still to run, rather than
       settlement at expiry. The note promises a 4-to-6 week hold; an option
       that outlives it is sold, not exercised, so its value then is what
       matters and intrinsic-at-expiry is the wrong quantity.

       Vol is held at each leg's own implied — the standard flat-vol
       assumption for scenario analysis. It is an assumption: a large move in
       the underlying would in practice move implied too, and this ignores
       that. It errs toward understating a long option's value in a selloff. */
    valueAt: (S, tLeft) => legs.reduce((acc, l) => {
      const iv = l.c?.implied_volatility;
      const px = iv > 0 ? bs(S, l.k, tLeft, iv, l.type)
                        : Math.max(0, l.type === "call" ? S - l.k : l.k - S);
      return acc + l.qty * 100 * px;
    }, 0) - net,
  };
}

/* ── View-conditional economics ─────────────────────────────────── */
const DRIFT = { high: 1.0, medium: 0.6, low: 0.3 };

export function scoreEconomics(pr, legs, spot, v, {
  direction, conviction = "medium", catalystDate, rv, horizonDays = 42,
}) {
  /* ONE CLOCK. This used to integrate to pr.T, the option's own expiry,
     while scoreShares integrated to horizonDays and the note promised a
     4-to-6 week hold — three different periods, then compared on one
     composite. The same IBIT put spread scored 0.727 on a 9-day expiry and
     0.656 on a 37-day one, a gap driven by the valuation horizon rather
     than by merit.

     The option-returns literature settled this: hold-to-expiration returns
     carry expiration-specific biases, so returns are constructed over a
     fixed calendar holding period (Broadie-Chernov-Johannes; Cao-Han-Tong-
     Zhan). Both legs are now valued at the END OF THE HOLD.

     An option that expires inside the hold is settled at expiry, which is
     the earlier date; one that outlives the hold is marked with its
     remaining life. The distribution runs to whichever comes first. */
  const H = Math.max(horizonDays, 1) / 365;
  const valueAt = Math.min(H, pr.T);                 // when the position is valued
  const tLeft = Math.max(pr.T - valueAt, 0);         // life still to run then
  const T = valueAt;
  const sig = ((v.iv30 ?? rv ?? 25) / 100);
  const sd = sig * Math.sqrt(T);
  const dir = direction === "bearish" ? -1 : direction === "bullish" ? 1 : 0;
  const plAt = S => tLeft > 0 ? pr.valueAt(S, tLeft) : pr.payoffAt(S);

  // The view: expected move, in implied standard deviations
  const mu = dir * (DRIFT[conviction] ?? 0.6) * sd;
  const median = spot * Math.exp(mu - sd * sd / 2);

  // Lognormal quadrature over the view-shifted distribution
  let ev = 0, pWin = 0, wsum = 0;
  for (let z = -3.6; z <= 3.6; z += 0.06) {
    const S = median * Math.exp(sd * z);
    const w = pdf(z);
    const pl = plAt(S);
    ev += w * pl; wsum += w;
    if (pl > 0) pWin += w;
  }
  ev /= wsum; pWin /= wsum;

  // Ideal: an unlimited structure at the same outlay, i.e. all convexity kept
  let evIdeal = 0;
  for (let z = -3.6; z <= 3.6; z += 0.06) {
    const S = median * Math.exp(sd * z);
    const intrinsic = dir >= 0 ? Math.max(0, S - spot) : Math.max(0, spot - S);
    evIdeal += pdf(z) * intrinsic * 100;
  }
  evIdeal /= wsum;

  /* Same shrink as the shares leg, from the same chain reading. An option
     structure rests on the chain even more heavily — strikes, marks and
     greeks all come from it — so exempting it would have reintroduced the
     apples-to-oranges problem the clocks fix just removed. */
  const conf = Math.max(0, Math.min(1, v.confidence ?? 1));
  const evRaw = ev;
  ev *= conf;
  const evOnRisk  = ev / pr.risk;                                   // core
  /* Convexity compares against the RAW figure on both sides. It measures
     payoff SHAPE — how much of the modelled move the structure keeps — and
     shrinking only the numerator would have made a thin chain look like a
     capped payoff, which is a different defect wearing the same number. */
  const convexity = evIdeal > 0 ? Math.max(0, Math.min(1, evRaw / evIdeal)) : 0.5;

  /* Theta is charged for the days you must hold before the trade can be
     judged. With a dated catalyst that is the days to the event. Without
     one there is no "before" — the option decays across the whole holding
     window, which is exactly why an undated thesis favours the underlying.
     The old half-expiry default understated that. */
  /* Capped at the valuation window. A catalyst 49 days out on a 28-day
     hold used to charge theta for all 49 — days the position is not held.
     One clock applies to the carry as well as the payoff. */
  const dToCat = Math.min(
    catalystDate ? Math.max(0, (new Date(catalystDate) - Date.now()) / 864e5)
                 : horizonDays,
    T * 365);
  const carry = pr.debit > 0 ? Math.max(0, -pr.theta * dToCat) / pr.debit : 0;
  const undated = !catalystDate;

  const exec = pr.debit > 0 ? pr.spreadCost / pr.debit : pr.spreadCost / pr.risk;

  // Loss definition: a debit structure cannot lose more than its debit; a
  // credit spread is bounded by its width; a short naked leg is not bounded.
  const hasNakedShort = legs.some(l => l.qty < 0) &&
    !legs.some(l => l.qty > 0 && l.type === legs.find(x => x.qty < 0).type);
  const riskDef = hasNakedShort ? 0.0 : pr.debit > 0 ? 1.0 : 0.8;

  const parts = {
    evOnRisk:   nz(evOnRisk, NORM.evOnRisk),
    pop:        nz(pWin, NORM.pop),
    convexity:  nz(convexity, NORM.convexity),
    carry:      1 - nz(carry, NORM.carry),
    exec:       1 - nz(exec, NORM.exec),
    riskDef:    nz(riskDef, NORM.riskDef),
  };
  const score = Object.entries(WEIGHTS_SCORE).reduce((s2, [k, w]) => s2 + w * parts[k], 0);

  return {
    score: +score.toFixed(3), parts,
    ev: Math.round(ev), evOnRisk: +evOnRisk.toFixed(3),
    pop: +(pWin * 100).toFixed(1), convexity: +convexity.toFixed(2),
    carryPct: +(carry * 100).toFixed(1), execPct: +(exec * 100).toFixed(1),
    evRaw: +evRaw.toFixed(2), confidence: +conf.toFixed(3),
    impliedMove: +(mu / sd || 0).toFixed(2), sdPct: +(sd * 100).toFixed(1),
    riskDef, undated, carryDays: Math.round(dToCat),
    /* 0.46.3: a debit spread whose short leg decays at least as fast as
       its long leg carries nothing — say so rather than warn. */
    thetaNonNeg: pr.debit > 0 && pr.theta >= 0,
    /* The clock actually used, reported rather than assumed. The harness
       reads these instead of re-deriving them, so a regression back to
       expiry-based valuation shows up as valuedAtDays jumping to the
       option's own life — an observation, not a tautology. */
    valuedAtDays: +(T * 365).toFixed(1),
    lifeLeftDays: +(tLeft * 365).toFixed(1),
  };
}

/* Reject before scoring, and log why — an empty list must explain itself. */
export function rejectReason(pr, legs, spot) {
  if (!pr) return "could not price all legs";
  if (pr.minOI < 100) return `open interest ${pr.minOI} on the thinnest leg`;
  if (pr.debit > spot * 100 * 0.25) return "outlay exceeds 25% of notional";
  if (pr.rr != null && pr.rr < 0.25) return `reward:risk ${pr.rr}`;
  if (!pr.breakevens.length && pr.credit === 0) return "no breakeven within +/-55%";
  return null;
}

/* Full pipeline for one candidate structure. */
export function evaluate(structure, contracts, spot, v, ctx) {
  /* Walk the expiry ladder nearest-first. A weekly may be too thin at the
     strikes this structure needs while the next listing is fine, so the
     liquidity gate selects the expiry rather than rejecting the idea. */
  const ladder = structure.expiryCandidates?.length ? structure.expiryCandidates : [structure.expiry];
  const tried = [];

  for (const expiry of ladder) {
    const legs = buildLegs(structure.id, contracts, expiry, spot, v);
    if (!legs) { tried.push(`${expiry}: strikes unavailable`); continue; }
    const pr = priceStructure(legs, spot, expiry);
    const reject = rejectReason(pr, legs, spot);
    if (reject) { tried.push(`${expiry}: ${reject}`); continue; }

    const econ = scoreEconomics(pr, legs, spot, v, ctx);
    RunLog.gate(`structure:${structure.id}`, true, {
      expiry, score: econ.score, rr: pr.rr, pop: econ.pop,
      skipped: tried.length ? tried : undefined,
    });
    RunLog.fact(`legs.${v.ticker || "?"}.${structure.id}`, pr.legDetail,
                { src: pr.priceSource, net: +(pr.net / 100).toFixed(2), expiry });
    return {
      ...structure, expiry, days: Math.round((new Date(expiry) - Date.now()) / 864e5),
      legs, pricing: pr, econ,
      legText: legs.map(l => `${l.qty > 0 ? "+" : ""}${l.qty} ${l.k}${l.type === "call" ? "C" : "P"}`).join(" / "),
    };
  }
  RunLog.gate(`structure:${structure.id}`, false, { reason: "no expiry cleared the gate", tried });
  return null;
}
