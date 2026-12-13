export type SpeakingRateLimitWindow = { startedAtMs: number; count: number };

export type SpeakingRateLimitDecision = {
  allowed: boolean;
  retryAfterSeconds: number;
  remaining: number;
};

/** Small, deterministic sliding-window bucket used for early Speaking admission. */
export const consumeSpeakingRateLimit = (
  windows: Map<string, SpeakingRateLimitWindow>,
  key: string,
  limit: number,
  windowMs: number,
  nowMs = Date.now()
): SpeakingRateLimitDecision => {
  const safeLimit = Math.max(1, Math.floor(limit));
  const safeWindowMs = Math.max(1_000, Math.floor(windowMs));
  const current = windows.get(key);
  if (!current || nowMs - current.startedAtMs >= safeWindowMs) {
    windows.set(key, { startedAtMs: nowMs, count: 1 });
    return { allowed: true, retryAfterSeconds: 0, remaining: safeLimit - 1 };
  }
  if (current.count >= safeLimit) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((safeWindowMs - Math.max(0, nowMs - current.startedAtMs)) / 1_000)),
      remaining: 0
    };
  }
  current.count += 1;
  return { allowed: true, retryAfterSeconds: 0, remaining: safeLimit - current.count };
};

// Keep the original 16 × 4 MiB memory ceiling while admitting a classroom
// of smaller recordings. Streamed uploads can reserve bytes as they arrive.
export class SpeakingUploadBudget {
  private count = 0;
  private bytes = 0;
  private rejected = 0;
  private peakBytes = 0;
  private peakCount = 0;

  constructor(private readonly maxCount: number, private readonly maxRecordingBytes: number) {}

  reserve(contentLength: number, encoded: boolean) {
    let size = !encoded && Number.isSafeInteger(contentLength) && contentLength >= 0
      ? contentLength : this.maxRecordingBytes;
    if (size > this.maxRecordingBytes || this.count >= this.maxCount || this.bytes + size > 16 * this.maxRecordingBytes) {
      this.rejected++;
      return undefined;
    }
    this.count++;
    this.bytes += size;
    this.peakCount = Math.max(this.peakCount, this.count);
    this.peakBytes = Math.max(this.peakBytes, this.bytes);
    let held = true;
    return {
      grow: (additional: number) => {
        if (!held || !Number.isSafeInteger(additional) || additional < 0 ||
            size + additional > this.maxRecordingBytes || this.bytes + additional > 16 * this.maxRecordingBytes) {
          this.rejected++;
          return false;
        }
        size += additional;
        this.bytes += additional;
        this.peakBytes = Math.max(this.peakBytes, this.bytes);
        return true;
      },
      release: () => {
        if (!held) return;
        held = false;
        this.count--;
        this.bytes -= size;
      }
    };
  }

  snapshot() {
    return { count: this.count, bytes: this.bytes, maxCount: this.maxCount, maxBytes: 16 * this.maxRecordingBytes,
      peakCount: this.peakCount, peakBytes: this.peakBytes, rejected: this.rejected };
  }
}
