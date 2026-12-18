import { Fragment, useEffect, useRef, useState } from "react";
import RunLog from "../lib/runlog.js";
import "../styles/note.css";
import { APPROVED, SHOW_PAYOFF_FIGURES, PUBLISH_OPTIONS, MAST, FOOTER, LEGEND, APPENDIX, REDISTRIBUTION } from "./disclosures.js";
import { NEAR_WALL_PCT, MIN_WALL_OI } from "../lib/environment.js";
import { longExpiry } from "../lib/dates.js";
import { stanceOf, bannedIn, structureFlags } from "../lib/lexicon.js";
import { ISSUER } from "../lib/issuers.js";

const f = (n, d = 2) => n == null || isNaN(n) ? "—" : Number(n).toFixed(d);

/* How far down page 1 the content may run before it meets the legend,
   which is pinned above the footer rule (bottom 14.2mm, three lines). Since
   0.39.0 nothing else is pinned: the sign-off is in the flow. */
const PAGE1_LIMIT_MM = 273;
/* The tight step closes up spacing; past this overage it cannot save the
   page, so Auto goes straight to two pages. */
const TIGHT_MM = 10;
/* One body line: 8.9pt at 1.36 leading. Used to turn an overage in
   millimetres into something an analyst can act on. */
const LINE_MM = 8.9 * 1.36 * 25.4 / 72;
const pct = (n, d = 1) => n == null ? "—" : `${n >= 0 ? "+" : ""}${Number(n).toFixed(d)}%`;
const Arrow = ({ d }) => <span className={d === "bearish" ? "dn" : "up"}>{d === "bearish" ? "▼" : "▲"}</span>;

function Wordmark() {
  return <span className="wm"><span className="a">Jones</span><span className="b">Trad</span>
    <span className="dot-i"><span className="b">{"ı"}</span><i className="mark" /></span><span className="b">ng</span></span>;
}
function Foot({ n }) { return <div className="foot"><b>JonesTrading</b><i>{FOOTER}</i><span>Page {n}</span></div>; }
/* Max loss beside max gain — Rule 2220 balance. A naked short leg has no
   finite worst case, and printing the scan's edge value would understate it. */
function maxLossText(pr) {
  if (pr.lossUnbounded) return "unlimited";
  const v = pr.maxLossFull ?? pr.maxLoss;
  return v == null || !isFinite(v) ? "\u2014" : "$" + f(Math.abs(Math.min(0, v)) / 100);
}

/* Editable paragraph. onChange fires on blur so typing is not re-rendered
   on every keystroke. */
/* Lead-in fixed, body editable, accept button per section. Unaccepted
   sections carry a draft rule on screen and print clean either way. */
function Para({ lead, text, onChange, k, accepted, onAccept }) {
  const editable = Boolean(onChange);
  return (
    <p className={`para${editable && !accepted ? " unaccepted" : ""}`} data-k={k}>
      {lead && <span className="lead" contentEditable={false}>{lead} </span>}
      {/* Native spellcheck: squiggles plus the browser's own right-click
          replacements, which beats shipping a dictionary. No lang is forced —
          pinning en-US would put a squiggle under "realised" and offer to
          "correct" it, against the house rule. */}
      <span className="body" contentEditable={editable} spellCheck={editable} suppressContentEditableWarning
            onInput={() => accepted && onAccept?.(k, false)}
            onBlur={e => onChange?.(e.currentTarget.innerText)}>{text}</span>
      {editable && onAccept && text && (
        <button className={`acc${accepted ? " on" : ""}`} contentEditable={false}
                onClick={() => onAccept(k, !accepted)}
                title={accepted ? "Accepted — click to reopen" : "Accept this section"}>
          {accepted ? "\u2713 accepted" : "accept"}
        </button>
      )}
    </p>
  );
}


