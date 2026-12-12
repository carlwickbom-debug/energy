export function assertAllowedHttpsUrl(
  rawUrl: string,
  allowedHostname: string,
  allowedPathPrefix: string,
): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("Invalid provider URL");
  }

  if (
    parsed.protocol !== "https:" ||
    parsed.hostname !== allowedHostname ||
    parsed.username !== "" ||
    parsed.password !== "" ||
    parsed.port !== "" ||
    parsed.hash !== "" ||
    !parsed.pathname.startsWith(allowedPathPrefix)
  ) {
    throw new Error("Provider URL blocked by outbound allowlist policy");
  }

  return parsed;
}

export type FetchImplementation = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export interface GuardedFetchOptions {
  providerLabel: string;
  maxBytes: number;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export async function fetchWithGuards(
  fetchImpl: FetchImplementation,
  url: string,
  { providerLabel, maxBytes, timeoutMs = 8_000, signal }: GuardedFetchOptions,
): Promise<string> {
  const timeoutController = new AbortController();
  const timeoutId = setTimeout(() => timeoutController.abort(), timeoutMs);

  let combinedSignal: AbortSignal = timeoutController.signal;
  const cleanupAbort = () => timeoutController.abort();
  if (signal) {
    if (typeof AbortSignal.any === "function") {
      combinedSignal = AbortSignal.any([signal, timeoutController.signal]);
    } else {
      if (signal.aborted) {
        timeoutController.abort();
      } else {
        signal.addEventListener("abort", cleanupAbort, { once: true });
      }
    }
  }

  try {
    let response: Response;
    const executeFetch = async () => {
      try {
        return await fetchImpl(url, {
          signal: combinedSignal,
          headers: {
            Accept: "application/json",
            "User-Agent": "NordicBalticEnergyIntelligence/1.0",
          },
          redirect: "error",
          cache: "no-store",
        });
      } catch {
        throw new Error(`${providerLabel} request failed`);
      }
    };

    response = await executeFetch();

    if ((response.status === 429 || response.status === 502 || response.status === 503) && !combinedSignal.aborted) {
      await new Promise<void>((resolve) => setTimeout(resolve, 350));
      if (!combinedSignal.aborted) {
        response = await executeFetch();
      }
    }

    if (!response.ok) {
      throw new Error(`${providerLabel} returned ${response.status}`);
    }

    const declaredLength = response.headers.get("content-length");
    if (declaredLength !== null) {
      const parsedLength = Number(declaredLength);
      if (!Number.isFinite(parsedLength) || parsedLength < 0 || parsedLength > maxBytes) {
        throw new Error(`${providerLabel} response too large`);
      }
    }

    if (response.body) {
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let totalBytes = 0;

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            totalBytes += value.byteLength;
            if (totalBytes > maxBytes) {
              await reader.cancel().catch(() => undefined);
              throw new Error(`${providerLabel} response too large`);
            }
            chunks.push(value);
          }
        }
      } finally {
        reader.releaseLock();
      }

      const merged = new Uint8Array(totalBytes);
      let offset = 0;
      for (const chunk of chunks) {
        merged.set(chunk, offset);
        offset += chunk.byteLength;
      }
      return new TextDecoder().decode(merged);
    }

    const text = await response.text();
    const byteLength = new TextEncoder().encode(text).byteLength;
    if (byteLength > maxBytes) {
      throw new Error(`${providerLabel} response too large`);
    }
    return text;
  } finally {
    clearTimeout(timeoutId);
    if (signal) {
      signal.removeEventListener("abort", cleanupAbort);
    }
  }
}
