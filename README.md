# JonesTrading — Tactical Note builder

Vite + React SPA that turns a written trade idea into a publishable
Tactical Note. Replaces the root `index.html` as the deployed site; the
v4 options dashboard is preserved verbatim at **/legacy.html**.

## Structure

    index.html                    Vite entry (the builder)
    netlify.toml                  build = vite, publish = dist
    package.json                  react + vite, @netlify/blobs retained
    public/legacy.html            v4 options dashboard, untouched
    public/handbook-v4.pdf        feature handbook
    src/
      main.jsx  App.jsx           shell + step navigation
      lib/runlog.js               run log (client half)
      lib/api.js                  typed client over the functions
      data/etf-universe.js        curated vehicle table (97 funds)
      steps/StepSource.jsx        1. document + your read -> themes
      steps/StepIdeas.jsx         2. theme cards -> expression menus
      steps/StepNote.jsx          5. settings, Opus draft, editable note, print
      note/NoteView.jsx           the three-page note, print-CSS
      lib/compose.js              note model from state; draft context
      lib/shares.js               ETF leg: scale plan, targets, expectancy
      lib/ordering.js             expectancy order with tie band
      lib/pricing.js              option pricing + view-conditional economics
      styles/note.css             A4, mm/pt only, no flex gap
      lib/vol.js                  chain analytics (IV, 25d RR, walls, max pain)
      lib/strategy.js             structure matrix (deterministic)
      components/SourceBar.jsx    persistent header
      styles/app.css              house palette
    netlify/functions/
      _runlog.mjs                 run log (server half)
      mkt.mjs                     Massive proxy, named routes only
      think.mjs                   Claude proxy, server-defined tasks
      capture*.mjs snapshot.mjs   EXISTING - untouched
      polygon.mjs ocr.mjs         EXISTING - untouched
      flashalpha.mjs              EXISTING - untouched

## Environment variables

Both already exist on the site:

    POLYGON_API_KEY      Massive (formerly Polygon.io)
    ANTHROPIC_API_KEY    used by ocr.mjs and now think.mjs

## Design rules

**Direction is the author's conclusion.** Commentary often sets out a
popular view at length in order to reject it. Two defences: the prompt
is explicit that the conclusion may arrive late and the title may carry
it, and evidence overlapping any quoted span is rejected server-side.
In this author's notes, quoted views are usually the ones being rebutted
-- so excluding quotes removes most of the inversion risk mechanically.

**Every theme carries its evidence.** A verbatim sentence from the
author's own prose, or basis "extended" and no sentence at all. The
parser cannot silently invert a view when it has to show its source.

**No attribution.** Three layers: prompt instruction, quoted-span
rejection, and a regex scan for attribution verbs that warns in the log.

**Dense chains get a tighter strike window.** SPY/QQQ/IWM carry ~256
contracts per expiry at +/-9%, enough to exhaust nine pages on the near
slice alone -- which means walls and GEX computed from partial open
interest, silently. Those names use +/-6.5%; both walls sit inside +/-4% in
practice, so nothing is lost.

**The chain is fetched as two disjoint expiry slices.** A single ascending
fetch spends its page budget on near-dated contracts. QQQ at a +/-9% strike
window carries ~200 strikes per expiry, so eight pages reached only 12
expiries, two of them beyond 20 days -- the expiry the structure needed was
never fetched, and every candidate failed on "strikes unavailable". Slice
NEAR (0-48d) supplies walls, GEX and 30-day vol; slice FAR (30-100d)
guarantees the expiry the structure will actually use. Contracts are
deduped by contract ticker across the overlap.

**Expiry is chosen by liquidity, not by date alone.** Weeklies and
monthlies sit side by side in the chain and look identical by date, but a
weekly strike can carry open interest of 4 where the monthly carries
thousands. Taking the first expiry past the catalyst therefore priced the
untradeable listing, every structure failed the OI gate, and whole themes
returned no options at all. rankExpiries() returns a ladder -- nearest
first, skipping expiries too thin to price -- and evaluate() walks it until
one clears the gate, so the gate selects the expiry instead of killing the
idea. Skipped expiries are logged on the passing gate entry.

**The note orders expressions without stating why.** Two sections, ETF
Expression and Derivatives Expression, each in sequence, no scores. An
implicit order carries more weight than an explicit one, so the tool must
be confident before it orders: ordering.js sorts on expectancy (the least
opinionated criterion -- it imposes no hit-rate-vs-magnitude preference)
and any expressions inside the tie band (0.5% of notional for ETFs, 0.10
EV per $ of premium for options) keep the order the analyst raised them
in. The action bar shows the resulting sequence; the log records whether
it was decisive or fell through to source order.

**Loss definition is a scored component.** Before v0.11 shares took 0.30
of the composite on convexity and carry before any economics ran, so an
option could almost never rank above the underlying and the order was a
foregone conclusion. riskDef (0.10) credits a debit structure fully, a
credit spread at 0.8, a naked short leg at zero, and shares by liquidity
grade (A 0.40 .. X 0.10) -- a stop is an intention, not a contract.

**Carry is charged to a date when there is one.** Without a catalyst
date there is no "before", so theta is charged across the whole holding
window. That is harsher on options than the old half-expiry default, and
it is why an undated thesis favours the underlying.

**Shares and options are scored on one scale.** Reward-to-risk is
scale-invariant, so it cannot tell a target one standard deviation away
from one a third of a deviation away -- IBIT looks better than GLD at
3.3:1 against 2.1:1 until you see the targets are 1.10 and 0.67 sigma
out. The ETF leg is therefore scored the way the options are: expectancy
under a distribution shifted by the stated conviction, with the same five
components and the same normalisation bands (exported from pricing.js so
the two cannot drift). Shares score 1.0 on convexity and near-zero carry,
which are genuine structural advantages and exactly why an undated thesis
favours the underlying. R:R is still displayed, but no longer ranks.

**Two rankings, two questions.** ETFs are ordered by APPROPRIATENESS --
how well the fund expresses the theme -- from purity of exposure (GLD is
bullion, GDX is miner equity carrying its own beta), options grade,
log-scaled dollar volume, and structural drag charged against the horizon
so levered and roll-decay products fall away as the holding period grows.
The options underlying is the top-ranked fund, so both orderings follow
from one score.

**Options are ranked on view-conditional economics.** Priced off implied
vol, every structure has a risk-neutral expected value of zero, so ranking
on EV ties everything -- the edge is in the analyst's view, not the
market's. The distribution is therefore shifted by the move the stated
conviction implies (high 1.0sd, medium 0.6sd, low 0.3sd over the horizon)
and structures compete on how well they monetise THAT move:

    EV on risk        0.35   expected P&L / max loss
    Probability       0.25   P(beyond breakeven)
    Convexity kept    0.15   share of the modelled move monetised
    Carry to catalyst 0.15   theta burned before the event
    Execution         0.10   bid-ask as % of outlay

Nothing is hard-coded about which structure is better: at high conviction
the outright wins on convexity, at low conviction the credit backspread
wins on carry. Cost efficiency is deliberately NOT a separate term -- it
already sits inside EV-on-risk, and weighting it twice would bias toward
selling convexity, which is exactly what a dated catalyst argues against.

**Asset identity vs sensitivity.** Each fund carries `a` (what it IS) and
`tags` (what it RESPONDS TO). GLD's tags include "dollar" because gold
moves on the dollar, but its asset is gold -- anchoring on tags put GLD at
the top of a US Dollar theme, and left IBIT out of a crypto theme because
only ETHA happened to carry a "crypto" tag. ANCHOR_VOCAB is built from `a`
and passed to the model separately from TAG_VOCAB; an anchor outside it is
rejected server-side and logged.

**Anchor-first retrieval.** Each theme names one anchorTag identifying the
asset it trades. Only funds carrying that tag are eligible. Without it a
silver theme pulls gold funds through a shared driver tag like
"debasement" and, gold being more liquid, gold takes the primary slot --
relevance losing to size. Ranking is relevance first, dollar ADV second.

**Tradeable subjects only.** Themes are directional views on assets, never
on abstractions. "Bearish inflation expectations" becomes "bullish US
Treasuries", so the direction applied to the vehicle is the direction
actually intended -- otherwise a bearish-inflation theme selects TMV, the
inverse Treasury fund, and states the opposite trade.

**Clusters are grouped by driver AND direction.** Themes sharing one driver
carry the same cluster id and can be combined into a single theme whose
anchors union, so the debasement complex ranks GLD, SLV and IBIT side by
side in one menu. Direction is part of the grouping key: one argument can
drive views both ways -- "the debasement trade is exhausted" implies
bearish gold AND bullish dollar -- and merging those into one card would
apply a single direction to both legs, screening the dollar with bearish
logic.

**Retrieval, not recall.** Claude returns tags from a fixed vocabulary;
`searchUniverse()` resolves those against `etf-universe.js`. The model
never emits a ticker, so it cannot invent one. Tags outside the
vocabulary are dropped server-side and logged as a violation.

**Liquidity gates before structures.** `gradeChain()` reads the count of
contracts carrying greeks and open interest. RSP returns empty greeks
and zero OI, so it grades `X` and the note falls back to a shares
expression. Never offer an option on a chain that does not price.

**Everything is logged.** `RunLog.fact()` records provenance for any
value bound for the PDF. `RunLog.gate()` records guardrail decisions
including the blocks. Server functions return `_log` in the envelope and
the client merges it, so one download covers the whole run. API keys are
scrubbed from URLs, payloads, messages and upstream error text.

## Known state

