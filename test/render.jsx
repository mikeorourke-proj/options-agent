import { renderToStaticMarkup } from "react-dom/server";
import NoteView from "../src/note/NoteView.jsx";
import { buildExplainer } from "../src/lib/explain.js";

/* ═══════════════════════════════════════════════════════════════════
   render.jsx — renders the NOTE and checks what a client actually sees.

   Nothing else in the suite renders JSX, so nothing else can catch a
   mis-numbered exhibit, a fund that was selected and not printed, or a
   word that should never reach the page.

   0.39.0: the note is one flow — prose in two columns, exhibits beneath —
   on ONE page when it fits and TWO when it does not. Both layouts are
   rendered here. A theme may carry several funds, each printed on its own
   row. Vehicle Screening, Structure Notes and Option Leg Detail are gone.
   ═══════════════════════════════════════════════════════════════════ */
const env = (o = {}) => ({ rangeBasis: "implied", rangeLo: 92, rangeHi: 108, rangePct: 8.1, putWallDistPct: -10, callWallDistPct: 4,
  iv30: 30, rv30: 25, ivOverRv: 1.2, avgDailyMovePct: 1.4, closeLo: 88, closeHi: 112, rangePosition: 50, ma50: 99, vsMa50Pct: 1,
  ma200: 96.5, vsMa200Pct: 3.6, ...o });
const wall = { side: "call", role: "resistance", rel: "higher", level: 104, distancePct: 4, proximity: "nearby" };
const leg = (tk, chain = true) => chain
  ? { tk, price: 100, liq: "A", vol: { iv30: 30, rv30: 25, rr25: -2, putWall: 90, callWall: 104 }, wall, env: env() }
  : { tk, price: 50, liq: "X", vol: { iv30: null, rv30: 12, putWall: null, callWall: null }, wall: { none: true },
      env: env({ rangeBasis: "realised", iv30: null, putWallDistPct: null, callWallDistPct: null }) };
const theme = (id, tks, withOpt, lev) => {
  const legs = tks.map(([tk, chain]) => leg(tk, chain));
  return { id, subject: `Subject ${id.toUpperCase()}`, direction: "bearish", basis: "stated", legs,
    wall: legs[0].wall, env: legs[0].env, vol: legs[0].vol,
    etf: { tk: legs[0].tk, price: 100, plan: {}, tgt: {}, share: {} },
    /* SOXS is FOUND but not selected and must never print; GLL is selected
       (when `lev`) and must. Until 0.40.2 the unselected fund printed too. */
    levered: [{ tk: "SOXS", lev: -3, gamma: 12 }],
    leveredCarried: lev ? [{ tk: "GLL", lev: -2, gamma: 6, underlying: legs[0].tk }] : [], alternatives: [],
    options: withOpt ? [{ id: "put_spread", name: "Put spread", expiry: "2026-10-30", legText: "+1 95P / -1 90P",
      why: "Baseline.", pricing: { net: 625, maxGain: 875, maxLoss: -625, maxLossFull: -625, lossUnbounded: false, gainUnbounded: false,
        uncapped: false, breakevens: [93.75], priceSource: "last trade", legDetail: [] }, econ: { pop: 65 } }] : [] };
};
const note = (withOpt, lev) => {
  /* Theme A carries TWO funds, one with a chain and one without — the HYG
     and JNK case from 5 Oct, where the second tick was silently dropped. */
  const themes = [theme("a", [["HYG", true], ["JNK", false]], withOpt, lev), theme("b", [["SLV", true]], withOpt, lev)];
  return { meta: { title: "T", subtitle: "", date: "d", sector: "", subjects: ["A", "B"], direction: "BEARISH",
      analyst: { name: "A", title: "B", email: "c", phone: "d" } }, themes, correlation: null, weakLegs: [],
    etfOrder: themes.map(t => ({ themeId: t.id, label: t.etf.tk })),
    optOrder: withOpt ? themes.map(t => ({ themeId: t.id, structId: "put_spread" })) : [],
    risks: ["A risk."], prose: { summary: "s", themes: {}, execution: "" } };
};

