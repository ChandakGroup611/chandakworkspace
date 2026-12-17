/**
 * Resilient fetch wrapper for server-side / middleware Supabase and Microsoft Graph requests.
 *
 * Prevents Node/Undici `UND_ERR_SOCKET: other side closed` failures caused by stale
 * pooled TLS keep-alive sockets against Cloudflare (`*.supabase.co`) or corporate
 * firewalls by closing idle sockets (`Connection: close`), bounding each attempt with
 * a timeout, and retrying transient pre-response transport drops cleanly.
 */

const DEFAULT_ATTEMPT_TIMEOUT_MS = 10_000;
const MAX_ATTEMPTS = 3;
const BACKOFF_MS = [150, 450];

const TRANSIENT_ERROR_CODES = new Set([
  "UND_ERR_SOCKET",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
  "ECONNRESET",
  "ECONNREFUSED",
  "ECONNABORTED",
  "EPIPE",
  "ETIMEDOUT",
  "ENOTFOUND",
  "EAI_AGAIN",
]);

function isTransientNetworkError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { name?: string; message?: string; code?: string; cause?: unknown };
  if (e.name === "TimeoutError") return true;
  const code = e.code ? String(e.code) : "";
  if (TRANSIENT_ERROR_CODES.has(code)) return true;
  const msg = String(e.message || "").toLowerCase();
  if (
    msg.includes("fetch failed") ||
    msg.includes("other side closed") ||
    msg.includes("socket") ||
    msg.includes("timed out") ||
    msg.includes("econnreset")
  ) {
    return true;
  }
  return e.cause ? isTransientNetworkError(e.cause) : false;
}

function createAttemptSignal(
  callerSignal: AbortSignal | null | undefined,
  timeoutMs: number
): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    try {
      const timeoutErr = new Error(`Request timed out after ${timeoutMs}ms`);
      timeoutErr.name = "TimeoutError";
      controller.abort(timeoutErr);
    } catch {
      controller.abort();
    }
  }, timeoutMs);

  const onCallerAbort = () => {
    controller.abort(callerSignal?.reason);
  };
  if (callerSignal) {
    if (callerSignal.aborted) {
      controller.abort(callerSignal.reason);
    } else {
      callerSignal.addEventListener("abort", onCallerAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      callerSignal?.removeEventListener("abort", onCallerAbort);
    },
  };
}

export async function resilientFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
  options?: { timeoutMs?: number; maxAttempts?: number }
): Promise<Response> {
  const timeoutMs = options?.timeoutMs ?? DEFAULT_ATTEMPT_TIMEOUT_MS;
  const maxAttempts = options?.maxAttempts ?? MAX_ATTEMPTS;
  const method = (init?.method || (input instanceof Request ? input.method : "GET")).toUpperCase();
  const isSafeRetryHttp = method === "GET" || method === "HEAD";

  let lastError: unknown = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (init?.signal?.aborted) {
      throw init.signal.reason || new DOMException("Aborted", "AbortError");
    }

    const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
    try {
      if (!headers.has("connection")) {
        headers.set("connection", "close");
      }
    } catch {
      // Ignore in strict Fetch runtimes where Connection header is immutable.
    }

    const { signal, cleanup } = createAttemptSignal(init?.signal, timeoutMs);
    try {
      const res = await fetch(input, {
        ...init,
        headers,
        cache: "no-store",
        signal,
      });

      if (isSafeRetryHttp && (res.status === 502 || res.status === 503 || res.status === 504) && attempt < maxAttempts) {
        try {
          await res.body?.cancel();
        } catch {}
        await new Promise((r) => setTimeout(r, BACKOFF_MS[attempt - 1] ?? 400));
        continue;
      }

      return res;
    } catch (err) {
      lastError = err;
      if (init?.signal?.aborted || attempt >= maxAttempts || !isTransientNetworkError(err)) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, BACKOFF_MS[attempt - 1] ?? 400));
    } finally {
      cleanup();
    }
  }

  throw lastError instanceof Error ? lastError : new Error("Network request failed after retries");
}
