import { createHash } from "node:crypto";

const WINDOW_MINUTE_MS = 60 * 1000;
const WINDOW_DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_LIMITS = {
  gemini: { perMinute: 20, perDay: 300 },
  tavily: { perMinute: 10, perDay: 100 },
};

function configuredLimit(value, fallback) {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0
    ? Math.min(parsed, 1000)
    : fallback;
}

export function getAiUsageLimits(provider, env = process.env) {
  const defaults = DEFAULT_LIMITS[provider];
  if (!defaults) throw new Error("unsupported-ai-provider");
  const prefix = provider.toUpperCase();
  return {
    perMinute: configuredLimit(env[`AI_${prefix}_PER_MINUTE_LIMIT`], defaults.perMinute),
    perDay: configuredLimit(env[`AI_${prefix}_PER_DAY_LIMIT`], defaults.perDay),
  };
}

export async function reserveAiUsage({
  db,
  uid,
  provider,
  now = Date.now(),
  limits = getAiUsageLimits(provider),
} = {}) {
  if (!db || typeof db.runTransaction !== "function" || typeof db.collection !== "function" ||
      typeof uid !== "string" || !uid || !DEFAULT_LIMITS[provider] ||
      !Number.isFinite(now) || !Number.isSafeInteger(limits?.perMinute) ||
      !Number.isSafeInteger(limits?.perDay) || limits.perMinute < 1 || limits.perDay < 1) {
    throw new Error("ai-usage-control-unavailable");
  }

  const userHash = createHash("sha256").update(uid).digest("hex");
  const reference = db.collection("aiUsageWindows").doc(`${provider}-${userHash}`);
  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(reference);
    const stored = snapshot.exists ? snapshot.data()?.timestamps : [];
    const recent = (Array.isArray(stored) ? stored : [])
      .filter((timestamp) => Number.isSafeInteger(timestamp) && timestamp > now - WINDOW_DAY_MS)
      .sort((left, right) => left - right);
    const minuteWindow = recent.filter((timestamp) => timestamp > now - WINDOW_MINUTE_MS);
    const retryDelays = [];

    if (minuteWindow.length >= limits.perMinute) {
      retryDelays.push(Math.ceil((minuteWindow[0] + WINDOW_MINUTE_MS - now) / 1000));
    }
    if (recent.length >= limits.perDay) {
      retryDelays.push(Math.ceil((recent[0] + WINDOW_DAY_MS - now) / 1000));
    }
    if (retryDelays.length) {
      return { allowed: false, retryAfterSeconds: Math.max(1, ...retryDelays) };
    }

    transaction.set(reference, {
      provider,
      userHash,
      timestamps: [...recent, now],
      updatedAt: new Date(now),
    });
    return { allowed: true };
  });
}
