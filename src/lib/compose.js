/* ═══════════════════════════════════════════════════════════════════
   compose.js — build the note model from state

   Everything the note shows comes through here, from state the user has
   already seen and selected. Nothing is re-derived, nothing is invented.
   The draft prompt reads this model; the print view renders it.
   ═══════════════════════════════════════════════════════════════════ */
import RunLog from "./runlog.js";
import { sanitize, stanceOf } from "./lexicon.js";
import { SHOW_PAYOFF_FIGURES, PUBLISH_OPTIONS } from "../note/disclosures.js";
import { orderByExpectancy, TIE_ETF, TIE_OPT, MIN_EV_ON_RISK } from "./ordering.js";
import { analyzeCorrelation, correlationNote } from "./correlation.js";
import { wallContext, wallSentence, positioningSentence, expressionSentence, environment, consequentialWalls, orderByWallProximity, skewPlain, skewBand, PLAIN_OPENERS, volumeSentence } from "./environment.js";
import { longExpiry, strikesText } from "./dates.js";
import { ETF_UNIVERSE } from "../data/etf-universe.js";
import { issuerFreeSubject } from "./issuers.js";

/* The market a fund belongs to — "hy-credit", "semis" — from the universe.
   Used only to keep like with like when one theme carries several markets. */
const MARKET = Object.fromEntries(ETF_UNIVERSE.map(e => [e.t, e.a?.[0] ?? null]));
const marketOf = x => x?.a?.[0] ?? MARKET[x?.t] ?? null;

/* Round numbers stay round in the prose. toFixed(2) turned a 600 strike into
   "$600.00", which reads as false precision on a level that is exactly round.
   Trailing zeros are dropped, so 600 prints as 600 and 421.29 is untouched.
   Only the DRAFT context uses this — the exhibit tables keep fixed decimals,
   because a column of numbers should align on the decimal point. */
const fmt = (n, d = 2) => {
  if (n == null) return "—";
  const s = Number(n).toFixed(d);
  return d > 0 && /\./.test(s) ? s.replace(/\.?0+$/, "") : s;
};
/* Fixed one-decimal figures with units, for the drafter (0.46.1). */
const fx = (n, d = 1) => Number(n).toFixed(d);
const pctS = n => `${fx(n)}%`;
/* "13.5% below", not "-13.5%" (0.46.2): 17 Dec printed "stands -13.5% versus its 200-day average". */
const rel = n => Math.abs(n) < 0.05 ? "in line with" : `${fx(Math.abs(n))}% ${n < 0 ? "below" : "above"}`;
const rangeWords = p => p <= 15 ? "near the low" : p < 40 ? "in the lower part of the range"
  : p <= 60 ? "near the middle" : p < 85 ? "in the upper part of the range" : "near the high";
/* Score each trading fact by how far it sits from ordinary, keep the top
   two that clear a floor (always at least one). Names match the fields
   the drafter is given. */
export function standout(e = {}, v = {}) {
  const c = [];
  if (e.ivOverRv != null) { const r = Math.abs(Math.log(e.ivOverRv)); if (r >= 0.15) c.push(["impliedVol and realisedVol", r * 4]); }
  if (e.rangePosition != null) { const d = Math.abs(e.rangePosition - 50); if (d >= 30) c.push(["positionInThreeMonthRange", (d - 20) / 15]); }
  if (e.vsMa200Pct != null && Math.abs(e.vsMa200Pct) >= 5) c.push(["versusTwoHundredDayAverage", Math.abs(e.vsMa200Pct) / 8]);
  if (e.vsMa50Pct != null && Math.abs(e.vsMa50Pct) >= 4) c.push(["versusFiftyDayAverage", Math.abs(e.vsMa50Pct) / 7]);
  if (v?.rr25 != null && v?.iv30 != null && v.iv30 > 0) {
    const k = Math.abs(v.rr25) / v.iv30;
    if (Math.abs(v.rr25) <= 1) c.push(["riskReversal25Delta (skew is flat)", 1.2]);
    else if (k >= 0.2) c.push(["riskReversal25Delta and the 25-delta put and call volatilities", k * 4]);
  }
  c.sort((a, b) => b[1] - a[1]);
  return c;
}
/* SAY IT ONCE, IN CODE (0.46.2). 17 Dec's 0.46.1 note stated "implied below
   realised" in the summary and again for SPY, SMH and QQQ; rule 10 asked the
   drafter not to and it did anyway. The market-wide fact now goes to the
   first fund it stands out for; later funds get their next fact. */
