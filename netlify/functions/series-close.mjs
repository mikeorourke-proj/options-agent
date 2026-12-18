/* ═══════════════════════════════════════════════════════════════════
   series-close.mjs — the daily after-the-close trigger (0.46.6).

   "If put or call volumes are double the 20-day average that is an
   outsized move worth mentioning." Polygon's options snapshot gives each
   contract's volume for the current session only, so the 20-day average
   has to be built from our own record. A note is not run every day for
   every fund, and an intraday run records a partial day, so this job
   records a FULL day for every grade A and B fund after each close.

   Scheduled functions stop at 30 seconds; forty-odd chains take longer.
   This only starts the background function, which has fifteen minutes.
   Schedule is UTC: 21:35 is 4:35 pm New York in winter, 5:35 pm in summer
   — after the close either way. Weekdays only; on a market holiday the
   snapshot is the prior session and the row is skipped as a repeat.
   ═══════════════════════════════════════════════════════════════════ */
export default async () => {
  const base = process.env.URL || process.env.DEPLOY_PRIME_URL || "https://0ptions-agent.netlify.app";
  const res = await fetch(`${base}/.netlify/functions/series-close-background`, { method: "POST" });
  return new Response(JSON.stringify({ started: res.status }), { headers: { "Content-Type": "application/json" } });
};
export const config = { schedule: "35 21 * * 1-5" };
