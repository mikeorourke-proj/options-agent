/* ═══════════════════════════════════════════════════════════════════
   lexicon.js — words the printed note never carries (0.43.0).

   "Bearish, Bullish, Buy, Sell should never appear" (author, 16 Dec). They
   read as a rating or an instruction, and a note that is market commentary
   carries neither. The view is stated as CONSTRUCTIVE or CAUTIOUS instead:
   the usual sell-side commentary register, a lean rather than a call.

   Inside the tool nothing changes — themes, scoring and the run log still
   say bullish and bearish, and the ranking explainer (internal) keeps them.
   This file is the boundary: what crosses onto the page is translated, and
   anything that slips through is caught by BANNED before it prints.

   Not covered, deliberately: the approved disclosures ("an offer to sell
   or a solicitation of an offer to buy", "Prior to buying or selling an
   option"). That is regulatory wording Compliance approved word for word;
   changing it is Compliance's decision, not the tool's.
   ═══════════════════════════════════════════════════════════════════ */

export const STANCE = { bullish: "constructive", bearish: "cautious", neutral: "neutral", mixed: "mixed" };
export const stanceOf = d => STANCE[String(d || "").toLowerCase()] || String(d || "");

/* BEARISH AND BULLISH ONLY (0.46.14). Buy, sell, buyers, sellers and
   sell-off were banned from 0.43.0; the author unbanned them on 18 Dec —
   the note makes no recommendation, so the words describe the market, not
   an instruction. Bearish and bullish still read as a rating and stay out.
   Instructions ("look to buy") are still caught by the separate
   instruction and action checks. */
export const BANNED = /\b(?:bear(?:ish(?:ly|ness)?)|bull(?:ish(?:ly|ness)?))\b/gi;

export function bannedIn(text) {
  return [...new Set((String(text || "").match(BANNED) || []).map(w => w.toLowerCase()))];
}

/* Bearish and bullish are translated to cautious and constructive. */
export function sanitize(text) {
  if (!text) return text;
  return String(text)
    .replace(/\bWe are bearish on\b/g, "We are cautious on")
    .replace(/\bWe are bullish on\b/g, "We are constructive on")
    .replace(/\bbearish\b/g, "cautious").replace(/\bBearish\b/g, "Cautious")
    .replace(/\bbullish\b/g, "constructive").replace(/\bBullish\b/g, "Constructive")
    .replace(/\ba maximum gain of uncapped/gi, "an uncapped maximum gain");
}


/* MARKET STRUCTURE FLAGS (0.46.0) — the screen-side copy of the server's
   "view", "action" and "fundamentals" voice checks (_prompts.mjs). Keep the
   two in step. Screen only: they warn before printing, they change nothing. */
export const STRUCTURE_FLAGS = [
  { id: "a view on direction", re: /\b(?:we are (?:cautious|constructive|positive|negative|optimistic|pessimistic) on|we (?:expect|anticipate|see (?:downside|upside))|poised to|likely to (?:fall|rise|decline|rally|weaken|strengthen))\b/i },
  { id: "a way to act", re: /\b(?:(?:one way|ways) to express|express(?:es|ing)? the view|trade the idea|could consider|may prefer|positioned for|opportunit(?:y|ies)|scale in)\b/i },
  { id: "fundamentals", re: /\b(?:earnings|revenues?|sales|margins?|(?<!forward )guidance|customers?|market share|pricing power|capex|capital (?:spending|expenditures?)|valuations?|multiples?|EPS|profit(?:s|ability)?|competit(?:ion|ors?|ive))\b/i },
];
export function structureFlags(text) {
  return STRUCTURE_FLAGS.map(f => { const m = String(text || "").match(f.re); return m ? { id: f.id, phrase: m[0] } : null; }).filter(Boolean);
}
