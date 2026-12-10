function abortError() {
  const error = new Error("The request was cancelled.");
  error.name = "AbortError";
  return error;
}

export async function readBoundedRequestBody(request, maximumBytes, signal) {
  const declaredLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > maximumBytes) return null;

  const reader = request.body?.getReader();
  if (!reader) return "";
  const chunks = [];
  let totalBytes = 0;
  const cancelReader = () => { void reader.cancel().catch(() => {}); };
  if (signal?.aborted) throw abortError();
  signal?.addEventListener("abort", cancelReader, { once: true });

  try {
    while (true) {
      if (signal?.aborted) throw abortError();
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maximumBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } finally {
    signal?.removeEventListener("abort", cancelReader);
    reader.releaseLock();
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}
