import { X509Certificate, verify as verifySignature } from "node:crypto";

const CERT_URL = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
let certificateCache = { expiresAt: 0, certificates: null };

function decodeSegment(segment) {
  return JSON.parse(Buffer.from(segment, "base64url").toString("utf8"));
}

async function getCertificates(fetchImpl = fetch, now = Date.now(), signal) {
  if (certificateCache.certificates && certificateCache.expiresAt > now) {
    return certificateCache.certificates;
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  const abortRequest = () => controller.abort();
  if (signal?.aborted) controller.abort();
  else signal?.addEventListener("abort", abortRequest, { once: true });
  let response;
  try {
    response = await fetchImpl(CERT_URL, { cache: "no-store", signal: controller.signal });
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", abortRequest);
  }
  if (!response.ok) throw new Error("Firebase token certificates unavailable");
  const certificates = await response.json();
  const maxAge = Number(response.headers.get("cache-control")?.match(/max-age=(\d+)/i)?.[1] || 0);
  certificateCache = {
    certificates,
    expiresAt: now + Math.min(Math.max(maxAge, 60), 3600) * 1000,
  };
  return certificates;
}

export async function verifyFirebaseIdToken(token, {
  projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  fetchImpl = fetch,
  now = Date.now(),
  signal,
} = {}) {
  if (typeof token !== "string" || token.length > 8192 || !projectId) return null;
  const segments = token.split(".");
  if (segments.length !== 3) return null;
  try {
    const header = decodeSegment(segments[0]);
    const claims = decodeSegment(segments[1]);
    if (header.alg !== "RS256" || typeof header.kid !== "string") return null;
    if (claims.aud !== projectId || claims.iss !== `https://securetoken.google.com/${projectId}`) return null;
    const seconds = Math.floor(now / 1000);
    if (!Number.isFinite(claims.exp) || claims.exp <= seconds ||
        !Number.isFinite(claims.iat) || claims.iat > seconds + 300 ||
        !Number.isFinite(claims.auth_time) || claims.auth_time > seconds + 300 ||
        typeof claims.sub !== "string" || claims.sub.length === 0 || claims.sub.length > 128) return null;
    const certificates = await getCertificates(fetchImpl, now, signal);
    const certificate = certificates[header.kid];
    if (!certificate) return null;
    const publicKey = new X509Certificate(certificate).publicKey;
    const verified = verifySignature(
      "RSA-SHA256",
      Buffer.from(`${segments[0]}.${segments[1]}`),
      publicKey,
      Buffer.from(segments[2], "base64url")
    );
    return verified ? { uid: claims.sub, authTime: claims.auth_time } : null;
  } catch {
    return null;
  }
}

export function clearFirebaseCertificateCacheForTests() {
  certificateCache = { expiresAt: 0, certificates: null };
}
