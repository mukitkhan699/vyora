import assert from 'node:assert/strict';

// Trustworthy, server-side timing for message delivery stages. All timestamps
// are monotonic process timestamps (milliseconds since the process started)
// captured on the same machine, so durations between stages are comparable.
// Cross-machine wall-clock subtraction is intentionally not supported here.
export interface MessageStageEntry {
  eventId?: string;
  clientId?: string;
  conversationId?: string;
  senderId?: string;
  stage: MessageStage;
  startMs: number;
  endMs: number;
  durationMs: number;
  ok: boolean;
  error?: string;
}

export type MessageStage =
  | 'httpRequestReceived'
  | 'transactionStarted'
  | 'transactionCommitted'
  | 'outboxEnqueued'
  | 'outboxClaimed'
  | 'publicationStarted'
  | 'publicationCompleted'
  | 'publicationFailed';

export const MessageStages: Record<MessageStage, MessageStage> = {
  httpRequestReceived: 'httpRequestReceived',
  transactionStarted: 'transactionStarted',
  transactionCommitted: 'transactionCommitted',
  outboxEnqueued: 'outboxEnqueued',
  outboxClaimed: 'outboxClaimed',
  publicationStarted: 'publicationStarted',
  publicationCompleted: 'publicationCompleted',
  publicationFailed: 'publicationFailed',
};

const MAX_ENTRIES = 5000;
const entries: MessageStageEntry[] = [];
let ringHead = 0;

function hrtimeMs(): number {
  return Number(process.hrtime.bigint() / 1_000_000n);
}

function truncate(value: unknown, max = 200): string | undefined {
  if (value === undefined || value === null) return undefined;
  const text = String(value);
  return text.length > max ? text.slice(0, max) : text;
}

export function recordMessageStage(entry: {
  eventId?: string;
  clientId?: string;
  conversationId?: string;
  senderId?: string;
  stage: MessageStage;
  startMs?: number;
  endMs?: number;
  ok?: boolean;
  error?: unknown;
}): void {
  const now = hrtimeMs();
  const start = typeof entry.startMs === 'number' ? entry.startMs : now;
  const end = typeof entry.endMs === 'number' ? entry.endMs : now;
  const recorded: MessageStageEntry = {
    eventId: entry.eventId,
    clientId: entry.clientId,
    conversationId: entry.conversationId,
    senderId: entry.senderId,
    stage: entry.stage,
    startMs: Math.max(0, start),
    endMs: Math.max(0, end),
    durationMs: Math.max(0, end - start),
    ok: entry.ok ?? true,
    error: truncate(entry.error),
  };

  // Bounded ring buffer: never grow an unbounded in-memory timing map.
  if (entries.length < MAX_ENTRIES) {
    entries.push(recorded);
  } else {
    entries[ringHead] = recorded;
    ringHead = (ringHead + 1) % MAX_ENTRIES;
  }
}

export function getMessageStageEntries(stage?: MessageStage): MessageStageEntry[] {
  const filtered = stage
    ? entries.filter((entry) => entry.stage === stage)
    : entries;
  return filtered.slice();
}

export function getMessageStageDurations(stage: MessageStage): number[] {
  return entries
    .filter((entry) => entry.stage === stage)
    .map((entry) => entry.durationMs);
}

export function getMessageStagePercentiles(
  stage: MessageStage,
  percentiles: number[] = [50, 95, 99],
): Record<number, number> {
  const durations = getMessageStageDurations(stage).sort((a, b) => a - b);
  const result: Record<number, number> = {};
  for (const p of percentiles) {
    assert.ok(p > 0 && p <= 100, `Percentile must be between 0 and 100, got ${p}`);
    if (durations.length === 0) {
      result[p] = 0;
      continue;
    }
    // Nearest-rank percentile.
    const rank = Math.ceil((p / 100) * durations.length);
    const index = Math.max(0, Math.min(durations.length - 1, rank - 1));
    result[p] = durations[index];
  }
  return result;
}

export function getMessageTimingCount(): number {
  return entries.length;
}

export function clearMessageTimings(): void {
  entries.length = 0;
  ringHead = 0;
}

export { hrtimeMs as monotonicNowMs };