const SHARED = new Set(["impliedVol and realisedVol"]);
export function pickStandout(ranked, used) {
  const pool = ranked.filter(([k]) => !(SHARED.has(k) && used.has(k)));
  const keep = pool.filter(x => x[1] >= 1).slice(0, 2);
  const out = (keep.length ? keep : pool.slice(0, 1)).map(x => x[0]);
  for (const k of out) if (SHARED.has(k)) used.add(k);
  return out;
}
const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;
const money = n => n == null || !isFinite(n) ? "—" : Number(n).toFixed(2);

/* The five fields the analyst types. Every one is passthrough: none reaches
   an ordering, a price or a plan, and meta is assembled after all of that is
   done. They live here so the fallbacks have a single home, and so StepNote
   can lay them over a memoised model instead of re-deriving the note on
   every keystroke. */
export function analystMeta(settings, parsed) {
  return {
    /* The analyst's title wins, then the drafter's market-structure title
       (0.46.0), then the source's own. The source title is the author's
       argument ("Demand Elasticity & Substitution Risk", 16 Dec) — a
       fundamental claim the note no longer makes. */
    title: settings.title || settings.prose?.title || parsed?.sourceTitle || "Market Commentary",
    subtitle: settings.subtitle || "",
    executeWindow: settings.executeWindow || "about a week",
    holdWindow: settings.holdWindow || "3 to 4 weeks",
    sector: settings.sector || "Cross-Asset / Macro",
  };
}

/* No company as a theme (0.44.6), checked again here because the subject
   can be edited by hand after extraction. An issuer becomes the anchor's
   sector; with no anchor it is left, and the screen warns before printing. */
function noIssuer(m) {
  const anchor = m.anchorTag || m.anchors?.[0];
  const swap = issuerFreeSubject(m.subject, anchor);
  if (swap === null) return m.subject;
  RunLog.warn("calc", "theme.subject.issuer", { id: m.id, from: m.subject, to: swap || null,
    why: swap ? "a theme names a sector or market, never a company" : "names a company and has no anchor to rename it from" });
  return swap || m.subject;
}

