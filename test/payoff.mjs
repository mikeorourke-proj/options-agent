/* 0.44.4: max gain is "uncapped" only for a payoff still rising above the
   scan — a net-long call. A put spread is flat at its maximum below the
   lower strike and printed "uncapped" on screen until 0.44.4; a long put's
   maximum is the strike less the premium, at zero. Figures per share. */
import { priceStructure } from "../src/lib/pricing.js";
const c = (k, type, px) => ({ details: { strike_price: k, contract_type: type }, last_trade: { price: px }, day: { close: px },
  open_interest: 1000, greeks: { delta: -0.3, theta: 0 }, implied_volatility: 0.5 });
const L = (k, type, px, qty) => ({ c: c(k, type, px), k, type, qty });
const CASES = [
  ["long put",    [L(435, "put", 20.33, 1)],                            "414.67"],
  ["put spread",  [L(435, "put", 20.33, 1), L(400, "put", 7.98, -1)],   "22.65"],
  ["backspread",  [L(425, "put", 12.5, -1), L(400, "put", 4.8, 2)],     "377.90"],
  ["long call",   [L(435, "call", 20, 1)],                              "uncapped"],
  ["call spread", [L(435, "call", 20, 1), L(470, "call", 8, -1)],       "23.00"],
];
let bad = 0;
for (const [name, legs, want] of CASES) {
  const p = priceStructure(legs, 432.01, "2026-12-31");
  const got = p.uncapped ? "uncapped" : (p.maxGain / 100).toFixed(2);
  const ok = got === want && Boolean(p.gainUnbounded) === (want === "uncapped");
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} max gain · ${name}: ${got}${ok ? "" : ` (want ${want})`}`);
}
if (bad) { console.log(`${bad} payoff check(s) failed`); process.exit(1); }