export default function NoteView({ note, layout = "auto", onProse, accepted = {}, onAccept }) {
  const { meta, themes, etfOrder, optOrder, risks, prose } = note;

  /* THE FOUR WORDS, CHECKED ON THE PAGE (0.43.0). The draft is translated
     and the drafter is told, but the analyst edits after both, and risks
     and structure notes arrive by other routes. Everything that prints —
     except the approved disclosures — is checked here, and anything found
     is shown above the page, never on it. Also a risk line using a word
     that is a carried ticker ("Spy scandal" beside SPY, 16 Dec). */
  const wordHits = (() => {
    const out = [];
    const sections = [["Summary", prose?.summary],
      ...themes.map(t => [t.subject, prose?.themes?.[t.id]]),
      ...(risks || []).map((r, i) => [`Risk ${i + 1}`, r]),
      ["Correlation", note.correlation?.sentence],
      ...(PUBLISH_OPTIONS ? themes.flatMap(t => (t.options || []).map(o => [`${o.name} note`, o.why])) : [])];
    for (const [where, text] of sections) {
      const w = bannedIn(text);
      if (w.length) out.push(`${where} uses ${w.map(x => `"${x}"`).join(", ")}`);
    }
    /* 0.46.0: market structure only — no view, no way to act, no fundamentals. */
    for (const [where, text] of [["Title", meta.title], ...sections])
      for (const h of structureFlags(text)) out.push(`${where} reads as ${h.id} ("${h.phrase}") — the note describes market structure only`);
    /* 0.44.6: no company named anywhere that prints, theme names included. */
    for (const [where, text] of [["Theme names", themes.map(t => t.subject).join(" · ")], ...sections]) {
      const m = String(text || "").match(ISSUER);
      if (m) out.push(`${where} names a company ("${m[0]}") — use its sector or a descriptor`);
    }
    const tks = [...new Set(themes.flatMap(t => (t.legs || []).map(l => l.tk)).filter(Boolean))];
    (risks || []).forEach((r, i) => {
      const clash = tks.find(tk => new RegExp(`\\b${tk}\\b`, "i").test(r) && !new RegExp(`\\b${tk}\\b`).test(r));
      if (clash) out.push(`Risk ${i + 1} uses "${r.match(new RegExp(`\\b${clash}\\b`, "i"))[0]}", which reads as the ticker ${clash}`);
    });
    return out;
  })();
  const T = Object.fromEntries(themes.map(t => [t.id, t]));
  const themeRows = etfOrder.map(r => T[r.themeId]).filter(Boolean);
  /* One row per FUND, not per theme (0.39.0): a theme may carry several
     ETFs, and each is printed with its own levels. A theme built before
     legs existed is read as a single leg so old notes still render. */
  const legRows = themeRows.flatMap(t => (t.legs?.length ? t.legs
      : [{ tk: t.etf?.tk, price: t.etf?.price, vol: t.vol, wall: t.wall, env: t.env, liq: t.etf?.liq }])
    .filter(l => l.tk).map((l, i, arr) => ({ ...l, t, first: i === 0, n: arr.length })));
  /* Options are out of the published note (PUBLISH_OPTIONS, 0.45.0); they
     stay in the ranking explainer. */
  const optRows = (PUBLISH_OPTIONS ? optOrder : []).map(r => ({ t: T[r.themeId], o: T[r.themeId]?.options.find(x => x.id === r.structId) }))
                          .filter(x => x.t && x.o);
  /* ONE-SIDED WALLS PLOT (0.46.3). 18 Dec left AIQ off the map although it
     had a put wall at 50 — only the call side was too thin. A fund with
     either wall is plotted; the missing side is marked "no call wall" /
     "no put wall" where a mirror of the other side would put it. */
  const mapRows = legRows.filter(l => (l.vol?.putWall || l.vol?.callWall) && l.price);
  const unplotted = legRows.filter(l => !(l.vol?.putWall || l.vol?.callWall)).map(l => l.tk);
  /* ONLY LEVERED FUNDS THE ANALYST SELECTED (0.40.2). The tool also finds
     levered funds it does not carry (t.levered) and used to print them "for
     reference" — SOXS appeared on 5 Oct beside a theme that had not chosen
     it. Vehicle Screening was removed for the same reason: the page shows
     what was selected, not what was considered. */
  const levRows = themeRows.flatMap(t => (t.leveredCarried || []).map(l => ({ ...l, t })));

  /* EXHIBIT NUMBERS ARE ASSIGNED BY WHAT RENDERS, in page order. Vehicle
     Screening, Structure Notes and Option Leg Detail are gone; what is left
     is the map, the levels table, the structures and the levered funds. */
  const hasOpts = optRows.length > 0;
  const EX_ORDER = [["map", mapRows.length > 0], ["etf", true], ["deriv", hasOpts], ["lev", levRows.length > 0]];
  const exNo = key => {
    let n = 0;
    for (const [k, shown] of EX_ORDER) { if (shown) n++; if (k === key) return n; }
    return null;
  };
  const subjLine = meta.subjects.join("  ·  ");

  /* ONE PAGE WHEN IT FITS, TWO WHEN IT DOES NOT (0.39.0), in four steps
     (0.42.0). Page 1 is measured and, in Auto, each step is tried only when
     the one before it runs past the legend:

       one        everything on page 1
       tight      the same, with spacing closed up — 1 Dec missed one page
                  by 0.4mm and fell to three pages with half of page 1 blank
       p1:N       two pages, page 1 carrying the prose and the first N
                  exhibits in order (map, levels, structures, levered); the
                  rest, then the risks and correlation, on page 2. N starts
                  at all but the last (page 2 is never risks alone) and
                  comes down one at a time (0.45.0) —
                  on 16 Dec the levels table fitted in the 50mm left under
                  the map but was sent to page 2 because the only steps
                  were "map alone" and "everything".
       p1:0       prose alone on page 1 (the old map2)

     Whatever exhibits stay on page 1 are anchored to the foot of the page,
     just above the legend: the space left over goes between the prose and
     Exhibit 1 rather than under the signature.

     "One page" tries one then tight; "Two pages" tries p1:N down to p1:0.
     Falling back is sticky for a given note: re-trying a fuller page the
     moment a sparser one fits would oscillate on every keystroke. It is
     tried again only when the CONTENT changes — a new draft, a fund added
     or removed. */
  const flowRef = useRef(null);
  const [overflow, setOverflow] = useState(null);
  const contentKey = `${layout}:${prose?.summary?.length || 0}:${Object.values(prose?.themes || {}).join("").length}:${legRows.length}:${optRows.length}:${levRows.length}`;
  const nEx = EX_ORDER.filter(([, shown]) => shown).length;
  /* At most nEx-1: page 2 always keeps at least the last exhibit, so it is
     never a page of four risk bullets and nothing else. */
  const TWO = Array.from({ length: nEx }, (_, i) => `p1:${nEx - 1 - i}`);
  const STEPS = layout === "one" ? ["one", "tight"] : layout === "two" ? TWO : ["one", "tight", ...TWO];
  const [spill, setSpill] = useState({ key: null, step: 0 });
  const step = STEPS[spill.key === contentKey ? Math.min(spill.step, STEPS.length - 1) : 0];
  const mode = step === "one" || step === "tight" ? "one" : "two";
  const onP1 = mode === "two" ? +step.slice(3) : nEx;      // exhibits on page 1
  const mapOnPage1 = mapRows.length > 0 && onP1 >= 1;
  /* The anchor: extra space above Exhibit 1, in mm, so page 1's exhibits
     sit at its foot. Keyed to content and step so a new layout starts at 0. */
  const [pad, setPad] = useState({ key: null, mm: 0 });
  const padKey = `${contentKey}:${step}`;
  const padMm = pad.key === padKey ? pad.mm : 0;
  /* One page: a gap above the map/risks row and above each table after it. */
  const oneGaps = nEx - (mapRows.length > 0 ? 1 : 0) + 1;
  const Gap = () => mode === "one" && padMm > 0 ? <div className="gap" style={{ height: `${(padMm / oneGaps).toFixed(2)}mm` }} /> : null;
  const ANCHOR_GAP_MM = 1.5;
  const SPREAD_MAX_MM = 6;

  const lastFit = useRef(undefined);
  useEffect(() => {
    const el = flowRef.current;
    if (!el) return;
    const check = () => {
      const page = el.closest(".page");
      if (!page) return;
      /* A resize from a layout already replaced must not log or anchor. */
      if (page.dataset.step !== step) return;
      const box = page.getBoundingClientRect();
      if (!box.width) return;
      const mmPerPx = 210 / box.width;
      const used = (el.getBoundingClientRect().bottom - box.top) * mmPerPx - padMm;
      const over = used > PAGE1_LIMIT_MM ? +(used - PAGE1_LIMIT_MM).toFixed(1) : null;
      const hasProse = Boolean(prose?.summary);

      const i = STEPS.indexOf(step);
      if (over != null && i < STEPS.length - 1) {
        /* Closing up spacing buys a few millimetres, not a theme's worth:
           past TIGHT_MM it cannot help, so go straight to two pages. */
        const next = STEPS[i + 1] === "tight" && over > TIGHT_MM ? i + 2 : i + 1;
        RunLog.info("ui", "page1.layout", { from: step, to: STEPS[next], usedMm: +used.toFixed(1), limitMm: PAGE1_LIMIT_MM,
          overMm: over, funds: legRows.length, structures: optRows.length,
          why: step === "one" ? "the exhibits do not fit beneath the prose on one sheet"
             : step === "tight" ? "closing up the spacing was not enough"
             : `${onP1} exhibit${onP1 === 1 ? "" : "s"} do not fit beneath the prose` });
        setSpill({ key: contentKey, step: next });
        return;                       // re-measures on the next paint
      }
      setOverflow(over);
      /* Fits: anchor page 1's exhibits to the foot of the page. */
      /* Spare space on page 1. Two pages: all of it above Exhibit 1, so the
         exhibits sit on the legend. One page (0.44.5): shared evenly between
         the sections below the prose, at most SPREAD_MAX_MM per gap — on
         16 Dec the tight step left 22mm blank under Exhibit 3. */
      const slack = over == null ? Math.max(0, +(PAGE1_LIMIT_MM - ANCHOR_GAP_MM - used).toFixed(1)) : 0;
      const want = mode === "two" ? (onP1 > 0 ? slack : 0)
                 : Math.min(slack, oneGaps * SPREAD_MAX_MM);
      if (Math.abs(want - padMm) > 0.5) setPad({ key: padKey, mm: want });
      const state = `${step}:${over == null}`;
      if (hasProse && lastFit.current !== state) {
        lastFit.current = state;
        const m = { mode, step, layout, exhibitsOnPage1: mode === "two" ? onP1 : nEx, anchorMm: padMm, usedMm: +used.toFixed(1), limitMm: PAGE1_LIMIT_MM, overMm: over,
                    overLines: over == null ? null : Math.max(1, Math.ceil(over / LINE_MM)),
                    themes: themeRows.length, funds: legRows.length };
        if (over == null) RunLog.info("ui", "page1.fits", m);
        else RunLog.warn("ui", "page1.overflow", { ...m,
               note: mode === "one" ? "one page was forced and the content runs past the legend"
                                    : mapOnPage1 ? "the prose and map run past the legend" : "the prose alone runs past the legend" });
      }
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [prose, contentKey, layout, step, padMm]);

  /* ── pieces, placed differently by the two layouts ─────────────── */
  const Prose = (
    <div className="prose2">
      <Para lead="Summary:" k="summary" text={prose.summary} onChange={onProse && (v => onProse("summary", v))}
            accepted={accepted.summary} onAccept={onAccept} />
      {/* 0.46.9: the news story the note was written from, cited with its link. */}
      {meta.newsSource && (meta.newsSource.publication || meta.newsSource.url) && (
        <p className="srcline">Source: {meta.newsSource.publication && <i>{meta.newsSource.publication}</i>}
          {meta.newsSource.headline && <>{meta.newsSource.publication ? ", " : ""}“{meta.newsSource.headline}”</>}
          {meta.newsSource.date && <>, {meta.newsSource.date}</>}.
          {meta.newsSource.url && <> <a href={meta.newsSource.url} target="_blank" rel="noopener noreferrer">{meta.newsSource.url.replace(/^https?:\/\/(www\.)?/, "").slice(0, 60)}{meta.newsSource.url.replace(/^https?:\/\/(www\.)?/, "").length > 60 ? "…" : ""}</a></>}
        </p>
      )}
      {themeRows.map(t => (
        <Para key={t.id} lead={`${t.subject}.`} k={t.id} text={prose.themes[t.id] || ""}
              onChange={onProse && (v => onProse(t.id, v))}
              accepted={accepted[t.id]} onAccept={onAccept} />
      ))}
    </div>
  );

  /* THE 200-DAY AVERAGE ON THE MAP (0.42.0). A grey tick on each fund's
     axis, labelled beneath. The axis widens to take it in, but only so far:
     an average more than MA_REACH wall-spans beyond the walls would squeeze
     the walls into a corner, so it is pinned at the edge with an arrow and
     its value, still printed, says where it is. */
  const MA_REACH = 1.2;
  const anyMa = mapRows.some(l => l.env?.ma200 != null);
  const Map = mapRows.length > 0 && (
    <div className="exhblk">
      <div className="exh first">Exhibit {exNo("map")}: Positioning Map — {anyMa ? "Price, Walls and 200-Day Average" : "Last Price and Open-Interest Walls"}</div>
      <div className="pm">
        {mapRows.map(l => {
          const pw = l.vol.putWall || null, cw = l.vol.callWall || null;
          const lo = pw ?? +(l.price - (cw - l.price)).toFixed(2), hi = cw ?? +(l.price + (l.price - pw)).toFixed(2);
          const span = hi - lo, pad = span * 0.42;
          const ma = l.env?.ma200 ?? null;
          const maIn = ma != null ? Math.min(Math.max(ma, lo - span * MA_REACH), hi + span * MA_REACH) : null;
          const off = ma != null && maIn !== ma ? (ma < maIn ? "l" : "r") : null;
          const a = Math.min(lo - pad, maIn != null ? maIn - span * 0.12 : Infinity, l.price - span * 0.12);
          const b = Math.max(hi + pad, maIn != null ? maIn + span * 0.12 : -Infinity, l.price + span * 0.12);
          const fr = x => (x - a) / (b - a);
          const X = x => `calc(11mm + ${fr(x)} * (100% - 14mm))`;
          /* When the last price sits almost on a wall the two labels land on
             top of each other (RSP at 210.43 against a 210 put wall), so the
             price label drops beneath the axis — and leans AWAY from that
             wall, because centred beneath it sat on the wall's tick (SOXX
             143.80 under a 145 call wall, 1 Dec). */
          const dP = Math.abs(fr(l.price) - fr(lo)), dC = Math.abs(fr(l.price) - fr(hi));
          const crowded = Math.min(dP, dC) < 0.1;
          const lean = crowded ? (dC < dP ? " lean-l" : " lean-r") : "";
          /* The average's label sits beneath the axis too; when the price
             label is down there and close by, the average's leans the other
             way. */
          const maLean = ma != null && crowded && Math.abs(fr(maIn) - fr(l.price)) < 0.14
            ? (dC < dP ? " lean-r" : " lean-l") : "";
          return <div className={`row${crowded || ma != null ? " crowded" : ""}`} key={l.tk}>
            <span className="tk">{l.tk}</span><div className="ax" />
            {pw != null ? <><div className="wall p" style={{ left: X(lo) }} /><span className="lab p" style={{ left: X(lo) }}>{lo}</span></>
              : <span className="lab none" style={{ left: X(lo) }}>no put wall</span>}
            {cw != null ? <><div className="wall c" style={{ left: X(hi) }} /><span className="lab c" style={{ left: X(hi) }}>{hi}</span></>
              : <span className="lab none" style={{ left: X(hi) }}>no call wall</span>}
            {ma != null && <>
              <div className="ma" style={{ left: X(maIn) }} />
              <span className={`lab m${maLean}`} style={{ left: X(maIn) }}>
                {off === "l" ? "\u25C2 " : ""}200d {f(ma)}{off === "r" ? " \u25B8" : ""}</span>
            </>}
            <div className="spot" style={{ left: X(l.price) }} />
            <span className={`lab s${crowded ? " lo" : ""}${lean}`} style={{ left: X(l.price) }}>{f(l.price)}</span>
          </div>;
        })}
      </div>
      <div className="src">Put wall green, call wall red, last price ringed{anyMa ? ", 200-day average of closes grey (\u25C2 \u25B8 beyond the scale shown)" : ""}. A wall is the strike holding the most open interest on that side, not a level price is expected to reach or hold.
        {unplotted.length > 0 && <> {unplotted.join(", ")} {unplotted.length > 1 ? "have" : "has"} no open-interest walls to plot.</>}</div>
    </div>
  );

  /* Risks and correlation sit beside the map on a one-page note, and on
     page 2 beneath the tables when the note runs to two (0.42.0): the map
     is the more useful thing to have next to the prose. The signature stays
     on page 1 either way. */
  const RisksBlock = (
    <>
      {risks.length > 0 && <>
        <div className="rh" style={{ marginTop: 0 }}>What Could Shift Positioning</div>
        {risks.slice(0, 4).map((r, i) => <div className="risk" key={i}><b>{r}</b></div>)}
      </>}
      {/* Sizing context, not ranking: several funds on one thesis are one
          position. Silent when there is nothing to say. */}
      {note.correlation?.sentence && <div className="rnote"><b>Correlation.</b> {note.correlation.sentence}</div>}
    </>
  );
  const Sig = (
    <div className="sig"><b>{meta.analyst.name}</b> · {meta.analyst.title}<br />
      <span className="em">{meta.analyst.email}</span> · {meta.analyst.phone}</div>
  );
  const Side = <div className="rail">{RisksBlock}{Sig}</div>;
  const hasRisks = risks.length > 0 || Boolean(note.correlation?.sentence);

  const anyRealised = legRows.some(l => l.env?.rangeBasis === "realised");
  const Levels = (
    <div className="exhblk">
      <div className="exh">Exhibit {exNo("etf")}: Market Structure Positioning — Levels, Trading Range and Volatility</div>
      {/* LEVELS, NOT A PLAN. Where the market is and where the walls sit;
          what to do about it is the reader's. One row per fund carried. */}
      <table className="x lv"><thead><tr><th>Theme</th><th className="c">ETF</th><th className="c nw">Last</th><th className="c nw">Put wall</th><th className="c nw">Call wall</th><th className="c">One-month range</th><th className="c nw">3-month closes</th><th className="c nw">In range</th><th className="c nw">vs 50-day</th><th className="c nw">IV30 / RV30</th><th className="c nw">Avg day</th><th className="c">25Δ Put / Call</th><th className="c nw">25ΔRR</th><th className="c nw">Options</th></tr></thead><tbody>
        {legRows.map(l => { const e = l.env || {}, v = l.vol || {}; return <tr key={l.t.id + l.tk}>
          <td className={l.t.subject.length > 30 ? "" : "nw"}>{l.first ? l.t.subject : ""}</td><td className="c"><b>{l.tk}</b></td><td className="c">{f(l.price)}</td>
          <td className="c">{v.putWall != null ? `${v.putWall} (${pct(e.putWallDistPct)})` : v.thinPut ? "thin" : "—"}</td>
          <td className="c">{v.callWall != null ? `${v.callWall} (${pct(e.callWallDistPct)})` : v.thinCall ? "thin" : "—"}</td>
          <td className="c">{e.rangeLo != null ? `${f(e.rangeLo, 0)} – ${f(e.rangeHi, 0)}${e.rangeBasis === "realised" ? " \u2020" : ""}` : "—"}</td>
          <td className="c">{e.closeLo != null ? `${f(e.closeLo)} – ${f(e.closeHi)}` : "—"}</td>
          <td className="c">{e.rangePosition != null ? `${e.rangePosition}%` : "—"}</td>
          <td className="c">{e.vsMa50Pct != null ? pct(e.vsMa50Pct) : "—"}</td>
          <td className="c">{e.iv30 != null || e.rv30 != null ? `${e.iv30 != null ? f(e.iv30, 1) : "—"} / ${e.rv30 != null ? f(e.rv30, 1) : "—"}` : "—"}</td>
          <td className="c">{e.avgDailyMovePct != null ? f(e.avgDailyMovePct, 1) + "%" : "—"}</td>
          {/* 0.46.3: every grade — "the data can be included in the table";
              the text writes only about grades A and B. */}
          <td className="c">{v.put25 != null && v.call25 != null ? `${f(v.put25, 1)} / ${f(v.call25, 1)}` : "—"}</td>
          <td className="c">{v.rr25 != null ? (v.rr25 > 0 ? "+" : "") + f(v.rr25) : "—"}</td>
          <td className="c">{l.liq ? `grade ${l.liq}` : "—"}</td></tr>; })}
      </tbody></table>
      <div className="src">Walls show distance from the last price. One-month range is one standard deviation from option prices, not a forecast or price objective{anyRealised ? " (\u2020 from realised volatility; no option chain)" : ""}. In range: position in the 3-month closing range. Avg day: average close-to-close move, 20 sessions. Funds listed are those whose prices are most directly exposed to the conditions described; listing is not a recommendation.</div>
    </div>
  );

  const Derivs = hasOpts && (
    <div className="exhblk">
      <div className="exh">Exhibit {exNo("deriv")}: Derivatives Expression — Illustrative Structures</div>
      <table className="x"><thead><tr><th>Theme</th><th className="c">ETF</th><th>Structure</th><th className="c">Expiry</th><th className="c">Legs</th><th className="c">Net</th><th className="c">Max loss</th>{SHOW_PAYOFF_FIGURES && <><th className="c">Max gain</th><th className="c">Breakeven</th></>}<th>Note</th></tr></thead><tbody>
        {optRows.map(({ t, o }) => <tr key={t.id + o.id}><td className={t.subject.length > 30 ? "" : "nw"}><Arrow d={t.direction} /> {t.subject}</td>
          {/* The option's OWN underlying. This printed the theme's first
              fund, which is the same thing only while that fund is the
              primary — and funds are now ordered by wall proximity. */}
          <td className="c">{o.underlying || t.etf.tk}</td>
          <td className="nw">{o.name}</td><td className="c nw">{longExpiry(o.expiry)}</td><td className="c nw">{o.legText}</td>
          <td className="c nw">${f(Math.abs(o.pricing.net) / 100)} {o.pricing.net > 0 ? "dr" : "cr"}</td>
          <td className="c">{maxLossText(o.pricing)}</td>
          {SHOW_PAYOFF_FIGURES && <><td className="c">{(o.pricing.gainUnbounded ?? o.pricing.uncapped) ? "uncapped" : "$" + f(o.pricing.maxGain / 100)}</td>
          <td className="c">{o.pricing.breakevens.join(" / ") || "—"}</td></>}<td>{o.why}</td></tr>)}
      </tbody></table>
      <div className="src">Per share at expiration at indicative marks ({[...new Set(optRows.map(x => x.o.pricing.priceSource))].join(" / ") || "the chain"}), before costs; one contract is 100 shares. Illustrations of how the view could be expressed with defined risk.</div>
    </div>
  );

  const Lev = levRows.length > 0 && (
    <div className="exhblk">
      <div className="exh">Exhibit {exNo("lev")}: Levered ETFs</div>
      <table className="x"><thead><tr><th>Underlying</th><th>Fund</th><th className="c">Leverage</th><th className="c">Gamma X(X−1)</th><th>Note</th></tr></thead><tbody>
        {levRows.map(l => <tr key={l.t.id + l.tk}><td>{l.underlying}</td><td>{l.tk}</td>
          <td className="c">{l.lev > 0 ? "+" : ""}{l.lev}x</td><td className="c">{l.gamma ?? "—"}</td>
          <td>moves at roughly the stated multiple of its underlying each day; daily reset means the realised multiple drifts the longer it is held</td></tr>)}
      </tbody></table>
      <div className="src">Gamma is the rebalance multiplier: mechanical flow per 1% move per $1bn of fund assets.</div>
    </div>
  );

  const Head = (
    <>
      <div className="mast">
        <Wordmark />
        <div className="kind"><div className="k1">{MAST.kind}</div><div className="k2">{MAST.audience}</div><div className="k3">{meta.date}</div></div>
      </div>
      <div className="band">
        <div className="t">{meta.title}</div>
        <div className="row"><b>MARKET STRUCTURE</b><span>{subjLine}</span>
          <span className="sec">{meta.sector}</span></div>
      </div>
      <div className="headline">{meta.subtitle}</div>
    </>
  );
  /* The exhibits in page order, for splitting across pages 1 and 2. */
  const exhibits = [Map, Levels, Derivs, Lev].filter(Boolean).map((el, i) => <Fragment key={i}>{el}</Fragment>);
  const lastPage = mode === "one" ? 2 : 3;

  return (
    <div className="noteprint">
      {!APPROVED && (
        <div className="fitnote screen-only pending">
          Legend and disclosure wording have been changed since Compliance approved them and are
          pending Compliance review (src/note/disclosures.js). This banner does not print.
        </div>
      )}
      {/* Screen only — a note about the page must never be on the page. */}
      {layout === "auto" && mode === "two" && overflow == null && (
        <div className="fitnote screen-only">
          Too much for one page, so {onP1 === 0 ? "every exhibit" : `exhibit${nEx - onP1 === 1 ? "" : "s"} ${Array.from({ length: nEx - onP1 }, (_, i) => onP1 + i + 1).join(", ")}`} and the risks are on page 2.
          Fewer funds, fewer structures or shorter paragraphs bring it back to one.
        </div>
      )}
      {wordHits.length > 0 && (
        <div className="overflowwarn">
          <b>Before printing:</b>{" "}
          {wordHits.map((h, i) => <span key={i}>{i ? "; " : ""}{h}</span>)}.
          Edit the text above — this warning does not print.
        </div>
      )}
      {overflow != null && (
        <div className="overflowwarn">
          <b>Page 1 is over by about {Math.max(1, Math.ceil(overflow / LINE_MM))} line
          {Math.ceil(overflow / LINE_MM) > 1 ? "s" : ""} ({overflow}mm)</b>.
          {mode === "one" ? " One page is forced and the content runs past the legend — switch Layout to Auto or Two pages, or cut the prose."
                          : ` The prose alone runs past the legend. Cut roughly ${Math.max(8, Math.ceil(overflow / LINE_MM) * 18)} words, or drop a theme, before saving the PDF.`}
        </div>
      )}

      {/* ═══ PAGE 1 ═══ */}
      <div data-step={step} className={`page np ${mode === "one" ? "compact" : ""}${step === "tight" ? " tight" : ""}`}>
        <div ref={flowRef}>
          {Head}
          {Prose}
          {mode === "one" ? (
            <>
              <Gap /><div className="split">{Map ? <div className="half">{Map}</div> : null}<div className="half">{Side}</div></div>
              {Levels && <><Gap />{Levels}</>}{Derivs && <><Gap />{Derivs}</>}{Lev && <><Gap />{Lev}</>}
            </>
          ) : (
            /* Two pages: page 1's exhibits sit together at the foot of the
               page, the signature beneath them. */
            <div className="split full p1ex" style={padMm ? { marginTop: `calc(3mm + ${padMm}mm)` } : undefined}>
              <div className="half">{exhibits.slice(0, onP1)}<div className="rail">{Sig}</div></div>
            </div>
          )}
        </div>
        {/* The market-commentary legend: what the communication is and is
            not. Wording lives in disclosures.js. */}
        <div className="legend">{LEGEND.replace("page 3", `page ${lastPage}`)}</div>
        <Foot n={1} />
      </div>

      {/* ═══ PAGE 2 — exhibits, only when they did not fit on page 1 ═══ */}
      {mode === "two" && (
        <div className="page np">
          <div className="rhead">{MAST.kind} — {meta.title}<span>{MAST.audience} · {meta.date}</span></div>
          {exhibits.slice(onP1)}
          {hasRisks && <div className="split risks2"><div className="half rail">{RisksBlock}</div></div>}
          <Foot n={2} />
        </div>
      )}

      {/* ═══ DISCLOSURES ═══ */}
      <div className="page appx">
        <div className="rhead">{MAST.kind} — Important Disclosures<span>{MAST.audience} · {meta.date}</span></div>
        <div className="key"><b className="h">Key — Options Liquidity Grade</b>
          <div><b className="A">A</b>deep chain, tight markets, weekly and monthly listings</div>
          <div><b className="B">B</b>usable chain with wider markets</div>
          <div><b className="C">C</b>thin chain</div>
          <div><b className="X">X</b>no usable chain: contracts listed but unpriced or without open interest</div>
        </div>
        {/* EVERY COLUMN HEADER OF THE ETF TABLE IS DEFINED HERE, in the order
            the columns appear, so nothing on page 1 is left for the reader to
            guess. A column added to the table needs a line here; the render
            test compares the two lists. */}
        <div className="key wide"><b className="h">Key — Market Structure Positioning Table</b>
          <div><b>Last</b>the last traded price when the note was prepared</div>
          <div><b>Put wall</b>the strike below the last price holding the most put open interest, with its distance from the last price</div>
          <div><b>Call wall</b>the strike above the last price holding the most call open interest, with its distance from the last price</div>
          <div><b>One-month range</b>one standard deviation over one month, from option prices where a chain exists, otherwise (†) from realised volatility; not a forecast</div>
          <div><b>3-month closes</b>the lowest and highest daily closing price over the last three months</div>
          <div><b>In range</b>where the last price sits within the 3-month closing range: 0% is the low, 100% the high</div>
          <div><b>vs 50-day</b>the last price relative to its 50-day average closing price</div>
          <div><b>IV30 / RV30</b>30-day implied volatility against the volatility realised over the last 30 sessions, annualised</div>
          <div><b>Avg day</b>the average daily close-to-close move over the last 20 sessions</div>
          <div><b>25Δ Put / Call</b>the implied volatility of the 25-delta put and of the 25-delta call on the first expiry at least 20 days out, interpolated between listed strikes; on a grade C chain the strikes either side can be far apart and the figures rest on few trades</div>
          <div><b>25ΔRR</b>the 25-delta call's implied volatility less the 25-delta put's, in volatility points; positive means calls are bid. Skew in the text is described by the put-to-call ratio of the 25-delta volatilities: flat below 1.10, moderate 1.10 to 1.30, steep above 1.30; below 0.95 calls are priced over puts</div>
          <div><b>Options</b>the options liquidity grade, A to X, defined above; the commentary does not discuss the options market of a fund graded C or X, whose figures appear in this table as data only</div>
        </div>
        <div className="key wide"><b className="h">Key — Options Volume in the Text</b>
          <div><b>Outsized</b>put or call volume at least twice its average over the last 20 full sessions, counting strikes in the chain window and expiries 2 to 100 days out; grades A and B only</div>
        </div>
        <div className="key wide"><b className="h">Key — Walls in the Text</b>
          <div><b>Nearby</b>a wall within {NEAR_WALL_PCT}% of the last price; beyond that the note describes it by its distance</div>
          <div><b>Thin</b>a wall holding fewer than {MIN_WALL_OI.toLocaleString("en-US")} contracts is treated as no wall</div>
        </div>
        <h1>IMPORTANT DISCLOSURES APPENDIX</h1>
        <div className="redist">{REDISTRIBUTION}</div>
        {APPENDIX({ author: meta.analyst?.name, title: meta.analyst?.title }).map(x => (
          <div key={x.h}><h2>{x.h}</h2><p>{x.p}</p></div>
        ))}
        <div className="signoff"><Wordmark /></div>
        <div className="copy">Copyright 2026 JonesTrading Institutional Services LLC. All rights reserved.</div>
        <Foot n={lastPage} />
      </div>
    </div>
  );
}