export function composeNote({ parsed, picks, menus, settings = {} }) {
  const chosen = Object.values(picks.sel || {});
  const srcRank = Object.fromEntries((parsed.themes || []).map((t, i) => [t.id, i]));
  const byId = Object.fromEntries(menus.map(m => [m.id, m]));

  // Themes carried: any theme with at least one selected expression.
  const themeIds = [...new Set(chosen.map(c => c.themeId))].filter(id => byId[id]);

  /* The analyst can carry a fund the gate would exclude (forceCarry, by
     ticker). Needed inside the theme build since 0.41.0, where the gate now
     runs fund by fund. */
  const forced = new Set(settings.forceCarry || []);
  const fundWhy = x => `EV/risk ${(x.shareScore?.evOnRisk ?? 0).toFixed(2)} is below ${MIN_EV_ON_RISK} — the view is worth less than the risk taken for it`;

  const themes = themeIds.map(id => {
    const m = byId[id];
    /* EVERY TICKED ETF IS CARRIED (0.39.0). Until then this took the first
       one it found — chosen.find — so ticking JNK beside HYG logged the tick
       and printed HYG alone, with nothing to say JNK had been dropped. The
       note now offers the reader each fund the analyst selected.
       Primary first, then secondaries in the order the menu lists them.
       A secondary with no score has no realised-vol read and so no range to
       print; it is skipped WITH a warning rather than printed hollow. */
    const tickedTk = new Set(chosen.filter(c => c.themeId === id && (c.kind === "primary" || c.kind === "secondary")).map(c => c.ticker));
    const pool = [m.primary, ...(m.secondary || [])].filter(Boolean);
    const unscored = pool.filter(x => tickedTk.has(x.t) && !x.shareScore && x.t !== m.primary?.t);
    if (unscored.length)
      RunLog.warn("calc", "etf.secondary.unscored", { theme: id, skipped: unscored.map(x => x.t),
        why: "no realised-vol read — it would print as a leg with no levels" });
    let carriedEtfs = pool.filter(x => tickedTk.has(x.t) && (x.shareScore || x.t === m.primary?.t));
    // House rule: the ETF line is always present — the asset class is the idea.
    if (!carriedEtfs.length && m.primary) carriedEtfs = [m.primary];
    /* THE GATE RUNS FUND BY FUND (0.41.0). It used to judge the whole
       theme on its first fund alone. On 5 Oct SMH scored 0.19 and took
       Semiconductors out of the note, SOXX with it — though SOXX, ticked
       beside it, cleared the cutoff on its own. Now each ticked fund is
       judged on its own score: those that clear it are carried, those that
       do not are dropped and listed in weakLegs (where "carry anyway"
       restores them one by one). A theme is out only when NONE of its
       funds clears. The theme's lead fund — ordering, ledger — is the
       first that passed. */
    const passes = x => (x.shareScore?.evOnRisk ?? 0) >= MIN_EV_ON_RISK || forced.has(x.t);
    const scored = carriedEtfs.filter(x => x.shareScore);
    const failed = scored.filter(x => !passes(x))
      .map(x => ({ tk: x.t, themeId: id, evOnRisk: x.shareScore.evOnRisk, why: fundWhy(x) }));
    const passing = carriedEtfs.filter(x => x.shareScore && passes(x));
    const allWeak = scored.length > 0 && !passing.length;
    if (passing.length) carriedEtfs = passing;
    const etf = carriedEtfs[0] || null;
    /* CUT, not merely unticked (0.44.1). Until now an unticked primary
       counted as cut, so ticking VOO and the SPY put spread printed VOO and
       silently dropped the spread (16 Dec). Structures go only when their
       fund was ticked and FAILED the gate; a structure the analyst chose
       on a fund they did not tick prints, written on that fund. */
    const primaryCut = !allWeak && m.primary && failed.some(f => f.tk === m.primary.t);
    const optSel = chosen.filter(c => c.themeId === id && c.kind === "option");
    /* Each structure carries the fund it is written on. Structures are
       priced on the primary's chain only, so that is always the primary —
       stated here rather than inferred from whichever fund prints first. */
    /* Structures are priced on the primary's chain. If the primary was cut
       by the gate, its structures go with it — an option on a fund the note
       has just judged not worth carrying would contradict the page. */
    const options = (primaryCut ? [] : optSel.map(o => (m.structures || []).find(st => st.id === o.ticker)).filter(Boolean))
      .map(o => ({ ...o, underlying: m.primary?.t }));
    if (primaryCut && optSel.length)
      RunLog.info("calc", "options.dropped.with.fund", { theme: id, fund: m.primary.t, structures: optSel.map(o => o.ticker) });
    const alternatives = (m.structures || []).filter(st => !options.some(o => o.id === st.id));
    const levSel = chosen.filter(c => c.themeId === id && c.kind === "levered").map(c => c.ticker);

    /* What prints about entering the idea: per ETF, the wall that frames
       an entry and the facts a reader would want before deciding how to act.
       Each leg describes ITS OWN vehicle. The primary's chain is fetched
       with the theme; a secondary's is fetched when it is ticked
       (StepIdeas, chainVol) and until then it has realised vol and no walls.
       Walls too thin to matter are removed here, once, so the sentence, the
       map and the table cannot disagree about whether one exists. */
    const named = carriedEtfs.length > 1;
    const legsIn = carriedEtfs.map(x => {
      const isPrimary = x.t === m.primary?.t;
      const v = consequentialWalls(isPrimary ? m.vol : (x.chainVol || x.vol));
      const w = wallContext(x.price, v, m.direction);
      return { tk: x.t, name: x.name || x.n, price: x.price, primary: isPrimary, market: marketOf(x),
               liq: isPrimary ? x.liq : (x.chainLiq || "X"),
               vol: v, wall: w, env: environment({ spot: x.price, vol: v, closes: x.closes }),
               wallSentence: wallSentence(x.t, w, { named }),
               /* What the note prints (0.46.0): both walls, no reader action. */
               /* Grades A and B are written about; anything thinner gets one
                  fixed sentence and no options facts (0.46.3). */
               readable: /^[AB]$/.test((isPrimary ? x.liq : (x.chainLiq || "X")) || ""),
               positioningSentence: /^[AB]$/.test((isPrimary ? x.liq : (x.chainLiq || "X")) || "")
                 ? positioningSentence(x.t, x.price, v) : null };
    });
    /* Print order: nearest its wall first (environment.js). The theme's own
       vol/wall/env stay with the LEAD fund — the primary where it is
       carried — because ordering, the gate and the ledger are built on
       that fund and must not move when the print order does. */
    /* LIKE WITH LIKE FIRST (0.40.0). A combined theme can carry two markets
       — high yield credit and semiconductors on 5 Oct — and its funds are
       then two sets of alternatives, not one: HYG or JNK, and SMH or SOXX.
       Interleaving them by wall distance alone (HYG, SOXX, SMH, JNK) reads
       as four unrelated tickers. So funds are grouped by market, markets in
       the order they arrive (the primary's first), and the nearest-wall
       rule is applied INSIDE each market. A fund the universe cannot place
       forms a group of its own kind (null) and is unaffected. */
    const markets = [...new Set(legsIn.map(l => l.market))];
    const legs = markets.flatMap(mk => orderByWallProximity(legsIn.filter(l => l.market === mk)));
    if (legs.length > 1 && legs.some((l, i) => l.tk !== legsIn[i].tk))
      RunLog.info("calc", "funds.ordered", { theme: id, direction: m.direction, rule: "grouped by market, nearest wall first within each",
        from: legsIn.map(l => l.tk), to: legs.map(l => `${l.tk}[${l.market ?? "?"}]:${l.wall?.none ? "no wall" : l.wall.distancePct + "%"}`) });
    const leadLeg = legsIn[0];
    const volCarried = leadLeg?.vol ?? m.vol;
    const wall = leadLeg?.wall ?? null, env = leadLeg?.env ?? null;

    return {
      id, subject: noIssuer(m), direction: m.direction, basis: m.basis,
      failedFunds: failed, allWeak,
      legs, expressionSentence: expressionSentence(legs.map(l => l.tk)),
      wall, env, wallSentence: leadLeg?.wallSentence ?? null,
      evidence: m.evidence, rationale: m.rationale, catalyst: m.catalyst,
      execution: m.execution || "scaled", stopMode: m.stopMode || "wall",
      etf: etf ? {
        tk: etf.t, name: etf.name || etf.n, liq: etf.liq, price: etf.price,
        plan: etf.plan, tgt: etf.tgt, share: etf.shareScore,
      } : null,
      options, alternatives,
      screening: {
        considered: [...(m.secondary || []).map(s => s.t)],
        whyNot: (m.secondary || []).map(s => `${s.t}: ${s.fitWhy || ""}`).join("; "),
      },
      /* Split, because a carried levered fund and a rejected one are opposite
         statements. `selected` was computed here and never read, so ticking
         GLL did nothing at all and Exhibit 2 went on calling it "Not
         Recommended" while the analyst had chosen it.
         A levered position has no chain of its own, so its levels are derived
         from the underlying: the same stop, expressed at |leverage| times the
         move. That is approximate by construction — daily reset means the
         realised multiple drifts from the stated one over a hold. */
      levered: (m.levered || []).filter(l => !levSel.includes(l.t))
        .map(l => ({ tk: l.t, lev: l.lev, gamma: l.gamma })),
      leveredCarried: (m.levered || []).filter(l => levSel.includes(l.t))
        .map(l => ({
          tk: l.t, lev: l.lev, gamma: l.gamma, price: l.price ?? null,
          underlying: m.primary?.t ?? null,
          ulStop: m.primary?.plan?.stop ?? null,   // internal; not printed since 0.38.0
          /* Execution economics, like the rest of the page: the underlying
             plan's entry-based risk at the stated multiple. The ranking's
             spot-based risk lives in the score, not the note. */
          riskPct: m.primary?.plan?.riskPct != null
            ? +(m.primary.plan.riskPct * Math.abs(l.lev || 1)).toFixed(1) : null,
        })),
      /* The volatility panel must describe the vehicle actually carried.
         A ticked secondary is scored off its own realised vol and has no
         chain, so printing the primary's walls under its ticker would be
         plainly wrong. */
      vol: volCarried,
      contracts: (etf && etf.t !== m.primary?.t) ? 0 : m.vol?.contracts,
    };
  });

  /* THE SEQUENCE. By score (0.46.0; until then immediate first, then score).

     "Immediate" now means one thing only: the wall is inside the 2% band, so
     there is no room to ladder. A leg with no wall at all SCALES over a
     volatility band — scaling needs a price band, not a wall, and without a
     wall nothing is forcing the position on today. Before that change,
     immediate-first would have promoted exactly the legs with no structure
     behind them: GRID led its note on 16 Sep for precisely that reason.

     So the top of the note is now legs whose entry has real
     resistance or support helping it, ranked among themselves by score.
     Expectancy stays the tiebreak inside a band, as before.

     EV/risk below MIN_EV_ON_RISK is excluded from carrying — the view is
     worth less than what is being risked for it. Excluded legs are RETAINED
     with a reason rather than dropped silently, so the omission is visible
     and can be overruled. */
  const carried = themes.filter(t => t.etf?.share);
  /* Fund-level gate results, collected from the theme build. A theme whose
     funds ALL failed is excluded; one with any passing fund is carried with
     only its passing funds. weakLegs lists every failed fund either way. */
  const weak = carried.flatMap(t => t.failedFunds || []);
  if (weak.length) RunLog.warn("calc", "etf.excluded.weak", { legs: weak,
    themesKept: carried.filter(t => !t.allWeak && (t.failedFunds || []).length).map(t => `${t.id}: ${t.legs.map(l => l.tk).join(",")}`) });
  const eligible = carried.filter(t => !t.allWeak);
  if (forced.size) RunLog.info("calc", "etf.forced.carry", { legs: [...forced] });

  const etfOrder = orderByExpectancy(
    eligible.map(t => ({ label: t.etf.tk, themeId: t.id, ev: t.etf.share.expectancy,
                         immediate: t.etf.plan?.execution === "immediate",
                         score: t.etf.share.score ?? 0 })),
    { key: r => r.ev, band: TIE_ETF, sourceRank: r => srcRank[r.themeId] ?? 99, label: "note.order.etf" });

  /* Immediate legs move to the front, each group keeping the expectancy
     order the tie logic just produced, then re-sorted by score within the
     group — the analyst's stated preference. */
  /* 0.46.0: BY SCORE ONLY. "Immediate first" served an execution plan the
     note stopped printing in 0.38.0, and it promoted funds with the least
     structure behind them: NCLD (options grade X, "analyst set immediate")
     led every 16 Dec note and named its PDF ahead of a higher-scoring SMH. */
  const byGroup = [...etfOrder].sort((a, b) => b.score - a.score);
  /* WHO MAY LEAD (0.46.7). The first fund heads the note and names the PDF.
     On 18 Dec NCLD led again — options grade X, 95 sessions of history, and
     a score inflated by volatility so extreme that expectancy on risk maxed
     out. A market-structure note should not open on a fund it can say
     nothing about the options of. The lead needs options graded A or B or at
     least six months (126 sessions) of price history; otherwise the
     highest-scoring fund that qualifies moves to the front and the rest keep
     score order. */
  const LEAD_MIN_SESSIONS = 126;
  const canLead = r => {
    const t = themes.find(x => x.id === r.themeId);
    const L = t?.legs?.find(l => l.tk === r.label) || t?.legs?.[0];
    const n = (menus.find(m => m.id === r.themeId)?.primary?.closes || []).length;
    return /^[AB]$/.test(L?.liq || "") || n >= LEAD_MIN_SESSIONS;
  };
  if (byGroup.length > 1 && !canLead(byGroup[0])) {
    const i = byGroup.findIndex(canLead);
    if (i > 0) {
      const [lead] = byGroup.splice(i, 1);
      RunLog.info("calc", "note.lead.moved", { from: byGroup[0].label, to: lead.label,
        why: `needs options grade A/B or ${LEAD_MIN_SESSIONS} sessions of history` });
      byGroup.unshift(lead);
    }
  }
  RunLog.info("calc", "note.order.etf.grouped", {
    order: byGroup.map(r => `${r.label}:${r.score}`),
    excluded: weak.map(w => w.tk) });

  /* The derivatives panel follows the ETF sequence rather than ranking
     independently. An option is the same idea expressed differently — the
     right tool when spot is not where you want to buy — so reading the note
     theme by theme beats reading it instrument by instrument. Within one
     theme, structures keep their economic order. */
  const etfRank = Object.fromEntries(byGroup.map((r, i) => [r.themeId, i]));
  const optOrder = orderByExpectancy(
    themes.flatMap(t => t.options.map(o => ({
      label: `${t.etf?.tk} ${o.name.toLowerCase()}`, themeId: t.id, structId: o.id,
      evPerRisk: o.econ.ev / Math.max(1, o.pricing.risk) })))
      /* A structure belongs to its theme: if the theme is not carried,
         neither is its option. */
      .filter(r => etfRank[r.themeId] != null),
    { key: r => r.evPerRisk, band: TIE_OPT, sourceRank: r => srcRank[r.themeId] ?? 99, label: "note.order.derivatives" })
    .sort((a, b) => (etfRank[a.themeId] ?? 99) - (etfRank[b.themeId] ?? 99));

  /* ONLY WHAT IS CARRIED IS IN THE NOTE (0.39.1).
     This used to append every theme the gate had excluded. They were never
     printed — the page walks etfOrder — but they were still in note.themes,
     so the drafter wrote a paragraph for each (Semiconductors on 5 Oct,
     Investment Grade Credit the run before: about a hundred words apiece
     that nobody saw), the header's subject line listed an idea the note did
     not contain, the summary was free to argue it, and "accept all" waited
     on a section that was not on the page.
     An excluded theme now lives in weakLegs alone, where the analyst can
     see why and carry it anyway. */
  const orderedThemes = byGroup.map(r => themes.find(t => t.id === r.themeId)).filter(Boolean);
  const dropped = themes.filter(t => !byGroup.some(r => r.themeId === t.id));
  if (dropped.length) RunLog.info("calc", "note.themes.not.carried", {
    themes: dropped.map(t => t.subject), why: "gated out or unscored — kept out of the header, the draft and the page" });

  /* NOTHING TO SAY, NOT SAID (0.46.11). 18 Dec's AIQ paragraph ended on
     "sits 50% of the way up from the low of its three-month range, near the
     middle" — grade C, so no walls or options, and within about 1% of both
     averages. A fund stays in the text only if it has a positioning
     sentence, outsized options volume, or a fact that clears the standout
     floor; otherwise it is in the table and map only. A theme whose funds
     all drop has no paragraph. The lead theme is always written. */
  const hasNews = L => {
    const ok = L.readable ?? /^[AB]$/.test(L.liq || ""), e0 = L.env || {};
    const e = ok ? e0 : { ...e0, iv30: null, ivOverRv: null };
    const v = ok ? (L.vol || {}) : { ...(L.vol || {}), rr25: null, put25: null, call25: null };
    return Boolean(L.positioningSentence || (ok && volumeSentence(L.tk, L.vol)) || standout(e, v).length);
  };
  const omitted = [];
  orderedThemes.forEach((t, i) => {
    for (const L of t.legs || []) { L.inText = hasNews(L); if (!L.inText) omitted.push(L.tk); }
    t.inText = (t.legs || []).some(L => L.inText) || !(t.legs || []).length;
    if (i === 0 && !t.inText) { t.inText = true; if (t.legs?.[0]) { t.legs[0].inText = true; omitted.splice(omitted.indexOf(t.legs[0].tk), 1); } }
  });
  if (omitted.length) RunLog.info("calc", "note.text.omitted", { funds: omitted,
    themes: orderedThemes.filter(t => !t.inText).map(t => t.subject),
    why: "no positioning sentence, no outsized volume and no standout fact — table and map only" });

  const dirs = [...new Set((orderedThemes.length ? orderedThemes : themes).map(t => t.direction))];
  const meta = {
    /* 0.46.7: themes the gate dropped, so the summary leaves them out. */
    notCarried: dropped.map(t => t.subject),
    /* 0.46.9: a news story used as the source is cited, with its link. */
    newsSource: parsed?.newsSource || null,
    date: settings.date || new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }),
    ...analystMeta(settings, parsed),
    direction: dirs.length === 1 ? dirs[0] : "mixed",
    subjects: orderedThemes.map(t => t.subject),
    analyst: settings.analyst || { name: "Mike O'Rourke, CMT", title: "Chief Market Strategist",
                                   email: "morourke@jonestrading.com", phone: "203.413.5020" },
    model: parsed.model,
  };

  const note = {
    /* Correlation across the CARRIED legs. Not part of any ordering — see
       correlation.js for why ranking is deliberately left alone. It informs
       sizing and flags the leg that is not in the trade. */
    correlation: (() => {
      const c = analyzeCorrelation(orderedThemes
        .filter(t => t.etf?.tk)
        /* Plain price correlation (0.46.0): the note states no direction,
           so a sign flipped by the theme's direction would describe
           positions the note does not hold. */
        .map(t => ({ ticker: t.etf.tk, direction: "bullish",
                     bars: menus.find(m => m.id === t.id)?.primary?.closes,
                     /* The argument the theme rests on, so the note can tell a
                        leg that ignores the catalyst from one that was never
                        meant to follow it (KWEB, 1 Dec). */
                     cluster: menus.find(m => m.id === t.id)?.cluster ?? t.cluster ?? null,
                     subject: t.subject,
                     riskPct: t.etf.share?.riskPct })));
      return c && { ...c, sentence: correlationNote(c) };
    })(),
    meta, themes: orderedThemes, etfOrder: byGroup, optOrder, weakLegs: weak,
    contra: Boolean(parsed.contra),
    /* Risks come straight from the extractor and are printed as written, so
       they are translated here (0.43.0): "Bearish" never reaches the page. */
    risks: (parsed.risks || []).map(sanitize),
    prose: settings.prose || { summary: "", themes: {}, execution: "" },
  };
  RunLog.fact("note.composed", { themes: themeIds, etf: etfOrder.map(r => r.label), opts: optOrder.map(r => r.label) },
              { src: "compose" });
  return note;
}

