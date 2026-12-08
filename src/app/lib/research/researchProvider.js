const TAVILY_URL = "https://api.tavily.com/search";

function safeSourceUrl(value) {
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) ? url.toString() : null;
  } catch {
    return null;
  }
}

export function normalizeResearchResults(results, retrievedAt = new Date().toISOString()) {
  if (!Array.isArray(results)) return [];
  return results.slice(0, 6).flatMap((result) => {
    const url = safeSourceUrl(result?.url);
    if (!url) return [];
    const title = typeof result.title === "string" ? result.title.trim().slice(0, 300) : "";
    const snippet = typeof result.content === "string" ? result.content.trim().slice(0, 1200) : "";
    if (!title || !snippet) return [];
    let publisher;
    try { publisher = new URL(url).hostname.replace(/^www\./, ""); } catch { publisher = null; }
    return [{
      title,
      url,
      publisher,
      snippet,
      retrievedAt,
      ...(typeof result.published_date === "string" && result.published_date.trim()
        ? { publishedDate: result.published_date.slice(0, 80) }
        : {}),
      sourceType: "published web source; not independently verified",
      priceStatus: "No verified market rate established",
    }];
  });
}

export async function searchResearchProvider(query, { apiKey, fetchImpl = fetch, signal } = {}) {
  if (!apiKey) throw new Error("research-provider-not-configured");
  const response = await fetchImpl(TAVILY_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      query,
      max_results: 6,
      search_depth: "basic",
      include_answer: false,
      include_raw_content: false,
    }),
    signal,
    cache: "no-store",
  });
  if (!response.ok) {
    const error = new Error("research-provider-request-failed");
    error.status = response.status;
    throw error;
  }
  const data = await response.json();
  return normalizeResearchResults(data.results);
}
