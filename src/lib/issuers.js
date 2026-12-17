/* NO COMPANY AS A THEME (0.44.6).
   The note expresses views through funds only (0.44.2), so a theme's subject
   is the sector or market the fund tracks — never an issuer. On 16 Dec the
   theme step returned "Nvidia" and it printed in the header, both exhibits
   and the paragraph lead, which made a fund note read as single-stock
   commentary. The prompt now forbids it; this is the check that it held.

   ISSUER lists the names most likely to turn up in this desk's material.
   It cannot be complete, so anything ending in a corporate suffix counts
   too. A hit is replaced by the label of the theme's anchor (the fund's
   sector), or, with no anchor, left and flagged for the analyst. */

export const ISSUER = new RegExp("\\b(" + [
  "nvidia", "apple", "microsoft", "alphabet", "google", "amazon", "meta", "facebook", "tesla",
  "broadcom", "amd", "advanced micro devices", "intel", "tsmc", "taiwan semiconductor", "qualcomm",
  "micron", "arm holdings", "asml", "oracle", "salesforce", "palantir", "netflix", "coreweave",
  "nebius", "supermicro", "super micro", "dell", "openai", "anthropic", "xai", "berkshire",
  "jpmorgan", "goldman", "morgan stanley", "exxon", "chevron", "eli lilly", "novo nordisk",
  "unitedhealth", "walmart", "costco", "boeing", "samsung", "sk hynix", "alibaba", "tencent",
  "byd", "softbank", "constellation energy", "vistra", "crowdstrike", "palo alto networks",
].map(s => s.replace(/ /g, "\\s+")).join("|") + ")\\b"
  + "|\\b(inc|corp|corporation|ltd|plc|holdings|co\\.)\\.?$", "i");

export const ANCHOR_LABEL = {
  sp500: "US Equities", nasdaq: "Nasdaq-100", smallcap: "US Small Caps", dow: "Dow Industrials",
  equalweight: "Equal-Weight US Equities", midcap: "US Mid Caps", value: "US Value", growth: "US Growth",
  momentum: "Momentum", lowvol: "Low Volatility", financials: "Financials", banks: "Banks",
  tech: "Technology", semis: "Semiconductors", energy: "Energy", healthcare: "Health Care",
  biotech: "Biotechnology", industrials: "Industrials", defense: "Aerospace & Defense",
  staples: "Consumer Staples", discretionary: "Consumer Discretionary", retail: "Retail",
  utilities: "Utilities", materials: "Materials", reits: "Real Estate", media: "Communication Services",
  mining: "Metals & Mining", airlines: "Airlines", longbond: "Long-Dated Treasuries",
  treasuries: "US Treasuries", tips: "TIPS", "ig-credit": "Investment-Grade Credit",
  "hy-credit": "High-Yield Credit", "em-debt": "EM Debt", loans: "Leveraged Loans", muni: "Municipals",
  "core-bond": "Core Bonds", gold: "Gold", silver: "Silver", miners: "Gold Miners", copper: "Copper",
  oil: "Crude Oil", natgas: "Natural Gas", commodity: "Commodities", uranium: "Uranium",
  "developed-intl": "Developed International Equities", "em-equity": "EM Equities", china: "China Equities",
  japan: "Japan Equities", brazil: "Brazil Equities", india: "India Equities", dollar: "US Dollar",
  euro: "Euro", yen: "Yen", vix: "Volatility", bitcoin: "Bitcoin", crypto: "Crypto", ethereum: "Ether",
  software: "Software", cyber: "Cybersecurity", ai: "AI Infrastructure", neocloud: "Neoclouds",
  power: "AI Power Generation",
};

/* Returns the replacement subject, or null when the subject names no issuer. */
export function issuerFreeSubject(subject, anchorTag) {
  const s = String(subject || "");
  if (!ISSUER.test(s)) return null;
  return ANCHOR_LABEL[anchorTag] || "";        // "" = issuer found, no label to swap in
}