/* Compact view of the model for the draft prompt — enough to write from,
   without the chain. Numbers are pre-formatted so the model quotes them
   rather than recomputing. */
export function draftContext(note) {
  const usedShared = new Set();
  let opener = 0;
  return {
    /* The draft has to know it is a fade. Without this the extractor returned
       bearish themes and the drafter wrote them up as ordinary bearish views,
       never engaging with the document they were taken against — which is the
       whole point of a contra note. */
    contra: Boolean(note.contra),
    title: note.meta.title, subtitle: note.meta.subtitle, date: note.meta.date,
    themesNotInNote: note.meta.notCarried || [],
    /* 0.46.11: funds in the table only — never named in the text. */
    fundsInTableOnly: note.themes.flatMap(t => (t.legs || []).filter(L => L.inText === false).map(L => L.tk)),
    /* 0.46.9: cite a news story by name; say "closed" only after the close. */
    /* 0.46.10: the headline is not passed — headlines name companies, and the
       note opens on the publication alone. */
    ...(note.meta.newsSource?.publication ? { newsSource: { publication: note.meta.newsSource.publication } } : {}),
    preparedDuringSession: (() => { const et = new Date(new Date().toLocaleString("en-US", { timeZone: "America/New_York" }));
      const m = et.getHours() * 60 + et.getMinutes(), d = et.getDay(); return d >= 1 && d <= 5 && m >= 570 && m < 960; })(),
    /* No execute window and no hold window: the note names neither. */
    risks: note.risks,
    themes: note.themes.filter(t => t.inText !== false).map(t => ({
      /* STANCE, not direction (0.43.0). The drafter writes the words it is
         given; handed "bearish" it wrote "We are bearish on…". It now sees
         only "constructive" or "cautious". */
      /* MARKET STRUCTURE (0.46.0): no stance reaches the drafter. The note
         states no view on an industry, and what it is not given it cannot
         write. The evidence still travels — it is the source of the market
         CONDITIONS the paragraph opens on. */
      subject: t.subject, evidence: t.evidence, rationale: t.rationale,
      catalyst: t.catalyst?.description || null, catalystDate: t.catalyst?.date || null,
      ...(() => { const etfs = (t.legs || []).filter(L => L.inText !== false).map(L => {
        /* WHAT THE DRAFTER IS GIVEN IS WHAT IT WILL WRITE (rule 6), so the
           model it sees contains no entry, no scale band, no weighted
           average, no stop and no risk figure. Until 0.37 it carried all
           five and the paragraph was a set of instructions. It now carries
           the wall that frames an entry and facts about the environment;
           how to act on them is the reader's decision.
           The last sale is still withheld — it is stale by the time the
           note is read — so distances are sent as percentages and the wall
           as a level. */
        const w = L.wall, e0 = L.env || {};
        /* GRADES A AND B ONLY ARE WRITTEN ABOUT (0.46.3). For a thinner
           chain the drafter gets no wall, implied volatility, skew or
           option-implied range — what it is not given it cannot write. The
           table and map still carry the data. */
        const ok = L.readable ?? /^[AB]$/.test(L.liq || "");
        const e = ok ? e0 : { ...e0, iv30: null, ivOverRv: null,
          ...(e0.rangeBasis === "realised" ? {} : { rangeLo: null, rangeHi: null }) };
        const v = ok ? (L.vol || {}) : { ...(L.vol || {}), rr25: null, put25: null, call25: null };
        const range = e.rangeLo != null ? `${fmt(e.rangeLo, 0)} to ${fmt(e.rangeHi, 0)}` : null;
        const sp = ok && v.put25 != null && v.call25 != null
          ? skewPlain(L.tk, v.put25, v.call25, PLAIN_OPENERS[opener++ % PLAIN_OPENERS.length]) : null;
        return {
          ticker: L.tk,
          /* Both walls and their distances, verbatim (0.46.0); for a grade C
             or X chain, the fixed "too thin to read" sentence (0.46.3). */
          positioningSentence: L.positioningSentence,
          noChain: !(L.vol?.iv30 != null || L.vol?.putWall != null || L.vol?.callWall != null),
          optionsInText: ok,
          /* UNITS AND DECIMALS (0.46.1). Every figure travels as the string
             it should read as — fixed decimal, unit attached. */
          ...(e.vsMa50Pct != null ? { versusFiftyDayAverage: rel(e.vsMa50Pct) } : {}),
          ...(e.ma200 != null ? { twoHundredDayAverage: fmt(e.ma200), versusTwoHundredDayAverage: rel(e.vsMa200Pct) } : {}),
          ...(v.rr25 != null ? { riskReversal25Delta: `${fx(v.rr25, 2)} vol points` } : {}),
          ...(v.put25 != null && v.call25 != null ? { put25DeltaVol: `${fx(v.put25)}%`, call25DeltaVol: `${fx(v.call25)}%` } : {}),
          /* Skew in plain English (0.46.3): copied verbatim right after any
             mention of the risk reversal or the 25-delta volatilities. The
             band word is the only way the drafter may characterise skew. */
          ...(sp ? { skewBand: skewBand(v.put25, v.call25), skewPlainSentence: sp } : {}),
          /* Outsized options volume (0.46.6), grades A and B only. */
          ...(ok && volumeSentence(L.tk, L.vol) ? { volumeSentence: volumeSentence(L.tk, L.vol) } : {}),
          ...(range ? { oneMonthRange: range, rangeBasis: e.rangeBasis === "realised"
            ? `realised volatility over ${e.rangeWindow} sessions${e.rangeWindow < 30 ? " — all the history this fund has" : ""}`
            : "option-implied" } : {}),
          ...(e.ivOverRv != null ? {
            impliedVol: `${fx(e.iv30)}%`, realisedVol: `${fx(e.rv30)}%`,
            impliedVersusRealised: e.ivOverRv >= 1.1 ? "implied above realised — options are pricing more movement than the tape has delivered"
              : e.ivOverRv <= 0.9 ? "implied below realised — options are pricing less movement than the tape has delivered"
              : "implied in line with realised" } : e0.rv30 != null ? { realisedVol: `${fx(e0.rv30)}%` } : {}),
          ...(e.avgDailyMovePct != null ? { averageDailyMove: `${fx(e.avgDailyMovePct)}%` } : {}),
          /* The actual position, not a 20/80 bucket (0.46.1). */
          ...(e.rangePosition != null ? {
            threeMonthCloseRange: `${fmt(e.closeLo)} to ${fmt(e.closeHi)}`,
            positionInThreeMonthRange: `${Math.round(e.rangePosition)}% of the way up from the low (${rangeWords(e.rangePosition)})` } : {}),
          /* WHAT STANDS OUT (0.46.1): only the one or two unusual facts,
             picked here; options facts only for grades A and B. */
          standoutFacts: (() => {
            const out = pickStandout(standout(e, v), usedShared);
            /* 0.46.6: a fund with no positioning sentence must still be named,
               so it always gets one price fact. */
            if (!out.length && !L.positioningSentence)
              out.push(e.rangePosition != null ? "positionInThreeMonthRange" : "versusFiftyDayAverage");
            return out;
          })(),
        };
      });
        /* `etf` stays as the first fund so anything reading the old shape
           still works; `etfs` is every fund carried, and the expression
           sentence names them all. */
        return { etf: etfs[0] || null, etfs };
      })(),
      vol: t.vol && (t.legs?.[0]?.readable ?? true) && { rr25: t.vol.rr25, term: t.vol.termSlope },
      /* No option reaches the drafter while options are out of the note
         (PUBLISH_OPTIONS): what it is not given it cannot write. */
      options: (PUBLISH_OPTIONS ? t.options : []).map(o => ({
        /* As it should read in a sentence: the fund it is written on, the
           expiry in words, the strikes as "77/75". Premiums keep two
           decimals — `fmt` drops trailing zeros, right for a 600 strike and
           wrong for money: "a debit of 0.5" printed on 5 Oct. */
        underlying: o.underlying || t.etf?.tk, structure: o.name, expiry: longExpiry(o.expiry),
        ...(strikesText(o.legText) ? { strikes: strikesText(o.legText) } : { legs: o.legText }),
        net: money(Math.abs(o.pricing.net) / 100), debitOrCredit: o.pricing.net > 0 ? "debit" : "credit",
        /* Withheld when Compliance turns payoff figures off (disclosures.js):
           what the drafter is not given it cannot write. */
        ...(SHOW_PAYOFF_FIGURES ? { maxGain: (o.pricing.gainUnbounded ?? o.pricing.uncapped) ? "uncapped" : money(o.pricing.maxGain / 100) } : {}),
        /* Max loss travels with max gain (Rule 2220 balance). POP does NOT
           reach the drafter: it is a projected outcome, which market
           commentary may not carry. It stays on screen and in the ledger. */
        maxLoss: o.pricing.lossUnbounded ? "unlimited"
          : money(Math.abs(Math.min(0, o.pricing.maxLossFull ?? o.pricing.maxLoss)) / 100),
        ...(SHOW_PAYOFF_FIGURES ? { breakeven: (o.pricing.breakevens || []).join(" / ") || null } : {}),
        why: o.why,
      })),
    })),
  };
}
