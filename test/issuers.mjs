/* 0.44.6: no company as a theme. "Nvidia" printed as a theme on 16 Dec. */
import { issuerFreeSubject } from "../src/lib/issuers.js";
import { enforce } from "../netlify/functions/_prompts.mjs";
const CASES = [
  ["Nvidia", "semis", "Semiconductors"],
  ["NVIDIA Corp", "semis", "Semiconductors"],
  ["Meta Platforms", "media", "Communication Services"],
  ["Tesla", null, ""],
  ["Semiconductors", "semis", null],
  ["Metals & Mining", "mining", null],
  ["AI Infrastructure", "ai", null],
  ["Gold", "gold", null],
  ["Neoclouds", "neocloud", null],
];
let bad = 0;
for (const [subj, anchor, want] of CASES) {
  const got = issuerFreeSubject(subj, anchor);
  const ok = got === want; if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} issuer · ${subj} → ${got === null ? "(kept)" : got === "" ? "(flagged)" : got}`);
}
const parsed = { themes: [{ id: "t1", subject: "Nvidia", direction: "bearish", anchorTag: "semis", tags: ["semis"], conviction: "medium", basis: "stated", evidence: "" }] };
enforce(parsed, { vocab: ["semis"], anchors: ["semis"], sourceText: "" });
const ok = parsed.themes[0].subject === "Semiconductors"; if (!ok) bad++;
console.log(`${ok ? "ok  " : "FAIL"} enforce renames Nvidia → ${parsed.themes[0].subject}`);
if (bad) { console.log(`${bad} issuer check(s) failed`); process.exit(1); }
