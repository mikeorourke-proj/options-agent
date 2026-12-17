/* ═══════════════════════════════════════════════════════════════════
   disclosures.js — EVERY piece of regulatory wording the note prints.

   The note is MARKET COMMENTARY for institutional investors, not a research
   report. What keeps it on that side of the line is partly the wording below
   and partly what the note leaves out (no POP, no price objective, no
   "target", no ranking, no rating). The wording lives in one file so that
   Compliance edits one place and the rest of the tool never has to change.

   STATUS: APPROVED. Written against FINRA Rule 2241(a)(11) (the research-
   report definition and its commentary exclusions), Rule 2210 and Rule
   2220. Compliance (B. Cook) marked up the 5 Oct 2026 note: two edits to
   Figures and Levels, applied here word for word. The note is an
   INSTITUTIONAL COMMUNICATION under Rules 2210(b)(3) and 2220(b)(3): no
   principal pre-approval before use — equity or options — and review under
   the firm's written procedures. On 1 Dec 2026, at the author's
   instruction, two additions: the institutional-investor citation moved
   from Rule 4512(c) to Rule 2210(a)(4), the definition that governs
   institutional communications, and the redistribution line at the head
   of the appendix. Any further change to this file is a wording change
   and goes back to Compliance.

   0.46.0 MARKET STRUCTURE: the Market Commentary paragraph now says what the
   note is — commentary on market conditions and on sector supply and demand
   shown by trading volume, price and listed-options positioning, analysing
   no company or industry, funds named for exposure and not as
   recommendations — the language of the research-definition exclusions
   (ii) and (iii). New wording: needs Compliance.

   0.45.0: with PUBLISH_OPTIONS false neither pending sentence prints — the
   Options Risk Disclosure is cut to its approved first two sentences and
   "ETF or option expression" reads "ETF expression". Those deletions are
   the only change Compliance now needs to see.

   PENDING (16 Dec 2026, at the author's instruction) — two sentences added
   to the Options Risk Disclosure, so APPROVED is false until Compliance
   signs off (the on-screen banner says so; it does not print):
     1. ODD delivery. Rule 2220(d)(1) limits any options communication used
        before the Options Disclosure Document is delivered — institutional
        included — to general descriptions, with no specific options named.
        The distribution list is options-approved institutions, who have the
        ODD; the sentence says so on the page.
     2. Structure figures. Net debit, maximum loss, maximum gain and
        breakeven are arithmetic from the strikes and the indicative premium,
        not projected performance under Rule 2220(d)(3). The author's
        position; the sentence states it.
   If Compliance reads the payoff figures as projections, set
   SHOW_PAYOFF_FIGURES to false: maximum gain and breakeven leave the
   exhibit and the text, and debit and maximum loss remain.
   ═══════════════════════════════════════════════════════════════════ */

/* OPTIONS OUT OF THE PUBLISHED NOTE (0.45.0, author's instruction, 16 Dec).
   Structures are still priced, ranked and shown on screen and in the
   ranking explainer (with the Exhibit 3 table), but nothing about a
   specific option prints: no Exhibit 3, no option sentence in the text, and
   the Options Risk Disclosure falls back to its general first two sentences.
   Exhibit 2 keeps the options-market DATA (walls, IV, 25ΔRR, grade), which
   describes the fund's options market rather than proposing a trade in it.
   Setting this true restores everything, pending items included. */
export const PUBLISH_OPTIONS = false;

export const APPROVED = false;   // 16 Dec additions pending Compliance (B. Cook)
/* Maximum gain and breakeven on the page and in the text (see PENDING). */
export const SHOW_PAYOFF_FIGURES = true;

export const APPROVED_BY = "Compliance (B. Cook) markup, Nov 2026; 2210(a)(4) citation and redistribution line added 1 Dec 2026";

/* Head of the disclosures appendix. A communication is institutional only
   if the firm has no reason to believe it will reach a retail investor
   (Rule 2210(a)(4)); this says so to anyone it is forwarded to. */
export const REDISTRIBUTION = "For institutional investors only. Not for redistribution to retail investors.";

/* Masthead, top right of page 1, and the running head on pages 2–3. */
export const MAST = {
  kind: "Market Commentary",
  audience: "For Institutional Investors Only",
};

/* Centre of every page footer — the one line that travels with any page
   that gets separated from the others. */