- ONLY BEARISH AND BULLISH BANNED (0.46.14). Author, 18 Dec: keep bearish and bullish banned, unban the others. Buy, sell, buying, selling, buyers, sellers and sell-off now pass the drafter's lexicon check, the page check (BANNED in src/lib/lexicon.js) and the render test; sanitize() no longer rewrites sell-off as decline. Instructions are still caught by the instruction/action checks ("look to sell", "investors should"), so a recommendation in those words still flags. Bearish/bullish are still translated to cautious/constructive and flagged if they slip through.
- BUYERS AND SELLERS ALLOWED (0.46.13). The note makes no recommendation, so "buyers" and "sellers" as nouns ("the largest buyers of AI chips") no longer trip the lexicon check, here or in the page's own check (src/lib/lexicon.js). Bearish, bullish, buy, buys, buying, sell, sells, selling and sell-off stay banned. Prompt rule 3 and the risks spec updated; fixture lexicon.buyers now expects clean.
- CITED SENTENCE STILL CHECKED; ONE COMPANY DESCRIBED IS STILL ONE COMPANY (0.46.12). The sentence naming a news story's publication was exempt from every voice check, not just attribution — 18 Dec's FT summary opened "…the largest buyers of AI chips…" and the lexicon check never saw it, while the same word flagged in a later paragraph. Now only the attribution hit is waived for that sentence. The oblique check also catches a single company described in place of its name ("the dominant chip supplier", "the leading GPU maker", "its largest customer"); plurals ("the largest buyers") pass. Prompt rule updated to match.
- NOTHING TO SAY, NOT SAID (0.46.11). A fund stays in the text only if it has a positioning sentence (grade A/B walls), outsized options volume, or at least one fact that clears the standout floor (IV/RV gap, range extreme, ≥5% from the 200-day, ≥4% from the 50-day, notable skew). Otherwise it appears in the table and map only (L.inText = false), is listed to the drafter as fundsInTableOnly and never named, and a theme whose funds all drop gets no paragraph and no accept button. The lead theme is always written. Logged as note.text.omitted. 18 Dec: AIQ (grade C, 50% of range, within ~1% of both averages) would have dropped.
- THE PUBLICATION OPENS THE NOTE, LINKED (0.46.10). With a news story as the source the summary's first words are "<publication> reported that …", and the publication's name in the text carries the story's link (italic, underlined, clickable in the PDF). The separate citation line under the summary is gone. A blank Publication field is filled from the link's domain (ft.com → Financial Times, wsj.com, bloomberg.com, reuters.com and others in src/lib/news.js) — 18 Dec ran with the field blank and printed "Source: , “…”". The headline is no longer passed to the drafter (headlines name companies) and "published a story headlined …" is flagged; the check also flags the publication missing from the summary's first sentence, named twice, or named outside the summary. The explainer's source line links the publication name instead of printing the raw URL.
- NEWS STORIES AS THE SOURCE; NO "CLOSED" INTRADAY (0.46.9). The source step has a "my commentary / news story" switch; for a news story it takes publication, headline, date and link (all optional). The note prints a citation line under the summary — publication in italics, headline, date, and the link (clickable in the PDF) — and the explainer repeats it. The drafter is told to cite the publication once in the summary ("as reported by …"); that sentence is exempt from the attribution check, a missing citation is flagged, and every other rule stands (no company names, no sector view). The draft context carries preparedDuringSession; during the session "closed the week", "closed at", "finished the day" are flagged (18 Dec printed "NCLD closed the week" at 2:28 pm Friday). TLDR idea text starts lower-case after the colon.
- TLDR FOR THIN CHAINS (0.46.8). A grade C or X fund's TLDR has no "What the options say" section; it goes from the idea to the ranking.
- TLDR, LEAD RULE, DRAFT TIGHTENING (0.46.7). The ranking explainer opens with a ~120-word plain-language TLDR per carried fund (`tldr()` in explain.js, code-written from the same figures as the tables): the idea and its direction (internal only), what the options say (grade A/B: walls, implied vs realised, put/call premium; C/X: price only), and why it ranks where it does (composite, the two strongest components, the weakest, odds of profit and of the stop, best structure; a warning when the stop is more likely hit than not). Lead rule: the first fund — which heads the note and names the PDF — needs options grade A/B or 126 sessions of history; NCLD (grade X, 95 sessions) no longer leads. Drafting: forecasts allowed only about broad markets and policy; no allusions to unnamed company events (`oblique` check); themes the gate dropped are passed as themesNotInNote and kept out of the summary; no filler restating a figure (`restate` check). Stated, widely known industry conditions ("financially floundering") are acceptable — a single sentence is not a research report.
- STATE WHAT EXISTS; OUTSIZED OPTIONS VOLUME (0.46.6). No sentence says what a fund lacks: `positioningSentence` returns only the walls that exist (null when none), grade C/X funds get no options sentence at all, and a check flags any absence statement ("no listed-options market", "too thin to read", "no concentration of open interest"). A fund with no positioning sentence is always given one price fact so it is named. Options volume: put or call volume at least 2x its 20-full-session average is reported in a code-written `volumeSentence` (grades A and B only). History: `series-close` (scheduled 21:35 UTC weekdays) starts `series-close-background`, which records a full-session row (`final: true`) for every grade A/B non-levered fund in the universe; app runs after 4:15 pm New York also write final rows, and a final row is never replaced by a partial one. The flag needs 20 final sessions per fund, so it begins to appear about four weeks after deploy.
- THE DRAFTER SEES THE SOURCE (0.46.5). The source text reached think-background only for the claim checks; the drafting model saw one evidence sentence per theme and wrote generic conditions ("The policy backstop for equities has been withdrawn"). The draft prompt now carries the SOURCE DOCUMENT above the note model, with rules: conditions come from the source in its specifics and may echo its phrasing (paraphrase only in a contra note; never words inside its quotation marks), and any shorthand ("policy backstop", "policy put", "the backdrop") is followed by what it concretely means or not used. The extractor's risks spec asks for the concrete thing rather than a shorthand. Theme paragraphs are 60-110 words (130 with several funds).
- SKEW BANDS, WORDING, DAILY SERIES (0.46.4). Skew bands are now flat < 1.10, moderate 1.10-1.30, steep > 1.30 (put-to-call ratio of 25-delta vols); 1.25 called SPY's ordinary index skew steep. The plain-English sentence now says "a similar chance of paying off" (not "a similar amount") and "measured by implied volatility" (not "cost"). Every chain read posts a row to `series/<TK>` in the ledger blob store (`/api/ledger?series=TK`, GET or POST): date, grade, 25-delta put and call, ratio, IV30, RR, and today's put/call volume and open interest across the contracts fetched. Last fetch of the day wins; 400 days kept. Not printed — it is the history for fund-relative skew bands and a volume-versus-average flag.
- GRADES, SKEW IN PLAIN ENGLISH, EXPLAINER ORDER (0.46.3). Options chains graded C or X are not written about: the drafter gets no wall, implied volatility, skew or option-implied range for them, their positioning sentence becomes "<TK>'s listed-options market is too thin to read with confidence.", and a check flags any options language about them. The table shows 25Δ Put / Call for every grade. For grades A and B, any mention of skew is followed by a code-written plain-English sentence (`skewPlain`, environment.js) whose opening rotates through the note ("In plain terms", "In other words", "This means", "Put simply", "Read plainly"); "steep" is used only where the put-to-call ratio of 25-delta vols is above 1.25 (moderate 1.10-1.25, flat below 1.10, calls over puts below 0.95), and the key says so. Rule 2 now allows widely reported industry conditions (credit, funding, export controls) to be stated as conditions, never explained. The map plots funds with one wall and marks the missing side. The explainer's ETF order table shows and sorts on the composite score, and its carry line no longer warns about theta when a spread's net time decay is zero or positive.
- CLEAN-UP OF THE FIRST 0.46.1 RUN (0.46.2). Distances from the 50/200-day reach the drafter as "13.5% below" rather than "-13.5%". The 25-delta risk reversal goes at two decimals to match Exhibit 2. "Implied below realised" is assigned only to the first fund it stands out for (`pickStandout`); later funds get their next fact, or none. "By a wide margin" no longer trips the fundamentals check. Flow claims ("holders reduced exposure", "positions were pared", outflows) are banned in rule 3 and caught by a new `flows` voice check: the tool has no flow data.
- SHORTER, DIFFERENTIATED PARAGRAPHS (0.46.1). 17 Dec's paragraphs each walked all of Exhibit 2 in the same words. Each fund now carries `standoutFacts` (compose.js `standout()`): the one or two trading facts furthest from ordinary — implied vs realised, range position, distance from the 50/200-day, skew (or flat skew). Rule 7(c) limits the paragraph to those; paragraphs are 55-95 words (120 with several funds). Figures reach the drafter as fixed-decimal strings with units ("48.0%", "-10.0 vol points"), and a new `units` voice check flags a volatility or skew figure printed without one. Range position is the actual percentage plus words (lower part / near the middle / upper part), replacing the 20/80 "mid-range" bucket that described SPY at 26%.
- MARKET STRUCTURE NOTE (0.46.0).
  The note is now market-structure commentary, to stay inside the research
  definition's exclusions (ii) market conditions and (iii) technical
  analysis of sector supply and demand from volume and price.
  - Drafting: no view on direction ("We are cautious on…" gone), no way to
    act ("One way to express the view…", "investors looking to trade the
    idea…" gone), no fundamentals. Each paragraph is conditions → each
    fund's positioningSentence verbatim (both walls and distances,
    environment.js) → trading facts. The drafter returns a ### TITLE, used
    unless the analyst types one (the source title is a fundamental claim).
  - Checks: checkPositioning replaces checkThemeOpening/checkWallSentence;
    VOICE_CHECKS add "view", "action", "fundamentals"; the screen warning
    carries the same three (lexicon.js STRUCTURE_FLAGS).
  - Page: header MARKET STRUCTURE; Exhibit 2 "Market Structure Positioning";
    no direction arrows; "What Could Shift Positioning"; correlation is plain
    price correlation in market language; grade key states no structures;
    Market Commentary disclosure rewritten (needs Compliance).
  - Exhibit 2 adds 25Δ Put / Call (vol.js keeps put25/call25; grades A/B
    only) beside 25ΔRR; headers may wrap to fit.
  - Fund order is by score only — "immediate first" is gone (NCLD led and
    named every 16 Dec note).

- OPTIONS OUT OF THE PUBLISHED NOTE (0.45.0).
  At the author's instruction (16 Dec), PUBLISH_OPTIONS = false in
  disclosures.js. Structures are still priced, ranked and selectable on the
  Structure step, but: no Exhibit 3; the drafter is given no options, so no
  defined-risk sentence; the Options Risk Disclosure prints only its
  general first two sentences and "ETF or option expression" reads "ETF
  expression". Exhibit 2 keeps the options-market data (walls, IV, 25ΔRR,
  grade). The ranking explainer now opens its derivatives section with the
  note's former Exhibit 3 table, ahead of the derivatives order and the
  per-theme detail. Set PUBLISH_OPTIONS = true to restore all of it.

- NO COMPANY AS A THEME (0.44.6).
  16 Dec: the theme step returned "Nvidia" as a subject and it printed in
  the header, both exhibits and the paragraph lead — single-stock wording in
  a funds-only note. Rule 3 of the themes prompt still allowed a company
  "where the company is the subject of the trade", which stopped being
  possible in 0.44.2. Now: the prompt forbids it; enforce() swaps an issuer
  subject for its anchor's sector label (src/lib/issuers.js: ISSUER list +
  corporate suffixes, ANCHOR_LABEL); composeNote() repeats the swap for
  hand-edited subjects (theme.subject.issuer); and the pre-print warning
  flags a company named anywhere that prints. test/issuers.mjs.

- ONE-PAGE SPACING SHARED OUT (0.44.5).
  When a one-page note fits with room to spare — most visibly after the
  tight step, which closes up every gap to save a millimetre or two — the
  spare space sat in one band under the last exhibit (22mm on 16 Dec).
  It is now shared evenly into the gaps above the map/risks row and each
  table, up to 6mm per gap (SPREAD_MAX_MM); anything beyond that stays at
  the foot. Two-page notes still anchor page 1's exhibits on the legend.

- MAX GAIN NO LONGER "UNCAPPED" FOR PUTS (0.44.4).
  pricing.js called max gain uncapped whenever the payoff's maximum was
  first reached at either edge of the 0.55x–1.55x scan. A put spread is
  flat at its maximum below the lower strike, so the Structure screen and
  the explainer showed "uncapped" and R:R n/a (the printed note used the
  stricter gainUnbounded check and was right). Now only a payoff still
  rising above the scan is unbounded; a payoff still rising at the bottom
  edge takes its maximum at S = 0. Put spreads, long puts and backspreads
  get a dollar max gain and a finite R:R, which also brings them under the
  existing reward:risk < 0.25 gate. No score moved. test/payoff.mjs.

- PAGE 1 FILLS, THEN ANCHORS (0.44.3).
  Two-page notes used to have two arrangements only: the map alone on page 1,
  or prose alone. On 16 Dec that sent Exhibit 2 to page 2 with ~50mm free
  under the map. Page 1 now takes the exhibits in order (map, levels,
  structures, levered) for as many as fit — steps p1:N down to p1:0 — and
  page 2 always keeps at least the last exhibit with the risks, so it is never
  a page of bullets alone. Whatever stays on page 1 is pushed to its foot,
  1.5mm above the legend; the leftover space sits between the prose and
  Exhibit 1. Stale resize callbacks from a replaced layout are ignored
  (data-step on page 1). Logged in page1.fits as exhibitsOnPage1, anchorMm.

- FUNDS ONLY; OPTIONS DISCLOSURE ADDITIONS PENDING (0.44.2).
  FUNDS ONLY. The vehicle table is 115 funds and structures are priced only
  on a theme's primary, which always comes from it — but the "Add ticker…"
  box accepted any symbol. It now accepts a symbol only if it is in the
  table or the reference data types it ETF/ETN/ETV/ETS/FUND; a common stock
  (or an unconfirmed type) is refused with the reason on screen and
  vehicle.manual.refused in the log. Single stocks and their options would
  move the note toward research (Rule 2241).
  DISCLOSURES (pending Compliance; APPROVED = false, screen banner only).
  Two sentences in the Options Risk Disclosure: (1) options content is
  provided only to recipients who have received Characteristics and Risks of
  Standardized Options — Rule 2220(d)(1) has no institutional exemption, and
  the list is options-approved institutions who hold the ODD; (2) net debit,
  maximum loss, maximum gain and breakeven are arithmetic from the strikes
  and indicative premium, not projections, price objectives or measures of
  expected performance — the author's position under Rule 2220(d)(3).
  SHOW_PAYOFF_FIGURES in disclosures.js (true) removes maximum gain and
  breakeven from the exhibit, the drafter and the disclosure if set false.

- SONNET FALLBACK; OPTIONS KEPT; HISTORY RETRY (0.44.1).
  FALLBACK. Every model task except transcription tries Opus 5.5 first with
  a 150s limit; on no answer, 429, 529 or a 5xx it retries once on Sonnet
  5.5 with the time left (TOTAL_MS 285s; the client now polls for 300s).
  A 4xx other than 429 is not retried. The model that answered is what the
  result and the log report; a fallback is logged as model.fallback and the
  Note step shows "fallback: … did not answer — read this draft closely".
  Tested against a simulated overload, hang, normal answer and bad request.
  OPTIONS. A structure was dropped whenever its theme's primary fund was not
  in the note, including when the analyst simply had not ticked it (16 Dec:
  VOO and the SPY put spread ticked, spread silently dropped). It is now
  dropped only when the primary was ticked and failed the gate.
  HISTORY. The note-history save retries once after 2s; if both attempts
  fail the Note step says so (the PDF is unaffected).

- OPUS 5.5; NO REPETITION ACROSS THE NOTE (0.44.0).
  MODELS. themes, thesis, edit, draft and spell on claude-opus-5-5;
  transcription on claude-sonnet-5-5 (kept on Sonnet for speed — Opus timed
  out on long PDFs). One table, MODELS in netlify/functions/_prompts.mjs.
  REPETITION. 16 Dec repeated "the dominant AI chipmaker", "options are
  pricing less movement than the tape has delivered" (three times), "the
  low-bar policy backstop has been retired", "demand elasticity and
  substitution risk" and "shifting sales into rentals". Drafter rule 11:
  vary the description of an unnamed company on every recurrence; the
  summary never copies a phrase from a paragraph or vice versa; a fact
  shared by several themes is stated in full once and referred to briefly
  after. checkRepetition flags any run of five or more words that appears in
  two sections, and any "the dominant/leading/largest …" descriptor used
  twice. The required verbatim sentences (view, expression, wall, option)
  are stripped before checking. Flags appear with the other voice checks.

