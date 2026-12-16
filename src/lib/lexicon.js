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

/* Every form of the four words, and "sell-off", which carries one of them.
   "Sold" and "bought" are past facts about the market ("foreign holders
   sold Treasuries"), not a view or an instruction, and are let through. */
export const BANNED = /\b(?:bear(?:ish(?:ly|ness)?)|bull(?:ish(?:ly|ness)?)|buy(?:s|ing|ers?)?|sell(?:s|ing|ers?)?|sell-?offs?)\b/gi;

export function bannedIn(text) {
  return [...new Set((String(text || "").match(BANNED) || []).map(w => w.toLowerCase()))];
}

/* What can be translated safely is translated; buy and sell cannot be —
   "buy" has no neutral synonym that keeps the sentence true — so they are
   left for the analyst, who is shown them before printing. */
export function sanitize(text) {
  if (!text) return text;
  return String(text)
    .replace(/\bWe are bearish on\b/g, "We are cautious on")
    .replace(/\bWe are bullish on\b/g, "We are constructive on")
    .replace(/\bbearish\b/g, "cautious").replace(/\bBearish\b/g, "Cautious")
    .replace(/\bbullish\b/g, "constructive").replace(/\bBullish\b/g, "Constructive")
    .replace(/\bsell-?offs\b/g, "declines").replace(/\bSell-?offs\b/g, "Declines")
    .replace(/\bsell-?off\b/g, "decline").replace(/\bSell-?off\b/g, "Decline")
    .replace(/\ba maximum gain of uncapped/gi, "an uncapped maximum gain");
}