const EXPECT = {
  /* 0.45.0: option structures are not published — no Exhibit 3 even when
     structures are selected; they live in the ranking explainer. */
  "options + levered":       ["Positioning Map", "Market Structure Positioning", "Levered ETFs"],
  "shares only, levered":    ["Positioning Map", "Market Structure Positioning", "Levered ETFs"],
  "shares only, no levered": ["Positioning Map", "Market Structure Positioning"],
};
let bad = 0;
for (const layout of ["one", "two"])
for (const [label, o, l] of [["options + levered", true, true], ["shares only, levered", false, true], ["shares only, no levered", false, false]]) {
  const html = renderToStaticMarkup(<NoteView note={note(o, l)} layout={layout} />);
  const text = html.replace(/<[^>]+>/g, " ");
  const got = [...html.matchAll(/Exhibit (\d+): ([^<]+)/g)].map(m => [Number(m[1]), m[2].split(" — ")[0]]);
  const want = EXPECT[label];
  const pages = (html.match(/class="page[ "]/g) || []).length;
  const fails = [];
  const need = (name, okv) => { if (!okv) fails.push(name); };

  need("exhibit numbers", got.every(([n], i) => n === i + 1));
  need("exhibit names", got.length === want.length && got.every(([, name], i) => name === want[i]));
  /* The layout is the point of 0.39.0: one content page plus disclosures,
     or two plus disclosures — and the exhibits on the right one. */
  need(`page count ${pages}`, pages === (layout === "one" ? 2 : 3));
  need("footer on every page", (html.match(/not a research report<\/i>/g) || []).length === pages);
  need("legend points at the disclosures page", text.includes(`Important Disclosures on page ${pages}`));
  need("two-column prose", /class="prose2"/.test(html));
  /* Every fund the analyst ticked is printed, each on its own row. */
  for (const tk of ["HYG", "JNK", "SLV"]) need(`${tk} row`, html.includes(`<b>${tk}</b>`));
  need("no-chain fund marked", text.includes("†"));
  /* One spot marker per fund that has two-sided walls: HYG and SLV, not JNK. */
  need("map rows", (html.match(/class="spot"/g) || []).length === 2);
  /* 0.42.0: the 200-day average on the map, one per plotted fund. */
  need("200-day average on the map", (html.match(/class="ma"/g) || []).length === 2 && text.includes("200d 96.50"));
  /* 0.42.0: on two pages the map is on page 1 beside the prose and the
     risks are on page 2; on one page both are on page 1. */
  const pageHtml = html.split(/class="page[ "]/).slice(1);
  const onPage = (re, n) => re.test(pageHtml[n - 1] || "");
  /* 0.43.0: the four words never print outside the approved disclosures. */
  const body = text.split("IMPORTANT DISCLOSURES APPENDIX")[0];
  need("no bearish/bullish/buy/sell before the disclosures",
       !/\b(?:bear(?:ish)?|bull(?:ish)?|buy(?:s|ing|ers?)?|sell(?:s|ing|ers?)?|sell-?offs?)\b/i.test(body));
  /* 0.46.0: market structure — the header carries no stance at all. */
  need("market-structure label in the header", /MARKET STRUCTURE/.test(text) && !/CAUTIOUS|CONSTRUCTIVE|BEARISH|BULLISH/.test(text));
  need("disclosure describes market-structure commentary", text.includes("does not analyse the business or prospects of any company or industry"));
  need("25-delta put and call column", />25Δ Put \/ Call</.test(html) && />25ΔRR</.test(html));
  need("general options risk line kept", text.includes("Characteristics and Risks of Standardized Options"));
  need("no structure-specific disclosure", !text.includes("provided only to recipients who have received that document")
       && !text.includes("Multi-leg strategies") && !text.includes("expression of them"));
  need("no option structure printed", !/Put spread|95P|Derivatives Expression|defined-risk/.test(text));
  need("map on page 1", onPage(/Positioning Map/, 1));
  need(layout === "two" ? "risks on page 2" : "risks on page 1",
       layout === "two" ? onPage(/What Could Shift Positioning/, 2) && !onPage(/What Could Shift Positioning/, 1) : onPage(/What Could Shift Positioning/, 1));
  need("signature on page 1", onPage(/class="sig"/, 1));
  /* 0.44.3: on two pages, page 1 takes the exhibits that fit, in order,
     and page 2 always keeps at least the last one — never risks alone. */
  if (layout === "two") {
    if (o || l) need("Exhibit 2 tried on page 1", onPage(/Market Structure Positioning/, 1));
    need("page 2 keeps an exhibit", /class="exh"/.test(pageHtml[1] || ""));
  }
  need("unselected levered fund not printed", !text.includes("SOXS") && !/for reference/i.test(text));
  need("selected levered fund printed", !l || text.includes("GLL"));
  /* The structures moved to the explainer, with the note's Exhibit 3 table. */
  if (o) {
    const ex = buildExplainer({ note: note(o, l), menus: [] });
    need("explainer carries the derivatives table", ex.includes("Derivatives Expression — Illustrative Structures")
         && ex.includes("Put spread") && ex.indexOf("Illustrative Structures") < ex.indexOf("Order — Derivatives Expression"));
  }
  need("long-form expiry in the explainer", !o || buildExplainer({ note: note(o, l), menus: [] }).includes("October 30th"));
  need("masthead", /Market Commentary/.test(text) && /For Institutional Investors Only/.test(text));
  /* Every column header of the ETF table has a line in the key, and the
     key defines nothing the table does not have (5 Oct: the headers were on
     page 1 with only three of them explained). */
  const tbl = html.match(/<table class="x lv">[\s\S]*?<\/thead>/)?.[0] || "";
  const heads = [...tbl.matchAll(/<th[^>]*>([^<]+)<\/th>/g)].map(m => m[1]).filter(h => h !== "Theme" && h !== "ETF");
  const keyBlock = html.match(/Key — Market Structure Positioning Table[\s\S]*?<\/div><\/div>/)?.[0] || "";
  const keyed = [...keyBlock.matchAll(/<div><b>([^<]+)<\/b>/g)].map(m => m[1]);
  need(`key covers every column (table: ${heads.join(", ")} | key: ${keyed.join(", ")})`,
       heads.length === 12 && heads.join("|") === keyed.join("|"));
  /* Compliance wording (0.41.0): B. Cook's two edits, the 2210(a)(4)
     citation and the redistribution line — and the old phrases gone. */
  need("compliance wording", text.includes("should not be relied upon for accuracy") && text.includes("FINRA Rule 2210(a)(4)")
       && text.includes("Not for redistribution to retail investors") && !text.includes("guarantee of execution") && !text.includes("4512(c)"));
  need("appendix", /Market Commentary:/.test(text) && /Conflicts:/.test(text) && /theocc\.com/.test(text));

  /* THE ABSENCES. What keeps the note commentary is as much what it leaves
     off the page as what it says. */
  const banned = [/\bPOP\b/, /[Pp]robability of profit/, /\b[Tt]arget/, /[Rr]ecommended/, /Desk Commentary/,
    /Institutional Tactical Note/, /Stop[- ]loss/i, /Stop out/i, /Scale[- ]in/i, /Scale band/i, /Execute /, /\bHold /,
    /Execution strategy/i, /Execution Mode/i, /Option Leg Detail/, /Vehicle Screening/, /Structure Notes/,
    /Alternatives considered/, /weighted average/i, /class="rung"/, /class="avg"/].filter(re => re.test(html)).map(String);
  if (banned.length) fails.push(`printed ${banned.join(", ")}`);

  if (fails.length) bad++;
  console.log(`${fails.length ? "FAIL" : "ok  "} ${layout}-page · ${label}: ${got.map(([n, x]) => `${n}.${x}`).join(" | ")}${fails.length ? "\n       " + fails.join("; ") : ""}`);
}
if (bad) { console.log(`\n${bad} render check(s) failed`); process.exit(1); }
console.log("render checks passed");
