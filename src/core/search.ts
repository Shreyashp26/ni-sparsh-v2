export type Site = "google" | "youtube" | "wikipedia" | "maps" | "amazon";

const BASE: Record<Site, string> = {
  google: "https://www.google.com/search?q=",
  youtube: "https://www.youtube.com/results?search_query=",
  wikipedia: "https://en.wikipedia.org/w/index.php?search=",
  maps: "https://www.google.com/maps/search/",
  amazon: "https://www.amazon.com/s?k=",
};

export function searchUrl(query: string, site: Site = "google"): string {
  return BASE[site] + encodeURIComponent(query.slice(0, 300));
}

/**
 * A short written answer from free sources, or null. Tries the DuckDuckGo instant-answer service first,
 * then Wikipedia. No account and no key. Any failure returns null; the browser search still opens.
 */
export async function quickAnswer(query: string, fetchImpl: typeof fetch = fetch): Promise<string | null> {
  const q = query.trim().slice(0, 200);
  if (!q) return null;
  try {
    const r = await fetchImpl(`https://api.duckduckgo.com/?q=${encodeURIComponent(q)}&format=json&no_html=1&skip_disambig=1`, { signal: AbortSignal.timeout(4000) });
    if (r.ok) {
      const d = (await r.json()) as { AbstractText?: string; Answer?: string };
      const t = (typeof d.Answer === "string" && d.Answer) || d.AbstractText;
      if (t) return firstSentences(t, 2);
    }
  } catch { /* try the next source */ }
  try {
    const r = await fetchImpl(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(q.replace(/\s+/g, "_"))}`, { signal: AbortSignal.timeout(4000), headers: { accept: "application/json" } });
    if (r.ok) {
      const d = (await r.json()) as { extract?: string; type?: string };
      if (d.extract && d.type !== "disambiguation") return firstSentences(d.extract, 2);
    }
  } catch { /* no answer */ }
  return null;
}

function firstSentences(s: string, n: number): string {
  // Split after . ! ? only when a capital letter follows, so "3.7 million" stays in one piece.
  const parts = s.replace(/\s+/g, " ").trim().split(/(?<=[.!?])\s+(?=[A-Z"'])/);
  return parts.slice(0, n).join(" ").slice(0, 400);
}