export const FOOTER = "Market commentary · not a research report";

/* Page-1 legend. Modelled on the RN 17-16 "health warning": it says what the
   communication is, that it is not research and does not carry research's
   protections, that the author's views can differ from the firm's and that
   the firm may trade against them. Kept to three lines so it fits beneath
   the analyst block. */
export const LEGEND =
  "Market commentary for institutional investors only. This is not a research report and was not " +
  "prepared by a research department; it is not subject to the rules and policies that govern research, " +
  "including those on analyst independence and research disclosures. Views are the author’s as of " +
  "the date shown, may differ from those of other JonesTrading personnel and may change without notice. " +
  "JonesTrading and its personnel may hold or trade positions contrary to these views. Not tailored to " +
  "any investor. See Important Disclosures on page 3.";

/* Page 3. `author` and `title` are filled from the analyst block so the
   commentary is attributed to a person and a role, not to the firm. */
export const APPENDIX = ({ author, title, options = PUBLISH_OPTIONS }) => [
  { h: "Market Commentary:",
    p: `This material is market commentary prepared by ${author || "the author"}${title ? `, ${title},` : ""} of ` +
       "JonesTrading Institutional Services LLC (JTIS) for institutional investors as defined in FINRA Rule 2210(a)(4). " +
       "It is not a research report, was not prepared by a research department and has not been prepared in " +
       "accordance with the requirements designed to promote the independence of investment research. It comments on " +
       "market conditions and on supply and demand for sectors and indices as shown by trading volume, price and " +
       "listed-options positioning; it does not analyse the business or prospects of any company or industry. " +
       "Funds are named as those whose prices are most directly exposed to the conditions described, not as " +
       "recommendations. The views " +
       `expressed${options ? ", including any illustrative option expression of them," : ""} are the author’s own as of the ` +
       "date shown, may differ from the views of other JTIS personnel and may change without notice; JTIS has no " +
       "obligation to update them. The material is general in nature and does not take into account the investment " +
       "objectives, financial situation or needs of any particular investor, who should exercise independent " +
       "judgment. It is provided for informational purposes and is not an offer to sell or a solicitation of an " +
       "offer to buy any security." },
  { h: "Conflicts:",
    p: "JTIS, its affiliates and their personnel may have positions in, and may trade as principal or agent in, the " +
       "securities and derivatives mentioned, including in a manner that is contrary to the views expressed here and " +
       "before or after this material is distributed." },
  { h: "Figures and Levels:",
    p: "Prices are indicative as of the date shown and should not be relied upon. Open-interest walls, " +
       "distances to them, trading ranges, moving averages and volatility measures describe the market as it " +
       "stood; they are not price objectives and are not statements of where a security will trade and should not be relied upon for accuracy. The " +
       "one-month range is one standard deviation derived from current option prices, or from realised " +
       "volatility where no option chain exists; it is not a forecast. This material does not provide entry or " +
       "exit levels, position sizes, stop levels or holding periods: whether and how to act on any idea, " +
       "including execution and risk management, is solely the decision of the recipient. Information is from " +
       "sources believed to be reliable but JTIS does not guarantee that it is accurate, complete or timely. " +
       "Past performance is not indicative of future results." },
  { h: "Options Risk Disclosure:",
    p: "Options involve risk and are not suitable for all investors. Prior to buying or selling an option, a person " +
       "must receive a copy of Characteristics and Risks of Standardized Options, available from your JTIS " +
       "representative or at www.theocc.com." + (!options ? "" : " The options content in this material is provided only to recipients " +
       "who have received that document. Structures are shown at indicative marks and do not reflect " +
       "commissions, financing, margin, assignment risk or the bid-offer spread incurred in execution. " +
       (SHOW_PAYOFF_FIGURES ? "Maximum gain and maximum loss are" : "Maximum loss is") +
       " shown per share at expiration; one contract represents 100 shares. " +
       (SHOW_PAYOFF_FIGURES ? "Net debit, maximum loss, maximum gain and breakeven describe" : "Net debit and maximum loss describe") +
       " the terms of each structure at expiration and are arithmetic from its strike prices and indicative " +
       "premium; they are not projections, price objectives or measures of expected performance. Multi-leg " +
       "strategies entail multiple commissions, and positions may be closed at a loss before expiration.") },
];