- BEARISH, BULLISH, BUY AND SELL NEVER PRINT (0.43.0). The view is stated
  as CONSTRUCTIVE or CAUTIOUS: header label, "We are cautious on…", and the
  drafter is given a stance rather than a direction. Every form of the four
  words (and "sell-off") is banned in the drafter's rules and flagged by a
  new "lexicon" voice check; the draft and the risks are translated where
  that is safe (bearish → cautious, bullish → constructive, sell-off →
  decline); buy and sell cannot be translated safely and are left to the
  analyst. Before printing, the page lists any of the four words, and any
  risk line using a carried ticker as a word ("Spy scandal" beside SPY), in
  a screen-only warning. Structure notes say "lower/upper strike", not
  "short strike"; "Bear call spread" is "Call credit spread". NOT changed:
  the approved disclosures ("offer to sell … offer to buy", "buying or
  selling an option") — Compliance wording; and the internal ranking
  explainer and run log, which still say bullish/bearish. "Sold" and
  "bought" as market facts are allowed.
  ALSO: note-history key uses the full date (20261216), so same-titled
  notes in different months no longer collide; Exhibit 1 title shortened to
  "Positioning Map — Price, Walls and 200-Day Average".

- FILE NAMES DATE LAST (0.42.1). The PDF prints as "SMH-Market Commentary —
  JonesTrading-12162026" and the explainer as "SMH-Ranking
  explainer-12162026.html", so a folder sorts by fund. The drafter writes
  "and an uncapped maximum gain" for a long option, and the draft is
  corrected if it still writes "a maximum gain of uncapped" (16 Dec).

- MAP ON PAGE 1, RISKS TO PAGE 2, 200-DAY AVERAGE, TIGHT STEP (0.42.0).
  LAYOUT. Page 1 is tried in four steps in Auto: one page; one page with
  spacing closed up ("tight", type sizes unchanged); two pages with the
  prose and positioning map on page 1 and the tables, risks and correlation
  on page 2; and, if the map will not fit under the prose, the map moves to
  page 2 as well. The signature stays on page 1. "One page" tries the first
  two, "Two pages" the last two. 1 Dec missed one page by 0.4mm and printed
  three pages with half of page 1 blank; the tight step is for that case,
  and is skipped when the overage is more than 10mm.
  200-DAY AVERAGE. A grey tick on each fund's map row, labelled "200d"
  beneath the axis. Bars are now requested 310 calendar days back
  (HISTORY_DAYS in environment.js) so 200 sessions are available; a fund
  with less history shows no average. The axis widens to include the
  average up to 1.2 wall-spans beyond a wall; past that it is pinned at the
  edge with an arrow and its value. Labels beneath the axis lean away from
  whatever they would sit on (SOXX 143.80 under its 145 call wall, 1 Dec).
  CORRELATION LINE. A low-correlation fund whose theme rests on a different
  argument from every other leg is described as separate ("KWEB rests on a
  separate argument…") rather than as possibly not expressing the view. The
  sentences no longer mention stops or aggregate risk percentages, which the
  note does not print and the disclosures say it does not provide; every
  figure is marked "direction accounted for".
  EXPLAINER. Covers every carried fund in the note's order, not just the
  first; candidates are deduplicated and include the primary; levels are
  rounded; a flat band no longer prints "→ —"; each fund shows its EV/risk
  against the cutoff.

- COMPLIANCE WORDING APPROVED; GATE RUNS FUND BY FUND (0.41.0).
  WORDING. Compliance (B. Cook) marked up the 5 Oct note with two edits to
  Figures and Levels, applied word for word: "should not be relied upon" in
  place of "are not a guarantee of execution", and "and should not be relied
  upon for accuracy" after "where a security will trade". Added 1 Dec at the
  author's instruction: the institutional-investor citation is now FINRA Rule
  2210(a)(4) (was 4512(c)), and the appendix opens with "For institutional
  investors only. Not for redistribution to retail investors." APPROVED is
  true, so the screen-only banner is gone; its text no longer mentions a
  Registered Options Principal. The note is an institutional communication:
  no principal pre-approval (Rules 2210(b)(3), 2220(b)(3)), reviewed under the
  firm's procedures. Any further edit to disclosures.js goes back to
  Compliance.
  GATE. The EV/risk cutoff judged a whole theme on its first fund: on 5 Oct
  SMH (0.19) excluded Semiconductors and SOXX (0.27) with it. Each ticked fund
  is now judged on its own; passing funds carry, failing ones are listed in
  weakLegs and "carry anyway" restores them individually. A theme is out only
  when every fund fails. The lead fund is the first that passed. Structures
  are priced on the primary's chain, so if the primary is cut its structures
  go with it (logged as options.dropped.with.fund). 133 cases.

- LEVERED FUNDS PRINT ONLY WHEN SELECTED (0.40.2). The page listed levered
  funds the tool had found but the analyst had not ticked, "for reference"
  (SOXS on 5 Oct). It now prints leveredCarried only, under "Levered ETF
  Expression"; with none selected the exhibit does not exist. Same principle
  as removing Vehicle Screening: the page shows what was selected, not what
  was considered. test/render.jsx carries an unselected fund in every case
  and asserts it never prints.

- FROM THE FIRST 0.40.0 NOTE (0.40.1). The run confirmed grouping and wall
  order live (Semiconductors: SOXX then SMH; High-Yield Credit: HYG then JNK),
  the option sentence, and one page at 263mm of 273.
  "NEXT CONCENTRATION" NAMED ITS SIDE. The drafter wrote "SOXX carries
  put-wall support at 500, with the next concentration of open interest
  beyond the wall at 650" — 650 lies above the CALL wall. The model's key was
  `nextConcentration`; it is now nextCallOpenInterestAboveTheCallWall /
  nextPutOpenInterestBelowThePutWall, and the prompt says the two walls are
  never run together.
  POLICY TARGET, AGAIN. "Inflation is running above target" flagged as a price
  objective. The noun after a preposition or possessive ("above target",
  "back to target", "its target") now passes; "price target", "our target",
  "a target of 52" and non-policy "targeting" still flag.
  A SHORT THEME NAME NO LONGER WRAPS in the tables; only names over 30
  characters do. 130 cases.

- FUND ORDER WITHIN A THEME; FROM THE FIRST PRINTED PDF (0.40.0).
  NEAREST ITS WALL FIRST. Among several funds expressing one view, the one
  nearest the wall that matters (call wall for a bearish idea, put wall for a
  bullish one) is listed first: SOXX 2.2% under its call wall against SMH 11%
  under its own, 5 Oct. environment.js orderByWallProximity; WALL_TIE_PCT = 2,
  so funds within two points of the group's nearest are tied and keep their
  incoming order (primary first) — the same leader-and-band rule as theme
  ordering. No wall goes last. The preference is ORDER ONLY: the note may not
  call one fund better, and the ranking check flags it if the drafter does.
  LIKE WITH LIKE. A combined theme can carry two markets. Funds are grouped
  by market (the universe's first anchor: hy-credit, semis), markets in
  arrival order, and the nearest-wall rule applies inside each. 5 Oct printed
  HYG, SMH, SOXX, JNK; it now reads HYG, JNK, SOXX, SMH.
  THE LEAD FUND DOES NOT MOVE. theme.etf/vol/wall/env stay with the primary,
  so ordering, the gate and the ledger are untouched by print order. Each
  option now carries `underlying` (always the primary — structures are priced
  on its chain); Exhibit 3 printed the theme's first fund, which would have
  mislabelled a structure the moment another fund printed first.
  STRUCTURE NOTES DESCRIBE. strategy.js `why` strings print in Exhibit 3 and
  reach the drafter; "Sell into the 75 put wall" was on a client page. All
  rewritten in descriptive voice ("The short strike sits on the 75 put
  wall, which holds 26.3% of near-dated put open interest").
  THE OPTION IN A SENTENCE. The paragraph read "the November 20, 2026 +1 77P /
  -1 75P put spread, at a debit of 0.5". The drafter's model now carries the
  expiry in words (lib/dates.js, shared with the page), the underlying, the
  strikes as "77/75", and premiums to two decimals; a `notation` voice check
  flags raw leg notation.
  TABLE. A long combined theme name set nowrap squeezed every other column of
  the ETF table onto two and three lines; the theme cell now wraps.
  125 cases.

- WALLS ON SPARSE CHAINS; EVERY COLUMN IN THE KEY (0.39.2).
  JNK PRINTED NO WALLS AND IT HAD OPEN INTEREST. The 0.39.1 note above says
  JNK had "no open interest at any strike". That was wrong, and it was read
  off a log line that printed zeros for a wall that had never been computed.
  analyzeChain builds walls only when more than ten near-dated contracts are
  "usable", and usable requires greeks; JNK had 41 contracts carrying open
  interest and too few of them priced. That bar is right for GEX and for
  walls that set a plan and a stop — and the ranking is frozen on it — but it
  is the wrong bar for telling a reader where open interest sits.
  analyzeChain now also returns `display`: walls taken from EVERY contract in
  the 7–45 day window with open interest, no greeks and no minimum count,
  computed on the early-return path too. consequentialWalls uses them ONLY
  where the ranking wall is null (a computed ranking wall is never replaced),
  then applies MIN_WALL_OI as before. Nothing in ranking reads `display`;
  every score snapshot is unchanged. The thin sentence now states the size:
  "JNK's largest call strike holds only 380 contracts, too few…".
  secondary.chain.* logs the display walls and their open interest.
  THE KEY. Every column header of the ETF table — Last, Put wall, Call wall,
  One-month range, 3-month closes, In range, vs 50-day, IV30 / RV30, Avg day,
  25ΔRR, Options — is defined on the disclosures page, in column order.
  test/render.jsx compares the table's headers with the key's entries, so a
  column added without a definition fails the build. 115 cases.

- FROM THE FIRST 0.39.0 RUN (0.39.1). The run confirmed the new paths live:
  HYG and JNK both carried, JNK's chain fetched on tick (grade C, no open
  interest at any strike, so the "no concentration" sentence), one page at
  202mm of 273. It also showed two defects.
  EXCLUDED THEMES WERE STILL IN THE NOTE. compose appended every gated-out
  theme to note.themes. The page never printed them, but the drafter wrote a
  paragraph for each (Semiconductors here; Investment Grade Credit in the
  0.37 run), the header's subject line listed them, the summary could argue
  them, and "accept all" waited on a section that was not on the page.
  note.themes is now the carried themes only; an excluded theme lives in
  weakLegs, and "carry anyway" still restores it. Options of an uncarried
  theme are dropped with it. Logged as note.themes.not.carried.
  CREDIT VOCABULARY. The instruction check flagged "rung" in a high yield
  paragraph. "rung", "ladder" and "tranche" were scaling words in 0.36 and
  are ordinary credit words; they are removed from the check. Scaling
  mechanics are still caught by "scale" outside the sanctioned phrase.
  109 cases; compose fixtures now assert header == drafted == printed.

- ONE PAGE WHEN IT FITS; EVERY TICKED FUND CARRIED (0.39.0).
  MULTIPLE ETFs PER THEME. compose took `chosen.find(...)` — the first ETF
  ticked — so on 5 Oct JNK was ticked beside HYG, logged, and dropped without
  a word. Every ticked primary/secondary is now carried as a `leg` (primary
  first), printed on its own row, named in the expression sentence ("Ways to
  express the view include HYG and JNK.") and given its own wall sentence
  ("In HYG, investors looking to trade the idea have…"). `theme.etf` remains
  the first leg so ordering, the gate and the ledger are unchanged.
  A TICKED SECONDARY GETS ITS CHAIN. Secondaries are scored off realised vol
  with no chain call; ticking one now fetches its chain once (StepIdeas
  fetchSecondaryChain) and stores walls, IV and skew beside the leg as
  chainVol/chainLiq. DISPLAY ONLY — its vol, plan and score are untouched, so
  a tick cannot move a ranking. One extra chain call per fund actually
  selected. The cache is patched directly as well as local state, because the
  analyst can click through to the note before the chain returns.
  A WALL NEEDS WEIGHT. MIN_WALL_OI = 1,000 contracts (environment.js). The
  "wall" is simply the largest strike, so a thin chain has one too; below the
  floor it is removed once, in consequentialWalls, so the sentence, the map
  and the table cannot disagree. The sentence then says the open interest is
  too thin, and the table prints "thin".
  LAYOUT. The 67mm rail is gone — it took 40% of the sheet and mostly repeated
  the exhibits. The note is one flow: prose in two columns, then Positioning
  Map beside Risks / Correlation / sign-off, then one merged ETF table
  (levels, trading range, volatility, skew, options grade), then the option
  structures with their note, then levered funds. NoteView measures page 1:
  if it fits, that is the note (one page + disclosures, body 8.6pt); if not,
  the exhibits move to page 2 and page 1 keeps the prose. Layout on the Note
  step is Auto / One page / Two pages. The fallback is sticky per content, so
  it cannot oscillate on a keystroke. Measured in Chromium with realistic
  wording: 2 themes and 3 themes/4 funds/2 structures fit one page (238mm and
  259mm of 273); 4 and 5 themes go to two. Logged as page1.layout / page1.fits.
  REMOVED: Vehicle Screening (entirely), Structure Notes (now a Note column),
  the rail's Volatility and Liquidity panels (now columns), the separate
  levered rail table (one exhibit, carried and reference funds together).
  Map: when the last price sits on a wall the price label drops below the
  axis instead of overprinting it (RSP 210.43 on a 210 put wall).
  CHECKS: checkThemeOpening accepts either expression sentence and requires
  every carried fund named and no other; checkWallSentence requires each
  fund's sentence verbatim; ranking check widened ("the better vehicle").
  108 cases. test/render.jsx renders BOTH layouts and asserts page count,
  footer and legend page number, a row per fund, and the removed exhibits.
  NOT YET VERIFIED LIVE: the secondary chain fetch and the drafter's handling
  of multi-fund paragraphs have fixtures but no production run behind them.

- SEED, INSTRUMENTS, ENVIRONMENT — EXECUTION IS THE CLIENT'S (0.38.0). The
  note no longer nominates an entry, an exit, a size or a time frame. It
  gives the argument, the instruments that could express it, and facts about
  the environment; how to act is left to the reader. Wording remains DRAFT
  pending Compliance / ROP approval (src/note/disclosures.js).
  OFF THE PAGE: "Execute … · Hold …" in the header; the whole Execution
  strategy paragraph (and the auto-drop machinery that existed to make room
  for it); scale band, scale-in average and the five-rung ladder; stop-loss
  and risk %; the Execution Mode key; Option Leg Detail (Buy/Sell/Qty read as
  an order ticket). The Positioning Map shows last price and the two walls
  only. Execute/Hold inputs removed from the Note step.
  STILL COMPUTED, NEVER PRINTED: the plan, stop, risk and scaled/immediate
  mode. Ranking, the Ideas screen and the ledger are unchanged, and the note
  is still ordered as before.
  THE WALL SENTENCE. One sentence per theme is all the note says about
  entering, built in the new src/lib/environment.js: a buyer is framed
  against the PUT wall (support below), a seller against the CALL wall
  (resistance above). Within NEAR_WALL_PCT = 7% it reads "Investors looking to
  trade the idea have put-wall support nearby at 77."; beyond it, "With
  call-wall resistance 12.1% higher, investors looking to trade the idea may
  prefer to scale in opportunistically." "May prefer", never "should". A
  vehicle with no chain, or a chain with nothing concentrated on the relevant
  side, gets a sentence saying so (two different wordings — calling a fund
  with a chain one that has "no listed-options market" would be false).
  ENVIRONMENT FACTS ADDED, all from data already fetched: distance to each
  wall; a ONE-MONTH range (30 calendar days, stated, replacing "over the
  holding period"); RV30 beside IV30; average daily close-to-close move over
  20 sessions; the 3-month range of closes and where the last price sits in
  it; the 50-day average; the next open-interest concentration beyond the
  wall (drafter only). Closes only — no highs/lows are held — so the daily
  move understates intraday range and is labelled as close-to-close.
  DRAFTER: paragraph is conditions, view, "One way to express the view is
  TK.", the wall sentence copied verbatim, two or three environment facts,
  then any option structure as something investors "could consider" with
  debit, max loss and max gain. Its model contains no entry, scale, weighted
  average, stop, risk or window (asserted in the compose fixtures as
  drafterLeaks: []). No EXECUTION section; one written anyway is discarded at
  parse. Summary names no ticker and no instrument.
  CHECKS: new `instruction` (look to buy/sell, scale sales/purchases,
  investors should, weighted average, ladder, tranche…) and `management`
  (stop-loss, % of risk, holding period…) voice checks; new checkWallSentence
  (missing, reworded, wrong wall for the direction, "nearby" with a scale-in,
  a level cited where there is no wall, "scale" outside the sanctioned
  phrase). checkImmediate and checkExecutionGeneric are deleted. Fixed on the
  way: the view-on-ticker check was case-insensitive and read "grid
  infrastructure" as GRID. Every 0.36/0.37 REQUIRED phrasing is kept in the
  fixtures as a regression that must now flag. 95 cases; test/render.jsx
  asserts no order language reaches the page.

- MARKET COMMENTARY, NOT RESEARCH (0.37.0). The note is repositioned so it
  sits within the commentary exclusions of FINRA Rule 2241(a)(11) rather than
  the research-report definition, and so its options content meets Rules 2210
  and 2220. ALL WORDING IS DRAFT pending Compliance and Registered Options
  Principal approval; it lives in ONE file, src/note/disclosures.js, and a
  screen-only amber banner says so until APPROVED is set true there.
  WHAT CAME OFF THE PAGE. POP (a projected outcome, barred by 2210 and
  2220(d)(3)) is gone from Exhibit 3, its caption, the options disclosure and
  the drafter's model; it remains on the Ideas screen and in the ledger.
  "Target" is gone in every form: "Target Entry" is "Scale-in avg" (rail) /
  "Scale-in average" (Exhibit 2), and the drafter's "targeting a weighted
  average execution of" is "for a weighted average execution of". The
  draftContext key targetExecution is renamed weightedAverageExecution because
  the drafter echoed the key into prose. Exhibit 6 reads "Not Carried", not
  "Not Recommended".
  WHAT WENT ON. Max loss beside max gain in the rail and Exhibit 3 (2220
  balance). pricing.js gains display-only lossUnbounded / maxLossFull /
  gainUnbounded: a naked short put now shows its loss to zero rather than the
  scan edge, a naked short call shows "unlimited" loss, and no longer shows
  "uncapped" GAIN (a pre-existing bug — a flat payoff at the scan edge was
  read as unlimited). `risk` and `uncapped` still feed scoring and are
  untouched, so no ranking moved. The implied range is "Option-implied range",
  captioned as derived from option prices and not a forecast.
  LEGEND AND NAMES. Masthead: "Market Commentary / For Institutional Investors
  Only"; running heads on pages 2–3 the same; every footer carries "Market
  commentary · not a research report". A three-line page-1 legend modelled on
  the RN 17-16 health warning sits under the analyst block, which moved from
  bottom 20mm to 24mm (PAGE1_LIMIT_MM 275 → 271, about one line). Page 3's
  disclaimer no longer contradicts the content: the old text said the
  material was not a recommendation and "may reflect a third party's
  opinions", beside "look to sell". It now attributes the views to the
  author, states it is not research, adds a Conflicts paragraph (the firm may
  trade contrary), a Figures and Levels paragraph, and points to the OCC
  options disclosure document. PDF filename and app header renamed.
  THEME LEAD REVERSED. Paragraphs used to open "We are bearish on GLD." — a
  call on a security in the first five words. They now open on MARKET
  CONDITIONS, then the view on the market ("We are bearish on gold."), then
  "One way to express the view is GLD: look for the opportunity to scale
  sales…". checkThemeOpening enforces the order (no ticker before the view,
  view not stated on a ticker, the expression names this leg, verb matches
  direction). New voice checks: "target" in any form except policy targets
  ("inflation target" passes), and a case-sensitive projection check (POP,
  probability of profit, "62% chance", expected return; "a pop in yields"
  passes). Voice fixtures rewritten; 78 cases. test/render.jsx now asserts the
  absences (no POP, no target, no "recommended", no old names) and the
  presences (masthead, legend, three footers, max loss, appendix sections).
  STILL PROCEDURAL, NOT CODE: Compliance/ROP sign-off on the wording, and
  whether per-leg entry/stop/risk levels are acceptable in commentary at all.

- VISUAL FIXES (0.36.1), checked by rendering the note in headless Chromium
  against the real stylesheet, before and after — the first changes in this
  project verified by looking at the page rather than reading the code.
  TABLE HEADERS FOLLOW THEIR COLUMNS. Every table.x header was left-aligned
  while most cells were centred, so "Expiry", "Net" and the rest sat at the
  left edge of columns whose values were in the middle. Fixed in ETF
  Expression, Derivatives Expression and Option Leg Detail (th.c).
  SPOT IS RINGED AND BOLD on the positioning map, with a matching dot on the
  axis. It is the reference every other mark on a row is measured from, and
  on an immediate leg it was the only point on the line with no mark of its
  own.
  WALL LINES NO LONGER CUT THROUGH THEIR LABELS — they started 2mm down,
  inside the label, so "380" read as "38|0". Now they start below it and are
  centred on the strike.
  test/render.jsx asserts both (spot marker per row, centred headers).

- PAGE 2 REORDERED (0.36.0) to lead with what the client acts on:
  1 Positioning Map, 2 ETF Expression, 3 Derivatives Expression,
  4 Structure Notes, 5 Vehicle Screening, 6 Levered and Inverse
  Alternatives, 7 Option Leg Detail.
  EXHIBIT NUMBERS ARE COMPUTED (NoteView exNo), in page order, from what
  renders. The derivatives exhibits exist only when an option is carried and
  used to sit at the END, so a shares-only note simply stopped at 4. They now
  sit in the MIDDLE, and fixed numbers would print a shares-only note as
  Exhibits 1, 2, 5, 6.
  Fixed a DEAD CROSS-REFERENCE found while moving them: the rail's "priced
  alternatives are in Exhibit 6" appeared only when NO derivatives were
  carried — exactly when Structure Notes does not render — so it pointed at
  an exhibit that was never on the page. It now reads "shares only — no
  derivatives carried alongside".
  EXPIRIES READ AS DATES in the rail panel and the Derivatives Expression
  exhibit: "10-30" -> "October 30th", matching the prose. Parsed from the
  string, never through Date, so no timezone can shift the day; 11th-13th
  handled. Option Leg Detail keeps the compact form — it is a ten-column
  execution table.
  test/render.jsx RENDERS THE NOTE (npm test runs it after the fixtures) and
  checks exhibit names and numbering in three configurations plus the rail
  expiry. It is the only test that renders JSX, so it is the only one that
  could catch a numbering regression; reverting to fixed numbers fails two
  of its three cases.

- QC PASS 0.35.1 — run against the UPLOADED zip, which after a container
  reset was the only surviving copy of the code. Build, 68 fixtures and a
  syntax sweep were green going in; the defects below all passed them.
  CONVICTION DID NOT REACH THE OPTIONS. The control added in 0.34.0 routed
  through setPref, which re-plans the shares leg only — but conviction moves
  the drift that prices every option and is an input to suggestStructures.
  After a conviction change, "All expressions ranked" compared a re-scored
  shares leg against options priced at the old conviction. Same
  two-paths-one-updated defect as the 42-day horizon. Direction and
  conviction now both go through rebuildTheme(); execution and stop mode stay
  on setPref, correctly, since they touch the shares leg alone.
  EXCLUDED LEGS WERE DROPPED SILENTLY. In 0.28.0 I said gated legs were
  "retained with a reason" and overridable. weakLegs was written to the note
  object and the ledger and RENDERED NOWHERE; there was no override. A
  selected leg below MIN_EV_ON_RISK simply vanished. The note builder now
  lists them with the reason and a "carry anyway" button; compose honours
  settings.forceCarry. forceCarry is in the model's useMemo deps — the other
  settings are deliberately excluded to stop per-keystroke recomposes, and
  without it the override would have silently done nothing.
  THE CONFLICT FLAG NEVER CLEARED. It read a list computed at extraction, so
  flipping direction resolved the conflict and left the amber flag beside
  the toggle that fixed it. It now checks the CURRENT direction.
  THE DRAFT SOURCE IS BOUNDED at 100,000 characters. An oversized source
  would not merely silence the claim guard — thinkLong throws on a rejected
  invoke, so it would stop drafting. Real sources run ~3,000.
  Verified, not assumed: sourceText does reach the server (api.thinkLong
  spreads extra into the body), so the claim guard is live; every
  horizon-sensitive call passes a horizon; lint finds no real undefined
  references (the 4 it reports are the Netlify runtime global and a
  typeof-guarded BUILD_ID). Dead imports removed, including N in shares.js,
  a leftover of the two-point model the quadrature replaced.
  composeNote WAS UNTESTED — the logic deciding what a client reads first and
  what never reaches the page. Now pinned (70 cases), with the invariant that
  nothing is silently dropped: every selected leg is either ordered or
  reported. Removing the override flips it false.

- checkSourcedClaims (0.35.0) — the first guard that asks whether a CLAIM
  came from the source, rather than how it was phrased. On 17 Sep the
  summary opened "an unexpected hike restores its inflation-fighting
  credibility" when the hike had been fully priced. That word carries the
  argument: an unexpected hike restores credibility far more forcefully than
  an expected one, so the invented fact was doing the work of the thesis.
  Five checkable groups — surprise, expected, unanimity, magnitude,
  emergency — each asserting something about how a market received an event,
  which the source either says or does not.
  Matched by MEANING, not literal word: a draft writing "unexpected" is
  satisfied by a source saying "caught markets off guard". Checking the exact
  word would flag every legitimate paraphrase.
  It FLAGS, never blocks: a source can imply surprise without using any of
  these words, and the analyst is the one who knows. But an unsourced claim
  of this kind must not reach a client silently.
  The source now travels with the draft job — everything else in
  draftContext is the MODEL, and only the source can answer "did the
  document actually say that".
  68 cases; the fixtures pin both directions, including the same sentence
  passing against a source that supports it.

- buildMenu WAS SCORING SHARES OVER 42 DAYS (fixed 0.34.1). Its main chained
  branch called scoreShares and targets WITHOUT horizonDays, so both fell
  through to the 42-day default — while the note promised 3 to 4 weeks, the
  option structures were valued at 24, and the shares-only branch twenty
  lines below passed 24 correctly.
  The clocks work in v0.23.1 put options and shares on one clock INSIDE
  scoreEconomics and never checked that the CALLER agreed. So the very
  defect that work existed to remove survived on the shares side for eleven
  versions.
  It surfaced only because v0.31.1 made setPref pass the horizon: after that,
  toggling any setting silently re-scored the leg from 42 days to 24, moving
  IBIT from EV 10.34 / P(stopped) 11.4% to 8.32 / 5.3% on a change that
  cannot affect either. A leg's score depended on whether it had been
  touched.
  Cost, on the 17 Sep legs: EV overstated 15-24% and P(stopped) understated
  by roughly half — GLD 19.5% -> 11.1%, IBIT 11.4% -> 5.3%, SLV 31% -> 21.2%.
  Every scoreShares, targets and scalePlan call in StepIdeas now passes a
  horizon, verified by sweeping the file rather than by eye.
  LESSON, twice over now: a default parameter hides a missing argument. Both
  this and the setPref bug were silent because the callee had a sensible
  fallback.

- CONVICTION IS READ AND CAN BE SET (0.34.0). Until now it could be set by
  NOBODY: the extractor never returned it and there was no UI control, so
  `theme.conviction` was always undefined, every theme fell back to "medium",
  and every leg got the same 0.6-sigma drift. The dial we discussed at
  length — 0.3 / 0.6 / 1.0 — had only ever used its middle value.
  That directly discards the document's own emphasis. A note calling
  something "a mild negative for equities" and "a major negative for the
  investor class" who hold crypto and precious metals has stated three
  different convictions; the tool priced them identically.
  Two changes: the extractor now returns conviction, with the schema and a
  rule telling it to read the document's intensity rather than its own
  enthusiasm and warning against inflating everything to high; and the
  Themes step carries a low/medium/high control beside direction and
  execution. enforce() validates the value, because anything outside the
  three silently falls back to medium inside scoreShares — the exact failure
  the field exists to end.
  Effect on IBIT, one chain: EV 2.47% / 5.01% / 8.37%, evOnRisk 0.202 /
  0.408 / 0.682, P(stopped) 14.5% / 9.3% / 4.7%, score 0.621 / 0.695 / 0.785.
- WATCH: MIN_EV_ON_RISK (0.25) will now BITE. It was set as a backstop when
  the weakest live leg was 0.35 — but everything was medium conviction then.
  A low-conviction leg lands near 0.20 and will be excluded from carrying.
  That may be correct (a low-conviction idea IS worth less than the risk
  taken for it) but it was not the behaviour the threshold was chosen
  against, and it should be watched on the first note that uses low.

- A SUBJECT THAT CONTRADICTS ITS DIRECTION IS A CONFLICT, NOT A TIDY-UP
  (0.33.1). The first version of the position-word rule stripped the word
  whichever way it pointed, so "Long Gold" on a BEARISH theme silently became
  "BEARISH Gold" — resolving a disagreement between two fields in favour of
  one of them and destroying the only evidence that anything was wrong. On
  17 Sep it was the DIRECTION field that was wrong, so that assumption is
  not safe in either direction.
  Three outcomes now, not one:
    tenor      "Long US Treasuries" + bearish -> Long-Dated US Treasuries.
               The word means maturity and says nothing about direction.
    agreement  "Selling Volatility" + bearish -> Volatility. The badge says
               it already; repeating it reads as a double negative.
    conflict   "Long Gold" + bearish, "Overweight Semis" + bearish,
               "Selling Volatility" + BULLISH -> left untouched and RAISED.
  A conflict rides on the parsed object as well as the log, so it reaches the
  Themes step and sits beside the direction toggle that resolves it, rather
  than in a log nobody opens mid-session. Amber, not red: the tool cannot
  know which field is wrong, and only the analyst can.

- SUBJECTS CANNOT CARRY A POSITION WORD (0.33.0). The direction badge already
  says which way a trade runs, so a subject of "Long US Treasuries" printed
  as "BEARISH Long US Treasuries" on 17 Sep — which reads as bearish on a
  LONG POSITION when Long meant long-DATED.
  Two changes. The themes prompt now forbids Long / Short / Overweight /
  Underweight / Buying / Selling in a subject and says to write Long-Dated
  where maturity is meant. And enforce() CORRECTS it, because a prompt rule
  is a request and this reaches the printed page: where the word qualifies a
  maturity-bearing instrument it becomes explicit (Long US Treasuries ->
  Long-Dated US Treasuries), everywhere else it is removed (Long Gold ->
  Gold, Selling Volatility -> Volatility). Logged in `restated`.
  TENOR PHRASES ARE EXEMPT: "Short Duration Credit" and "Long End Rates"
  already qualify a maturity noun and nobody reads them as positions. The
  first pass rewrote them to "Short-Dated Duration Credit", redundant and
  wrong.
- EV WAS PRINTED TWICE on the Themes stats line, v0.25.1 to v0.32.1. A
  coloured EV span already ended the line and the new one was added ahead of
  it. Removed the duplicate.
  The line's risk is now labelled "risk from spot", because it is the RANKING
  figure — the denominator EV/risk uses — while the note prints risk from the
  weighted entry. On a scaled leg the line also shows what the note will
  print, so the two can never silently disagree again.

- EV WAS PRINTED TWICE on the Themes stats line, v0.25.1 to v0.32.1. A
  coloured EV span already ended the line and the new one was added ahead of
  it without noticing.
- The Themes line now says "risk FROM SPOT", and on a scaled leg adds "note
  prints X% from entry". The screen is the RANKING view, so its risk is the
  spot-based denominator EV/risk actually uses and the one that puts every
  leg on a single footing; the note prints risk from the weighted entry,
  which is execution economics and what its caption promises. On an
  immediate leg they are identical, which is why the divergence only shows
  on a scaled leg — and why it went unnoticed until GLD and IBIT were both
  laddered.

- THE EXECUTION OVERRIDE WAS BROKEN, not mis-clicked (fixed in 0.31.1).
  setPref threw on every toggle because of the hzDays scope regression, so
  the button lit up and nothing re-planned underneath. Clicking immediate on
  a scaled leg now works: GLD entry 414.37 -> 396.64, IBIT 46.19 -> 43.18.
  A forced-immediate leg still cannot be forced back to scaled — proximity
  to the wall means there is no room to ladder — but scaled -> immediate is
  always the analyst's to override.
- THE NOTE PRINTED TWO DIFFERENT RISK FIGURES. The rail and Exhibit 4 read
  share.riskPct (measured from SPOT, the ranking figure) while the drafter
  was given plan.riskPct (measured from the WEIGHTED ENTRY) — so the 17 Sep
  note put 8.2% in the table against "3.6% of risk" in the Gold paragraph,
  and the tables contradicted their own caption, which promises risk from
  the weighted average execution.
  v0.30.0 moved draftContext onto the plan figure and did not move the
  RENDERING with it. Both now read plan.riskPct.
  The distinction to keep: plan.riskPct is execution economics and is
  PUBLISHED; share.riskPct is measured from spot so legs compare on one
  footing and is INTERNAL. On an immediate leg they converge, because the
  entry is spot — which is why this only showed up on a scaled leg.

- A THEME'S DIRECTION CAN BE FLIPPED (0.32.0), from the leg controls on the
  Themes step. The extractor reads direction from prose and prose can carry
  two arguments at once: on 17 Sep it returned a BEARISH long-Treasuries leg
  inside a note whose other three legs were bearish precisely because a
  credible hike removes the inflation premium — and that premium is most of
  what duration pays for. The same thesis that makes you bearish gold makes
  you bullish long bonds. A coherent alternative was in the prose (record
  hyperscaler and corporate supply competing for capital, a term-premium
  story), but it is a different thesis from the one the rest of the note
  rests on, and the note presented them as one.
  THE CORRELATION FLAG CAUGHT IT — "TLT at 0.13 … either diversifies the
  view or does not express it" — and there was no way to act on it short of
  re-extracting the source. Two outliers out of four looked like noise when
  I flagged it the day before; it was signal.
  A flip RE-RUNS the theme rather than patching it: direction sets the
  ladder's direction, which wall is entry and which is exit, the sign of the
  drift, and whether puts or calls are priced. Patching the ETF leg alone
  would leave option structures built for the opposite view. Selections for
  that theme are dropped, since they referenced the old structures.
  TLT on the same chain: bearish is immediate (wall 1.99% away) at 3.01%
  risk, EV 1.65%, P(stopped) 20.8%; bullish scales to the 79 put wall at
  3.90% risk, EV 1.81%, P(stopped) 11.4%.

- hzDays IS AT MODULE SCOPE (0.31.1), as horizonDays(h). It used to be a
  const inside buildMenu, so setPref — the settings-recompute that runs when
  execution or stop mode is changed on the Themes screen — could not see it.
  v0.28.0 added `horizonDays: hzDays` to setPref's scalePlan call and the
  reference THREW: six "hzDays is not defined" errors on 16 Sep, one per
  toggle, and the recompute silently failed each time.
  The throw exposed something older and quieter. setPref was ALREADY calling
  targets() and scoreShares() with no horizon at all, so they fell back to
  the 42-day default while everything else used 24 — changing a stop mode
  re-scored the leg over a different hold from the one it was built with.
  Both fixed: one definition, and the menu now retains its horizon so
  setPref re-plans on the hold the leg was built with.
- Theme grouping confirmed live: note.order.etf.grouped read
  ["TLT:immediate:0.709", "NCLD:immediate:0.699", "GLD:scaled:0.714",
  "IBIT:scaled:0.707"] — immediate first, score within each group, and the
  higher-scoring GLD correctly sits BELOW the immediate pair.
- The execution-paragraph valve works: 281.4mm -> dropped 104 words ->
  247.5mm, a four-theme note fitting with 27mm to spare.

- PAGE 1 DROPS THE EXECUTION PARAGRAPH BEFORE IT COMPLAINS (0.31.0). Four
  themes overflowed on 16 Sep — 281.8mm against a 275mm limit, over by 6.8mm
  — which is the four-theme case the geometry predicted.
  The execution strategy is the right release valve: it is pure CONVENTION,
  the same ladder mechanics and stop rule in every note, while each theme
  paragraph is specific to an idea the client is being asked to act on. The
  appendix on page 3 still carries the mechanics, so nothing is lost that a
  reader could not reconstruct. At ~90 words it is worth roughly 43mm, which
  takes that note to ~237mm with room to spare.
  Dropped AUTOMATICALLY, restored only on request or when a new draft
  arrives. Auto-restoring the moment the page fits would put the layout in a
  loop, dropping and restoring on every keystroke.
  execDropped is IN THE MEASURE EFFECT'S DEPS — without it the effect never
  re-runs after the drop and the banner keeps reporting an overflow that has
  already been solved.
  A screen-only notice says it happened, with a "put it back" control; the
  banner now reads "even with the execution strategy omitted" when the page
  is still over after dropping.
- Secondary scoring confirmed in production: SOXX/SOXQ/PSI, VOO/IVV/RSP and
  VGLT/EDV/ZROZ all scored, zero unscored.

- A TICKED SECONDARY IS NOW A REAL LEG (0.30.0). Chain analytics run on the
  primary only, so a secondary carried nothing but a ticker, a price and a
  fit score. Ticking one produced a leg with no plan, no target and no
  expectancy, which failed compose's `t.etf?.share` filter and vanished from
  the rail WHILE the drafter went on writing a paragraph about it from
  draftContext — the note described a position whose levels were not on the
  page. Swapping GLD for IAU lost the leg the same way.
  Each secondary now gets the shares-only treatment: its own bars, its own
  realised vol, a volatility-banded ladder and a flat stop, the same path a
  grade-X name takes. One bars call each, no chain call, marked noChain.
  compose also takes the VOLATILITY PANEL from the carried vehicle — printing
  the primary's walls under a secondary's ticker would be plainly wrong — and
  falls back to the primary with a logged warning if a secondary cannot be
  scored at all, rather than emitting a hollow leg.
  A chain call per secondary would give wall-anchored levels, but there are
  up to three per theme and they are alternatives, not selections. If one is
  ticked regularly, that argues for promoting it in the universe rather than
  for four chain calls a theme.

- THE IDEA LEDGER EXISTS (0.29.0). netlify/functions/ledger.mjs on Blobs,
  src/lib/ledger.js for the record shape, src/steps/LedgerPanel.jsx to read
  it back. INTERNAL — nothing here is published in a note.
  Written on PRINT, not on compose: a note is composed repeatedly while the
  prose is edited, so recording each compose would fill the history with
  drafts of one idea and make fill-rate and outcome statistics meaningless.
  Re-printing the same note REPLACES its row rather than adding a second.
  35 fields per leg, each present to settle a question that has come up in
  design and could not be answered: rungs and weighted entry for whether
  ladders FILL, stop and its provenance for whether price stalls at a wall,
  pStopped for whether the barrier model is CALIBRATED, expectancy against
  expectancyRaw and confidence for whether the chain shrink helps the
  ordering, and iv30/rv30/walls so an old note can be RE-SCORED under new
  code rather than only compared against itself.
  Export is one row per LEG, not per note, because replay asks what happened
  to a position.
  Two entry points as requested: beside the run log, and on the Source step.
  A ledger failure never blocks a print — it logs ledger.failed and returns.
  NOT YET BUILT: the replay itself. Nothing fetches bars for a stored leg and
  scores the outcome. That is the next piece, and it needs roughly a month of
  prints behind it before the answers mean anything.

- A LEG WITH NO WALL NOW SCALES (0.28.0). It used to be forced immediate,
  which had the logic backwards: a leg with resistance helping the entry got
  to ladder, while a leg with no structure at all was hurried in at market.
  Scaling needs a price BAND, not a wall, and without a wall nothing is
  forcing the position on today. The band is half a sigma over the hold,
  capped at 8%. GRID: band 2.97%, entry 1.86% better than spot, EV 1.73 ->
  1.90 and P(stopped) 26.4% -> 14.1%, because scaling into strength puts the
  stop further from spot. The analyst can still force immediate.
- THEME ORDER: immediate first, then by score. Safe only BECAUSE of the
  change above -- "immediate" now means one thing, that the wall is inside
  the 2% band, so the top of the note is legs whose entry has real
  resistance or support behind it. Before it, immediate-first would have
  promoted the legs with no structure at all; GRID led its 16 Sep note for
  exactly that reason.
- EV/RISK BELOW 0.25 DOES NOT CARRY (ordering.js MIN_EV_ON_RISK). A backstop,
  not a filter: on 16 Sep the weakest leg was 0.35 and the strongest 0.77, so
  nothing came close. Excluded legs are RETAINED on the note object as
  weakLegs with a reason and logged as etf.excluded.weak, never dropped
  silently.
- The DERIVATIVES panel follows the ETF sequence instead of ranking
  independently. An option is the same idea expressed differently -- the
  right tool when spot is not where you want to buy -- so the note reads
  theme by theme. Structures keep their economic order within a theme.
- DEFAULTS: execute "about a week", hold "3 to 4 weeks", and hzDays for
  "weeks" is 24 (was 28). The shorter horizon narrows the distribution ~8%,
  which lowers every expectancy, raises P(stopped) relative to the move, and
  leaves more option structures marked with life left rather than settled.
  Fixtures pass horizonDays explicitly so they isolate the code change from
  the default change.

- CHAIN QUALITY SHRINKS THE EDGE (0.27.0) — vol.js chainConfidence().
  Every view-conditional number is read off the chain, and on CIBR (91
  contracts with greeks across 3 expiries) those are estimates with wide
  error bars while SPY's (2,765 across 17) are measurements. The ranking
  treated them identically. Now EV is shrunk toward zero in proportion to
  how little the estimate rests on, so a precise 4.0 can outrank a
  speculative 5.4.
  Depth (contracts WITH GREEKS, log-scaled, full marks at 1,500) weighted
  0.75, expiries beyond 20 days weighted 0.25, floored at 0.65.
  Calibration: SPY/SMH/QQQ 1.00, IGV 0.858, GRID 0.772, CIBR 0.718,
  FXY 0.690. CIBR fixture: EV 4.59 -> 3.30, score 0.682 -> 0.659.
  Applied to BOTH scoring paths — exempting options would have reintroduced
  the apples-to-oranges problem the clocks fix removed. expectancyRaw and
  confidence are kept alongside so the effect stays legible.
  CONVEXITY USES THE RAW FIGURE on both sides: it measures payoff SHAPE, and
  shrinking only its numerator would make a thin chain look like a capped
  payoff — a different defect wearing the same number.
  The floor is a judgement, not a measurement, until the ledger can
  calibrate it.
- purity.* now LOGS when there is no pure reference. Thematic anchors have
  none because their purest fund IS a proxy ("power", "cyber"); only anchors
  with a physical underlying have one ("gold" -> GLD). Previously the
  absence of a log line was indistinguishable from a call that threw.

- PURITY SCALES THE DRIFT (0.26.0). mu = purity x DRIFT[conviction] x sd.
  Exhibit 1 already printed "GDX: indirect proxy (0.60) — carries its own
  beta" and the ranking then scored GDX as though a bearish gold view moved
  every dollar of it: stated in prose, absent from the score. Only the DRIFT
  is scaled -- the width is already right, because the vehicle's own implied
  vol carries the non-thesis beta as variance, so an impure proxy correctly
  gets the same noise and less signal.
  Effect on the fixture: GDX at 0.60 goes EV 5.28 -> 3.08, evOnRisk
  0.592 -> 0.345, score 0.711 -> 0.640, and pStopped RISES 22.3 -> 28.7
  because a weaker drift leaves more of the distribution behind the stop.
- PURITY IS MEASURED where a pure vehicle exists for the same anchor
  (correlation.js measuredPurity). The hand-set pur values were fine as
  tie-breakers at vehicle selection; as a multiplier on every expectancy
  they deserve evidence. Measured as r^2 against the pure vehicle -- the
  share of the proxy's variance the view explains -- NOT beta, which exceeds
  1 on a high-beta name and would lever the drift up. Falls back to the
  stated value under 20 overlapping sessions.
  On synthetic data it corrects in both directions: GDX 0.60 -> 0.67
  (validates), GDXJ 0.45 -> 0.61 (too harsh), WGMI 0.45 -> 0.12 (far too
  generous — mostly bitcoin beta, not gold).
  Costs one extra bars call, and only for an impure primary.
  Trailing beta is backward-looking and the forward number on an event note
  is usually higher, so the measure errs conservative.

- CORRELATION IS SIGNED BY DIRECTION (0.25.1) — it correlates the POSITIONS,
  not the underlyings. On 16 Sep a note carried a bearish SMH leg and a
  bullish QQQ leg; the two assets correlate at 0.90, so the first build
  reported a concentrated cluster that would "stop together" when they stop
  on opposite moves. Signing turns +0.87 into -0.87 and the same pair now
  reads as a hedge that REDUCES aggregate risk.
  Three states, not two: cluster (rho >= +0.60, one bet), hedge
  (rho <= -0.60, deliberate offset, reduces risk) and outlier
  (|rho| <= 0.25, does not respond to the catalyst). Lumping a hedge in with
  outliers would flag an intentional offset as a problem.
  Fixtures pin both directions of the same pair: same-direction-same-beta
  must read concentrated, opposite-directions-same-asset-beta must not.
- The Themes stats line shows RISK IN SIGMA and EV/risk. Retiring the
  structural target took rewardSigma with it, and the sigma read was the
  signal that told you whether a stop sat inside the noise -- 0.2 sigma and
  1.0 sigma are different trades at the same percentage. evOnRisk is what
  the composite ranks on and was not displayed at all.

- CORRELATION (0.25.0) — src/lib/correlation.js. Sizing warning plus the
  low-correlation outlier flag; THE RANKING IS UNTOUCHED, deliberately.
  Correlation between the legs of an event note is evidence the thesis is
  doing work, not redundancy: legs that did not move together would mean the
  catalyst does not drive them. Demoting a leg for being correlated would
  bury the second-best expression of the very view the note is making.
  Each leg's MEAN correlation to the others separates a cluster from an
  outlier; a single pairwise number cannot. Aggregate risk is the standard
  portfolio form sqrt(r'Rr), reported as independent vs correlated.
  Uses the 120 days of bars already fetched for the realised-vol read and
  previously discarded — closes only, retained on the theme.
  Rail panel sits above Liquidity Screen and is SILENT when there is nothing
  to warn about.
  Two faults in my first build, both found by running it rather than reading
  it: the concentration figure was largest + rho x (the rest), which can
  never exceed the sum, so a concentration WARNING printed as an apparent
  reduction (27.9% "rather than" 33%); and a two-leg note flagged both legs
  as outliers, since each is the other's only pair, printing the same
  sentence twice. Outlier detection now needs 3+ legs.
  Fixtures assert the invariant directly — a concentration warning must
  report MORE risk than the independent case. Reverting to the old formula
  flips warnsUpward false. 55 cases.
  Trailing correlation UNDERSTATES what matters: these are assets chosen
  because they respond to one catalyst, and realised correlation rises in
  stress. Treat the number as a floor.

- THE SHARES LEG IS SCORED BY THE STOPPED QUADRATURE (0.24.0). The
  two-point model is gone. Every landing point is counted at its
  mark-to-market, weighted by likelihood — the same integral the option
  structures are scored by — and the STOP IS PRICED AS A TOUCH via the
  Brownian-bridge hitting probability, exact under GBM, one exp per node.
  The structural target is RETIRED from the arithmetic; it remains in tgt
  and is displayed as structure, not as the trade's objective.
  RANKED FROM SPOT, executed on the ladder: score.riskPct is spot-to-stop;
  the note keeps the PLAN's entry-based riskPct because its caption promises
  risk from the weighted average execution. compose reads plan.riskPct now.
  Retired fields: pTarget, pStop, rewardPct, rr, rewardSigma (shares only —
  the options pr.rr is untouched). New: pStopped, rankedFrom. explain.js and
  the StepIdeas stats line updated; the stats line shows EV and P(stopped)
  instead of R:R and P(tgt).
  Effect across the 13 scoring fixtures: expectancies now match the design
  prototype exactly (ETHA 5.44, IBIT 5.30, SLV 4.66, GLD 4.04 — the target
  was always a CAP and GLD moves 12x); POP is finally differentiated (was a
  uniform 72.6 because it never saw the stop or the entry); pStopped is
  honest and brutal where it should be — NCLD's flat 5% stop on an 85-vol
  name reads 69.5%, and the 90-day low-conviction SLV case reads 71.1%,
  which is the correct price of holding a tight stop for three months.
  Bullish legs recover from the cap: TLT 0.17% -> 2.44% EV.
  Scores COMPRESS (0.61-0.86 across cases) because the honest spot-based
  risk denominator lowers evOnRisk while pStopped drags POP — the
  shares-versus-options tilt from 0.23.1 narrows accordingly.

- QC PASS (0.23.3), three repairs:
  clocksAgree was a TAUTOLOGY -- the harness re-derived min(horizon, expiry)
  with the same formula the code uses, so it could never fail.
  scoreEconomics now RETURNS valuedAtDays/lifeLeftDays and the harness reads
  them; a simulated regression to expiry-based valuation flips clocksAgree
  false with valuedAtDays jumping 28 -> 37.2. Observed, not assumed.
  CARRY IS CAPPED AT THE VALUATION WINDOW. A catalyst 49 days out on a
  28-day hold charged theta for all 49 -- days the position is not held.
  One clock applies to the carry as well as the payoff. Covered by
  GLD.long-put.catalyst-past-hold (50 cases now); reverting the cap flags
  carryDays 28 -> 48.
  Verified the clocks fix APPLIES IN PRODUCTION: StepIdeas passes
  horizonDays in ctx (line 103), so the app and the harness run the same
  clock. Also verified the levered rail panel's data path: compose reads
  primary.shareScore via its fallback, so stop and risk populate.

- The sanctioned-phrase list covers WALL-LESS legs too. v0.22.3 exempted
  "no room to scale" for the near-wall immediate case, but a leg with NO
  WALL AT ALL cannot say that honestly -- there is no wall -- and
  scalePlan's own reason for it reads "no wall to scale into", which the
  drafter echoes. GRID tripped the guard on 16 Sep for using the only
  honest phrasing available. SANCTIONED now covers "no wall to scale into",
  "nothing to scale into" and "without a wall to scale into", and draft rule
  7 gives the no-chain leg its own sentence instead of leaving the drafter
  to improvise around a wall that does not exist.
- INTERIM IMBALANCE, expected and temporary: after the clocks change the
  shares leg wins 3 of 4 head-to-heads against the best option on the same
  theme (SMH 0.713 v 0.587, CIBR 0.683 v 0.570, VXX 0.804 v 0.495; SPY is
  the exception at 0.719 v 0.722). That is NOT a finding about shares. The
  options side is now valued honestly at the hold horizon while the shares
  side is still on the two-point model with an un-stopped tail and no
  barrier. It should rebalance when the quadrature lands. Do not read
  anything into shares-versus-options rankings until it does.

- ONE CLOCK. scoreEconomics used to integrate to pr.T, the option's own
  expiry, while scoreShares integrated to horizonDays and the note promised
  a 4-to-6 week hold -- three periods, then compared on one composite. Both
  legs are now valued at the END OF THE HOLD: an option expiring inside the
  window is settled at expiry, one that outlives it is MARKED with its
  remaining life via priceStructure.valueAt(S, tLeft), using the existing
  bs() pricer at each leg's own implied vol.
  The literature settles the direction: hold-to-expiration returns carry
  expiration-specific biases, so option returns are constructed over a fixed
  calendar holding period (Broadie-Chernov-Johannes; Cao-Han-Tong-Zhan).
  Effect, isolated against a clean baseline: every leg outliving the hold
  scores LOWER, because intrinsic-at-expiry was crediting time the position
  will not be held for. GLD long put evOnRisk 1.032 -> 0.864, IBIT long put
  0.957 -> 0.807, IBIT put spread 0.680 -> 0.586. The near-expiry spread is
  unchanged -- it settles inside the window either way.
  Flat vol is assumed at the horizon. A large move would in practice move
  implied too; this errs toward understating a long option in a selloff.
- CARRY NOW DOUBLE-COUNTS AND SHOULD BE RETIRED. valueAt() already contains
  the decay from today to the horizon, and payoffAt() already contained all
  decay to expiry -- so charging theta again in the carry component taxes it
  twice. It is left in place because the weights are frozen pending
  measurement; removing it frees 0.13 and is a weights decision.
- The harness imports fixtures DYNAMICALLY, after freezing Date.now. A
  static import is hoisted and runs before any statement in the file, so
  fixtures read the real clock while pricing.js read the frozen one, and the
  gap grew by a day every day -- prTdays moved 9.2 -> 10.2 overnight.

- scoreEconomics NOW HAS FIXTURE COVERAGE (47 cases: 13 scoring, 5 econ, 3
  chain, 4 expiry, 15 voice, 7 skew). It had none, because it needs a priced
  chain rather than a summary object — so test/fixtures.mjs generates one,
  with Black-Scholes deltas and prices across a strike ladder, which is what
  buildLegs actually selects on.
  Expiries are RELATIVE (dayFrom(9), dayFrom(37)), not fixed dates.
  priceStructure measures time to expiry against Date.now(), so a calendar
  date would drift the whole snapshot by a day per day and fail the suite
  tomorrow for a reason unrelated to the code.
  The baseline records the CLOCKS problem rather than fixing it: an option
  is valued over its own life (9d or 37d) while the shares leg is valued
  over horizonDays (28), and clocksAgree is false on every case. The same
  put spread scores 0.724 on the near expiry and 0.656 on the far one —
  a difference driven by the valuation horizon, not by merit. Fixing the
  clocks should be read as a diff against these numbers.

- ivAtDelta INTERPOLATES ONLY -- it never extrapolates. It used to sort by
  closeness to the target delta and take the two nearest, which does not
  require them to STRADDLE it. On a sparse chain both land on one side, the
  denominator collapses and the weight leaves [0,1]: deltas of 0.30 and 0.31
  against a 0.25 target give w = -5, a five-fold projection of the vol
  difference. Both sides extrapolate independently and compound in
  c25 - p25 -- CIBR printed rr25 -20.58 on 15 Sep and -37.02 an hour later
  on 99 contracts, while SPY read -5.6 on 2,538 in the same run.
  That figure is not cosmetic: strategy.js switches structure on it at -3,
  and the Volatility footnote now explains to the client why it matters.
  Now it brackets the target and interpolates between the two sides; where
  only one side exists it returns that quote if within tolerance and never
  projects past it. Fixtures assert the invariant directly -- a reading may
  never fall outside the range of the quotes it was built from.
  FOURTH defect found in an area the harness did not cover, after walls,
  expiry ranking and the draft guards. 42 cases now.
- Chain truncation is resolved: every name on 15 Sep 21:00 reported
  truncated:false, SPY taking 11 pages inside the new 16-page dense cap.

- CHAIN TRUNCATION SILENTLY DROPPED THE HIGHEST STRIKES. The near slice
  capped at 9 pages x 250, and on 15 Sep both SPY and QQQ came back with
  exactly 2,250 contracts -- the cap, to the contract. Polygon returns
  strikes ASCENDING, so what gets dropped is the top of the range: QQQ had
  2,488 usable contracts and a NULL 25-delta risk reversal, because
  ivAtDelta could not find a 25-delta call that was never fetched, and its
  call wall of 720 was chosen from an incomplete set for the same reason.
  Fixed two ways. The near slice now starts at day 2 instead of day 0 --
  nothing consumes a sub-7-day expiry (walls read 7-45 dte, frontExp needs
  20+, rankExpiries floors at max(target, 2)) -- and DENSE_CHAIN names get
  16 pages instead of 9. Narrowing the strike window is NOT the lever: walls
  need the full window, and these names truncate because of daily expiries,
  not strike width. Costs up to 7 extra paginated calls per dense ticker.
  The truncation warning now names the consequence rather than just the
  page count.

- The 25dRR footnote says what the number DRIVES, not just which way the
  sign points. It used to read "Positive 25dRR = calls bid" in every note,
  while the same figure switches structure selection in strategy.js at hard
  thresholds: putSkew at <= -3 favours spreads and the put backspread,
  callSkew at >= +1 favours outright puts. A client reading the panel had no
  way to know the number was load-bearing.
  The closing clause reads the note's own legs, so it describes THIS note
  ("every leg here is bid for downside") rather than restating a general
  rule, and stays silent when the legs sit between the thresholds.

- A SHARES-ONLY NOTE PRINTS CLEANLY. Two defects surfaced on 15 Sep when a
  note carried two themes and no derivatives:
  The rail said "no tradable chain on the selected vehicles", which was
  FALSE — SMH priced a long put at 0.635 and a put spread at 0.55 and
  neither was ticked. "Nothing priced" and "nothing carried" are different
  statements and only the first is about the market. It now reads off
  `alternatives` and says "no derivatives carried — priced alternatives are
  in Exhibit 6" when structures existed.
  Exhibit 5 was the only derivatives exhibit without an optRows guard, so it
  printed a lone table of column headers over an empty body while 6 and 7
  correctly vanished. Guarded, and its dead empty-row fallback removed.
- analyzeChain can legitimately return NO walls. GRID on 15 Sep had 189
  usable contracts and neither wall, and the v0.17.2 degradation path caught
  it: plan.no.wall, flat 5% stop, sigma target off realised vol, scored
  0.689 / EV 2.06, carried. Strict wall filters make this outcome more
  common than the old overlapping windows did, and it is the right one — no
  wall is better than a collided wall.

- The page-1 overflow check no longer logs before the draft lands. An empty
  note always fits, so it was recording "page1.fits 214.2mm" on mount --
  which is the RAIL's height, not the prose column's -- and the real reading
  arrived nineteen seconds later at 275.6mm. Gated on prose being present.
  The overage is now reported in LINES as well as millimetres, with a word
  count to cut: 0.6mm is meaningless to act on, "about 1 line, cut ~9 words"
  is not. One body line at 8.9pt / 1.36 leading is 4.27mm.
  NOTE: do not trust hand-rolled geometry here. Two attempts to estimate
  page fill from characters-per-line have contradicted the measured values,
  the second by 89mm. The runtime measurement is the instrument.
- Three themes at 8.9pt now fills page 1 almost exactly: 275.6mm against a
  275mm limit on 14 Sep. The font bump took the sheet to its edge, so the
  word bands in draft rule 2 are the lever if this recurs, and a four-theme
  note will overflow substantially.

- checkImmediate ALLOWS the sanctioned phrase "no room to scale". Draft rule
  7 REQUIRES that construction on an immediate leg, and the LADDER pattern
  flags the word "scale" inside it -- so the drafter wrote exactly what the
  prompt demanded and the guard called it a violation on three consecutive
  runs. The template arrived in v0.20.0; the check predates it by five
  versions. Only that phrase is neutralised; every other ladder word still
  fires.
- The harness now covers the draft guards (35 cases: 13 scoring, 3 chain,
  4 expiry, 15 voice). Voice cases assert BOTH directions -- the house
  phrasing must pass and every real violation must still fire -- because a
  guard that stops firing is as broken as one that fires wrongly, and
  silence looks like success.
  This was the THIRD defect found in an area the harness did not cover, after
  walls and expiry ranking. Every one sat in code feeding the plan, the stop,
  the structure gate or the draft. Coverage has to lead the redesign, not
  follow it.

- rankExpiries GUARANTEES THE DEEPEST EXPIRY IS OFFERED. It used to build the
  candidate list in DATE order and slice to four, which defeated the "always
  keep the liquid fallback" line sitting directly above the slice. On 14 Sep
  that cost GLD its whole derivatives leg: the deepest expiry held 191,992
  contracts, sat NINTH by date, and was sliced away, so the gate tried four
  consecutive dailies carrying 10, 0, 1 and 5 contracts on the thinnest leg,
  blocked long_put and put_spread in turn, and a grade-A name with 1,847
  usable contracts printed shares-only.
  Now: take the nearest three that clear the floor, THEN add the deepest if
  it is not already among them. Floor raised 1,000 -> 4,000, though that is
  a weak signal either way — whole-expiry OI spread over a hundred strikes
  says nothing about any single leg, and per-leg OI remains the real gate
  downstream.
  Fixtures added (20 cases now: 13 scoring, 3 chain, 4 expiry). This is the
  SECOND defect found in a function the harness did not cover — walls were
  the first. Anything that feeds the plan, the stop, the target or the
  structure gate needs a case.

- WALLS ARE STRICTLY ON THEIR OWN SIDE OF SPOT: callWall > spot, putWall <
  spot. The old windows (0.98x / 1.02x) overlapped by 4% of spot, so a
  dominant strike near spot was eligible to be both -- GLD printed 400/400 at
  a spot of 392.19 on 14 Sep. The strict test removes the collision at source
  instead of stepping past it downstream; MIN_TARGET_TRAVEL in shares.js
  still handles a wall that is technically beyond spot but too close to use.
- LEVERED funds are now split. `selected` was computed in compose and never
  read, so ticking GLL did nothing and Exhibit 2 went on calling it "Not
  Recommended" while the analyst had chosen it. Carried funds get a
  "Levered ETF Expression" rail panel between ETF Expression and Derivatives
  Expression; Exhibit 2 lists only what was passed over and says so. A
  levered leg has no chain, so its stop is the underlying's level and its
  risk is that move at the stated multiple -- approximate by construction,
  and the panel says that too.
- The fixture harness now covers analyzeChain (16 cases, 3 of them chain).
  The wall change above reported "nothing moved" against the original 13,
  because those feed a finished `vol` object and never touch analyzeChain --
  a real blind spot in a rule that feeds the plan, the stop and the target.
  Reverting the filters now flags 2 cases with 13 field diffs.

- SCORING FIXTURES EXIST: `npm test` (13 cases), `npm run test:record` to
  re-baseline. They are GOLDEN-MASTER, not assertions of correctness --
  several recorded values are known to be wrong. The harness exists so that
  when the redesign moves a number, the movement is listed and has to be
  justified, rather than a regression hiding inside an improvement. Pure
  functions only, no network, about a second to run.
  Coverage includes every published leg from the 8 and 9 Sep notes plus the
  cases that have bitten: colliding walls, a breached entry wall, grade X
  with no chain and 23 sessions of history, a target inside the noise, and
  proximity-forced immediate execution.
  It also covers BULLISH, which eleven consecutive bearish notes have never
  exercised in production -- including the mirror of the silver case.
  Verified to detect change: moving MIN_TARGET_TRAVEL from 1% to 2% flagged
  3 cases with 12 field-level diffs.

- THE SAME STEPPING RULE NOW GOVERNS BOTH WALLS. v0.20.1 applied it to the
  exit wall only; the entry wall has the identical defect arriving from the
  other side, and it bit on the same leg. SLV's call wall printed at 60 with
  spot at 60.18 -- price was already THROUGH the resistance, so the ladder
  had nowhere to run and the stop sat 1% above a level that had just failed,
  0.7% from spot on a name that moves 12% in a month.
  usableWall() is now one function serving both: a wall must lie at least
  MIN_TARGET_TRAVEL beyond spot in the direction it serves, and must not be
  the strike already doing the other job. entryWall() steps up on a bearish
  leg, exitWall() steps down, both logged with why.
  SLV entry wall 60 -> 63, stop 60.60 -> 63.63; IBIT and GLD untouched.
- That makes a VOLATILITY FLOOR on the stop unnecessary. Stepping to the next
  real wall lands in the same place the 0.5-sigma floor did -- SLV touch
  probability 74% -> 37% against the floor's 35% -- but derives the level
  from market structure rather than an arbitrary sigma constant. If no wall
  qualifies, that is information about the trade, not a number to manufacture.

- THE EXIT WALL CAN BE DEGENERATE, and analyzeChain's two selectors make it
  likely rather than rare: callWall takes strikes >= 0.98x spot, putWall
  takes strikes <= 1.02x spot, so the windows OVERLAP by 4% of spot and any
  dominant strike near spot is eligible to be both. SLV printed 60/60 that
  way, which put the bearish target 0.3% from spot and scored a 44.5%-vol
  name at an expectancy of 0.04 -- with its own implied range at 51 to 69.
  analyzeChain now keeps the ranked ladder (callWalls/putWalls, not just the
  maximum) and exitWall() steps past a wall that is the same strike as the
  entry wall or inside MIN_TARGET_TRAVEL (1%) of spot, taking the next one
  genuinely beyond spot and falling back to the one-sigma target if none
  qualifies. SLV 60 -> 57, EV 0.04 -> 2.8; GLD at 1.1% is untouched.
  Logged as calc/target.wall.stepped with the strike skipped and why.
  This governs the TARGET, which is never published. The walls printed in
  the note are the raw top-OI strikes and did not change.
  Open question: 1% is flat, and in vol terms it is not the same test for
  every name -- GLD's 1.1% is 0.15 sigma while ETHA's 15.6% is 1.02 sigma.
  A 0.25-sigma floor would also step GLD, whose target is 1.1% away and
  which scores 0.29.

- THE VIEW IS STATED, THE TRADE IS PROPOSED -- two sentences, two tenses.
  Rule 1 is no longer "conditional throughout". The view sentence is
  indicative and flat, "We are bearish on IBIT.", its own sentence with no
  numbers in it; everything after it stays conditional. The principle that
  replaced it is the same one, sharpened: the desk gives a view and proposes
  how to express it, rather than reporting a position it holds.
  Every theme paragraph opens the same two sentences: view, then execution.
  SALES on a bearish leg, PURCHASES on a bullish one. The immediate case is
  "The wall leaves no room to scale, so look to sell at current levels."
- checkThemeOpening() enforces the shape, because both halves fail silently
  and neither failure looks like an error: a paragraph headed "We are
  bullish on IBIT" under a bearish theme reads perfectly well and is a
  complete inversion, and "scale purchases" on a bearish leg is the same
  inversion arriving one sentence later. It checks direction against the
  theme and ticker against the leg.
  VOICE_CHECKS.declarative no longer bans bearish|bullish -- that phrasing
  is now REQUIRED. It still bans reporting a position ("we are short GLD")
  and first-person advice ("we recommend").

- DIRECTION, NOT POSITION. The view is stated as bearish or bullish, never
  short or long: "we would be bearish GLD". The note carries a view the
  client expresses; it does not put on a trade. The conditional is unchanged
  -- rule 1 still bans "we are", and its check was extended to cover
  bearish|bullish, because once "bearish" is the house word for the view,
  "we are bearish" becomes the natural drift and rule 1 would quietly stop
  being enforced.
  VOICE_CHECKS.position is anchored on "we would" so it cannot touch "the
  short strike on the 16 put wall" or "a naked short leg" -- those are leg
  mechanics, not a statement of the view, and a blunt ban on the word would
  have broken the option prose.

- The page-1 disclosure block is REMOVED at the analyst's request; his
  Closing Prints do not carry one. What it held was a POINTER -- the
  conflict-of-interest line plus "see the Important Disclosures Appendix
  starting on PAGE 3". The appendix is untouched and still ships on page 3,
  so this removed the cover reference to the disclosures, not the
  disclosures. Whether that reference is required is a COMPLIANCE question
  and was not answered here.
  The sign-off drops from bottom 34mm to 20mm, giving the columns 14mm back
  (~3 lines at 8.9pt). PAGE1_LIMIT_MM in NoteView must stay in step with
  .analyst in note.css; the restore instructions are in the JSX comment
  where the block used to be.
- The EXECUTION paragraph states the convention, not the itinerary: five
  price-triggered executions at equal intervals from current levels to the
  wall weighted 10/15/20/25/30, the stop a close 1% beyond that wall, option
  legs off the current quote. It names no tickers and no prices -- the theme
  paragraphs have already given every leg its numbers, and repeating them
  walks the reader through the same figures twice. Band 80-130 -> 70-110
  words. checkExecutionGeneric() counts tickers from the draft context, so
  it cannot fire on an ordinary capitalised word.

- Note fonts are one step (+0.5pt) larger throughout EXCEPT the page-1
  disclaimer (.disc) and the whole disclosures appendix (.appx*), which stay
  where they were. Body is 8.4 -> 8.9pt, so the same prose takes about 6%
  more vertical space.
  That matters because page 1 is a FIXED sheet: the analyst block (bottom
  34mm), the disclaimer and the footer are absolutely positioned, so the two
  columns above them do not push anything down -- they grow over the top of
  it, and the overlap only shows up in the PDF. NoteView now measures the
  column against the space actually available and warns on screen, with the
  overage in mm, before the analyst prints. The warning is display:none in
  @media print: a note about the page must never appear on the page.
  If a note trips it regularly, the lever is the word bands in draft rule 2,
  not the font size.
  It also LOGS -- page1.fits / page1.overflow with usedMm, limitMm and
  overMm. The banner alone left the run log unable to say whether a session
  overflowed, which is the same blindness that made the PDF invocation
  failure take three sessions to find. Logged on change only, because a
  ResizeObserver fires on every keystroke.

- rv30 needs 31 bars, and a fund that launched five weeks ago has 23 -- so
  the strict 30-day number is null for exactly the vehicles the shares-only
  fallback exists to rescue. NCLD produced a plan and then scored null,
  because targets() had no volatility to build a sigma target from, and
  dropped out of the ETF table a SECOND time. realisedVolAvailable() takes
  the longest window the history supports (floor 10 sessions) and reports
  which, so the note names it rather than implying a 30-day figure. It is
  deliberately NOT a loosening of realisedVol: that function's 30-day number
  is compared against IV30 in the structure notes, and quietly returning a
  22-day figure there would make the two incomparable.
  shares.only.<ticker> now logs bars, rv, rvWindow, and says outright when a
  leg will not reach the ETF table.

- WHY A LEG IS SINGLE LIVES IN ONE PLACE: plan.reason, written by scalePlan,
  which is the only thing that knows whether it was proximity to the wall or
  the absence of a chain. StepIdeas used to rebuild the proximity sentence in
  its tooltip, and the first wall-less plan crashed the whole step --
  distToWallPct is null with no wall, and null.toFixed throws inside a render
  map, so the entire Themes view went blank. The stop-mode toggle also had to
  learn about it: with no chain, "wall +1%" is not a choice the analyst has,
  so it is disabled and flat shows as auto.

- GRADE X BLOCKS THE OPTIONS, NOT THE TRADE. The key has always said "no
  usable chain -- shares only", but the shares leg was built INSIDE the
  `if (liq !== "X")` gate, so plan, tgt and shareScore were all skipped, the
  leg failed the `t.etf?.share` filter in etfOrder, and the vehicle vanished
  from the ETF table. NCLD won its theme on fit 0.656, was ticked, and did
  not appear in the note. With no chain there are no walls and no implied
  vol, so scalePlan returns an immediate plan with the flat 5% stop, targets
  falls back to a one-sigma move off realised vol, and scoreShares accepts
  rv30 in place of iv30. The leg carries noWall/volFrom so the note says the
  levels are realised rather than implied, marks them with a dagger in
  Exhibit 4, and names the vehicle absent from the Exhibit 3 map.
- CONTRA reaches the DRAFTER too, not just the extractor. Without it the
  drafter received correctly faded bearish themes and wrote them up as
  ordinary bearish views, never engaging with the document -- which is the
  whole point of a contra note. CONTRA_DRAFT requires the summary to state
  the case being faded before disputing it, each theme paragraph to engage
  its own counterpoint (the evidence sentence is the claim being faded, not
  support), and the load-bearing absolutes to be pressed rather than
  restated. No straw man: state the other side at its strongest first.
- Round numbers stay round in the PROSE. fmt() drops trailing zeros, so a
  600 strike prints as $600 rather than $600.00. The exhibit tables keep
  fixed decimals -- a column of numbers should align on the decimal point.

- NEOCLOUD is its own anchor: NCLD (pur 0.95), with WGMI, BKCH and DTCR
  carrying the anchor at 0.45/0.35/0.35 so they appear as considered-and-
  rejected in Exhibit 1 rather than vanishing. NCLD carries "ai" as a TAG
  but NOT as an anchor -- anchored on ai it outranked AIQ 0.689 to 0.603 on
  purity, so a plain "bullish AI" theme would have expressed through a $56M
  neocloud fund instead of the mega-cap vehicle. Purity is relative to the
  theme; NCLD is only pure with respect to the operators.
  The liq grades on all four are PRIORS, not probes. NCLD launched
  6 August 2026 at roughly $56M and its chain may come back X from the live
  gate, in which case the theme is shares-only -- the correct outcome.

- CONTRA is a source-level toggle, not a post-hoc flip. Reversing a finished
  theme leaves its evidence sentence arguing against its own direction --
  the exact incoherence the direction rules exist to prevent -- and it would
  pass every guard, because each field is individually well-formed. So the
  CONTRA block is APPENDED to the themes prompt, never substituted: reading
  the document correctly is a precondition for fading it, and an inverted
  reading produces an inverted trade.
  A contra theme is never "stated". The document does not assert the view
  being taken against it. The prompt says so (C3) and enforce() holds it in
  code, logging contra.basis.corrected when the model gets it wrong. The
  evidence sentence is relabelled "the claim being faded" with a red rule,
  because presenting it as evidence would read as the document supporting a
  trade it argues against. The block reaches themes and thesis only -- never
  the draft, the proofreader or the transcriber.

- A PDF CANNOT travel in the background function's invocation payload, and
  this cost three sessions of misdiagnosis. Background functions are invoked
  asynchronously and that invoke's body limit is far below the 6 MB a
  synchronous function accepts; a 1 MB PDF is 1.37 MB once base64'd into
  JSON, so Netlify rejected the invoke, the function never ran, the blob was
  never written, and the client polled "pending" until it gave up. It looked
  like a slow model. It was a rejected HTTP request.
  The bytes now go to pdf-stash, an ordinary synchronous function, as raw
  bytes -- no client-side base64, a third less over the wire, no FileReader.
  The job receives a key: 1,397,675 bytes of payload became 153. The stash
  is cleared in a finally, whether the read succeeded or not.
- thinkLong CHECKS THE INVOCATION RESPONSE. It used to discard it and log
  "queued" regardless, which is why a rejected invoke and an accepted one
  were indistinguishable. A background function answers 202; anything else
  throws immediately with the status and body.
- Transcription runs on Sonnet, not Opus. It is the one task with no
  reasoning in it -- copy the words out, in order, changing nothing -- and
  Opus spent over four minutes on a 1 MB news-article PDF without returning.
  Every PDF page reaches the model as an image as well as text, so a printed
  web page is many image-heavy pages. One line in MODELS to revert.
- A stuck job used to be a black box: job.queued followed by silence looked
  the same whether the background function never started or started and ran
  long. pollJob now logs every status transition once (pending -> running ->
  done) and puts lastStatus on both the timeout error and the log line, so
  the next stuck run says which of the two it was. "pending" means the blob
  has no document and the function has not reached its first write;
  "running" means the model has the request.
- A client timeout is not a job failure. The background function runs to 15
  minutes and nothing deletes the blob, so the answer is usually there
  shortly after the UI gives up. The jobId travels on the error and the
  banner carries a Check again button -- inside the banner, not below the
  textarea, where the first version of it went unnoticed. The banner reads
  "Still reading", not "Extraction failed", when the job is alive.
- composeNote re-runs only on what it computes from. Everything the analyst
  types -- title, subtitle, both windows, sector line, prose -- is
  passthrough, assembled into meta AFTER the orderings and the economics,
  and is now laid over a memoised model rather than sitting in its
  dependency list. 0.15.2 fixed the prose half and left the settings half,
  so a keystroke in the subtitle still re-ran both orderings and the theme
  mapping: one run logged 38 recomposes in 33 seconds of typing. The
  fallbacks live once, in analystMeta().
- Draft latency is climbing: 4,358 output tokens and 54s on v0.15.0, 11,548
  and 120s on v0.16.0, for prose the same length either way. The extra is
  thinking, and the draft prompt got more prescriptive in between. The poll
  deadline went 3 min -> 4 min and the timeout error now carries the jobId,
  since the job keeps running and the blob holds the answer -- only the
  client gives up. Worth watching; if it keeps growing the prompt is the
  place to look, not the deadline.
- PROOFREAD is a step, because native spellcheck cannot guard a printed
  document. Chrome marks a misspelling only while its field is focused and
  never paints the mark on the printed page, so "Draaaining" went through a
  subtitle input that had spellCheck set and printed clean. The spellCheck
  attributes stay -- they help while typing -- but the guard is the button.
  It returns FINDINGS, never prose: prose in a JSON string is what broke the
  first live draft at character 3,084, and keeping the model away from the
  sentences also stops it rewriting a directional claim or rounding a number
  on the way past. Findings are verified client-side against the section
  they name, character for character, and dropped if they do not match --
  a suggestion that cannot be applied safely is not shown. House words
  (realised and its forms) and all-capital tickers are blocked in code as
  well as in the prompt, because one click would otherwise apply them.
  Nothing changes until replace is clicked; keep dismisses.
- No last sale reaches the prose, on either execution mode. A scaled leg
  reads "scaling from current levels to 48.00 targeting a weighted average
  execution of 46.96"; an immediate leg reads "at current levels". The first
  rung is not a commitment and the tape has moved past it by the time the
  note is read; what IS committed is the far end of the band and the
  weighted average the ladder is built to achieve. Entry improvement went
  with it -- a percentage against a stale price that says nothing the
  weighted average does not. It survives in the internal explainer, which is
  where an audit figure belongs.
- House wording: "stop-loss", not "stop", checked by VOICE_CHECKS.stopword
  on /stops? at/. The walls and implied range get their own sentence rather
  than trailing off the stop with "with".
- VOICE_CHECKS.objective had to be narrowed. "Targeting" is a price
  objective everywhere except on the weighted average execution, which is a
  level the ladder is built to achieve rather than one the trade predicts,
  so the check carries a negative lookahead for that one construction. It
  still fires on "targeting 380" and "our target of".
- Editable fields carry spellCheck: the five note settings inputs, the two
  source textareas, and the contentEditable prose body. No lang is forced --
  pinning en-US would squiggle "realised" and offer to correct it, against
  the house rule. Replacements come from the browser's own context menu.
- Execution mode is RESOLVED, not just preferred. scalePlan forces immediate
  when the last sale sits inside NEAR_WALL (2%) of the wall being faded --
  the call wall on a bearish leg, the put wall on a bullish one -- because
  there is no room left to ladder. That rule always existed but fired
  invisibly: the toggle showed the analyst's stored preference, so it read
  "scaled" while the plan underneath was immediate and nothing on screen
  said why. The toggle now shows what the leg will actually do, marks it
  "immediate · auto" with an amber outline when proximity forced it, states
  the distance and the wall in the plan row, and logs calc/execution.auto.
  immediate with spot, wall and distance. Clicking "scaled" does not
  override it, and the tooltip says so.
- An IMMEDIATE leg enters at "current levels" and carries no entry price.
  draftContext used to send scaleFrom/scaleTo/targetExecution/improvement
  regardless of mode, and the model quoted them exactly as rule 6 tells it
  to: "short IBIT immediately at 45.23, the ladder spanning 45.23 to 48.00
  with entry improvement of 0.0" -- a ladder on a position that has none.
  Those fields are now withheld when the leg is immediate, the entry field
  reads "current levels", and draft rule 7 states both modes. The last sale
  is the wrong number to print in any case: it is stale by the time the note
  is read and no ladder makes it a commitment. Exhibit 3 no longer draws a
  band or an average marker for an immediate leg, Exhibit 4 shows "current
  levels" in place of the last sale, and checkImmediate() flags ladder words
  in an immediate theme's paragraph, or in any summary/execution sentence
  naming that ticker. It needs the draft context, not just the paragraph,
  because "scale" is correct language on a scaled leg.
- PDF upload is live. A PDF is NOT handed to the extractor as a document
  block, which is the obvious implementation and the wrong one: enforce()
  finds quoted spans by scanning the source text the client sent, so with
  no source text the quoted-evidence rejection returns an empty list and
  passes everything. It fails open and logs nothing. Instead the file goes
  up as base64 to a "transcribe" task, comes back as plain text, and lands
  in the textarea; extraction then runs on that text unchanged, with the
  guard armed and with the analyst able to read what the model read.
  Transcription is verbatim by instruction, quotation marks especially --
  a lost pair converts material the author is rebutting into material the
  author is asserting. The run log records the surviving quote-mark count.
  Ceiling is 4 MB: Netlify caps a function request at 6 MB and base64 adds
  a third. A scan with no text layer fails with that stated as the reason.
- Step 5 (Note) is live: compose from state, draft on a button, edit
  in place, print to PDF via the browser. The Python mock renderer is
  retired -- every number it hardcoded is now in state.
- Steps 3 (structure override) and 4 (scenarios) are not built; the tabs
  are disabled. Themes continues straight to Note.
- explain.js produces a standalone internal HTML audit: the ordering with
  gaps and tie-band decisions, then per expression the raw inputs, the
  normalised component scores, the weights and the contributions, plus what
  was rejected and why. The client note states no criterion; this is where
  the criterion is written down, including the known biases and the fact
  that every threshold is hand-set and unvalidated.
- The printed filename is MMDDYYYY-TICKER-Tactical Note. Browsers name the
  PDF from document.title, so it is set for the print and restored after.
- Each exhibit is wrapped in .exhblk with break-inside: avoid, so a title,
  its table and its source line travel together and a table never splits
  mid-row. A four-structure note previously pushed the last option leg to
  a fresh sheet under a duplicated header.
- print-color-adjust: exact is set on the note and everything inside it.
  Browsers strip background colour when printing by default, so the blue
  masthead band and every navy table header came out white.
- The note carries NO price objective, in tables or in prose. Targets
  anchor the reader, and the structural target is not always coherent:
  when the put wall sits above the last sale on a bearish trade the draft
  wrote "targeting 60 at +0.3%" -- a target in the wrong direction. The
  implied 1-sigma range conveys scale without nominating a level, and a
  voice check rejects "targeting" and "objective".
- Print CSS hides chrome BY NAME. The earlier rule hid every non-.noteprint
  child of .app, but .noteprint sits inside .main -- so .main was hidden and
  the note went with it. The exported PDF was blank.
- .wm absolute placement is scoped to .mast. Unscoped, the appendix
  wordmark positioned against .page and printed on top of the footer.
- State updates in StepNote are all functional. accept-all called accept()
  in a loop, every iteration reading the same snapshot, so only the last
  section stuck.
- No price objective appears in the note. Targets invite anchoring; the
  implied 1-sigma range is shown instead, labelled as the market's measure
  of a normal move rather than an objective.
- Diagnostics are wrapped and never assume a payload shape. parsed.themes
  is an ARRAY for extraction and an OBJECT for a draft; a log line that
  called .map on it discarded a complete, correctly-parsed note.
- Token budgets cover THINKING blocks, not just visible output. Two live
  drafts burned all 5,000 tokens reasoning and were cut off before a
  single text block was emitted -- the failure presented as a parse error
  when nothing had been written. think-background now logs the content
  block types and warns when no text came back at all.
- The Note step drafts automatically on arrival, then each section is
  edited in place and accepted individually. Editing an accepted section
  reopens it. Accept controls never print.
- The draft returns delimited sections (### SUMMARY / ### THEME: x /
  ### EXECUTION), never JSON. English prose contains quotation marks and
  apostrophes; the first live draft failed at character 3,084 on an
  unescaped quote inside a JSON string. Sections cannot break that way.
- The draft prompt enforces five voice rules mechanically (conditional
  voice, ETF first, no ranking language, no attribution, numbers as
  given). Violations are returned and shown above the note.
- Theme extraction runs as a BACKGROUND function: Opus takes 25-40s on a
  full Closing Print and Netlify kills synchronous functions at 26s.
  think-background.mjs writes to the "think-jobs" blob store; the client
  polls think-status.mjs. Prompts live in _prompts.mjs so the sync and
  background paths cannot drift.
- CSS avoids flex `gap` for anything destined for print: PDF engines and
  older WebKit ignore it and the row collapses into one run-on string.
  Use margins instead.
- PDF export: use points/mm, never px. Print CSS must not carry pixel
  dimensions or the output will not scale correctly at A4.
- Model: claude-opus-5 for every task, set in MODELS at the top of
  think.mjs, and stamped on each note via the run log.
- Calendar structures display the front expiry only; the back leg is
  chosen in the structure step.
- IV rank is not yet available -- it needs stored daily history. The
  matrix currently reasons from VRP, skew and term structure only.
- v0.2: asset class is a ranking boost, not a filter (a debasement idea
  must surface crypto and rates alongside metals); persistent intent bar
  with editable catalyst date; manual ticker add for anything listed;
  screen results cached so navigating back does not re-run the API.
- Scenario analysis needs 20y history; the current plan clamps at ~5y.
- ETF Global endpoints return 403 until the Fund Flows add-on is bought.
- Root `index.html` is now the Vite entry. The old dashboard content
  lives only at `public/legacy.html`.
