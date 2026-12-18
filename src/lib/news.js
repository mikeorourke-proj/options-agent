/* 0.46.10 — the publication behind a news link, so a blank Publication field
   still gets cited by name. Matched on the registered domain. */
const OUTLETS = [
  ["ft.com", "Financial Times"],
  ["wsj.com", "The Wall Street Journal"],
  ["bloomberg.com", "Bloomberg"],
  ["reuters.com", "Reuters"],
  ["nytimes.com", "The New York Times"],
  ["washingtonpost.com", "The Washington Post"],
  ["economist.com", "The Economist"],
  ["barrons.com", "Barron's"],
  ["marketwatch.com", "MarketWatch"],
  ["cnbc.com", "CNBC"],
  ["theinformation.com", "The Information"],
  ["axios.com", "Axios"],
  ["businessinsider.com", "Business Insider"],
  ["fortune.com", "Fortune"],
  ["forbes.com", "Forbes"],
  ["semafor.com", "Semafor"],
  ["politico.com", "Politico"],
  ["apnews.com", "The Associated Press"],
  ["nikkei.com", "Nikkei Asia"],
  ["scmp.com", "South China Morning Post"],
  ["theguardian.com", "The Guardian"],
  ["digitimes.com", "DigiTimes"],
];

export function publicationFromUrl(url) {
  let host = "";
  try { host = new URL(String(url || "").trim()).hostname.toLowerCase(); } catch { return ""; }
  const hit = OUTLETS.find(([d]) => host === d || host.endsWith("." + d));
  return hit ? hit[1] : "";
}

/* The name as it should be linked in the text: "The Wall Street Journal" is
   written "The Wall Street Journal" or "the Wall Street Journal"; the link
   goes on the name without its article so both match. */
export function linkName(pub) {
  return String(pub || "").replace(/^the\s+/i, "").trim();
}
