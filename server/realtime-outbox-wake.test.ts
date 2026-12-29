import { describe, test, mock } from 'node:test';
import assert from 'node:assert/strict';
import type { PoolClient, QueryResult, QueryResultRow } from 'pg';
import { RealtimeOutboxDispatcher } from './realtime-outbox.ts';
import { clearMessageTimings, getMessageStageEntries } from './lib/messaging/server-message-timing.ts';

function result<Row extends QueryResultRow>(rows: QueryResultRow[]): QueryResult<Row> {
  return {
    command: 'UPDATE',
    rowCount: rows.length,
    oid: 0,
    fields: [],
    rows: rows as Row[],
  };
}

interface StoredEvent {
  id: string;
  event_type: string;
  conversation_id: string | null;
  payload: Record<string, unknown>;
  created_at: number;
  published_at: number | null;
  attempt_count: number;
  next_attempt_at: number;
  claimed_at: number | null;
  lease_expires_at: number | null;
  lease_token: string | null;
  last_error: string | null;
  dead_lettered_at: number | null;
}

interface Fixture {
  dispatcher: RealtimeOutboxDispatcher;
  createDispatcher: () => RealtimeOutboxDispatcher;
  events: StoredEvent[];
  published: Array<{ eventId?: string; recipientIds: string[] }>;
  logs: Array<Record<string, unknown>>;
  statements: string[];
  setNow: (value: number) => void;
  setPublishFailure: (value: boolean) => void;
  setFailPublishedUpdate: (value: boolean) => void;
}

function createEvent(overrides: Record<string, unknown> = {}): StoredEvent {
  const event: StoredEvent = {
    id: '00000000-0000-4000-8000-000000000001',
    event_type: 'conversation.message',
    conversation_id: 'conversation-1',
    payload: {
      messageId: 'message-1',
      senderId: 'user-a',
      recipientIds: ['user-a', 'user-b'],
      recipientMemberships: [
        { userId: 'user-a', epoch: '00000000-0000-4000-8000-000000000001' },
        { userId: 'user-b', epoch: '00000000-0000-4000-8000-000000000001' },
      ],
    },
    created_at: 1,
    published_at: null,
    attempt_count: 0,
    next_attempt_at: 1,
    claimed_at: null,
    lease_expires_at: null,
    lease_token: null,
    last_error: null,
    dead_lettered_at: null,
    ...overrides,
  };
  return event;
}

function createFixture(initial: StoredEvent[] = []): Fixture {
  const events = initial.map((event) => ({ ...event }));
  let now = 100_000;
  const published: Fixture['published'] = [];
  const logs: Fixture['logs'] = [];
  const statements: string[] = [];
  let publishFailure = false;
  let failPublishedUpdate = false;
  let lastClaimed: Array<{
    id: string;
    event_type: string;
    conversation_id: string | null;
    created_at: number;
    payload: Record<string, unknown>;
    attempt_count: number;
    lease_token: string | null;
  }> | undefined;

  const execute = async (sql: string, values: unknown[] = []): Promise<QueryResultRow[]> => {
    const normalized = sql.replace(/\s+/g, ' ').trim();
    statements.push(normalized);

    if (normalized.startsWith('SELECT id FROM zunari_conversations_v2')) {
      return [{ id: values[0] }];
    }

    if (normalized.startsWith('WITH candidates AS')) {
      assert.match(normalized, /FOR UPDATE SKIP LOCKED/);
      const requestedNow = Number(values[0]);
      const limit = Number(values[1]);
      const lease = Number(values[2]);
      const token = String(values[3]);
      const eligible = events
        .filter((event) =>
          event.published_at === null &&
          event.dead_lettered_at === null &&
          event.next_attempt_at <= requestedNow &&
          (event.lease_expires_at === null || event.lease_expires_at <= requestedNow),
        )
        .sort((a, b) => a.next_attempt_at - b.next_attempt_at || a.created_at - b.created_at)
        .slice(0, limit);
      for (const event of eligible) {
        event.claimed_at = requestedNow;
        event.lease_expires_at = requestedNow + lease;
        event.lease_token = token;
        event.attempt_count += 1;
      }
      const rows = eligible.map((event) => ({
        id: event.id,
        event_type: event.event_type,
        conversation_id: event.conversation_id,
        created_at: event.created_at,
        payload: event.payload,
        attempt_count: event.attempt_count,
        lease_token: event.lease_token,
      }));
      lastClaimed = rows;
      return rows;
    }

    if (normalized.startsWith('SELECT user_id, membership_epoch FROM zunari_conversation_participants')) {
      const [, candidateIds] = values as [string, string[]];
      const activeIds = candidateIds.filter((candidateId) => candidateId === 'user-a' || candidateId === 'user-b');
      return activeIds.map((user_id) => ({
        user_id,
        membership_epoch: '00000000-0000-4000-8000-000000000001',
      }));
    }

    if (
      normalized.startsWith('UPDATE zunari_realtime_event_outbox') &&
      normalized.includes('SET claimed_at')
    ) {
      const rows = lastClaimed ?? [];
      lastClaimed = undefined;
      return rows;
    }

    if (normalized.startsWith('UPDATE zunari_realtime_event_outbox') && normalized.includes('SET lease_expires_at')) {
      const [leaseStart, leaseMs, eventId, leaseToken] = values;
      const event = events.find((entry) => entry.id === eventId && entry.lease_token === leaseToken);
      if (!event || event.published_at !== null || event.lease_expires_at === null ||
          event.lease_expires_at <= Number(leaseStart)) return [];
      event.lease_expires_at = Number(leaseStart) + Number(leaseMs);
      return [{ id: event.id }];
    }

    if (normalized.startsWith('UPDATE zunari_realtime_event_outbox') && normalized.includes('SET dead_lettered_at')) {
      const [retiredAt, , eventId, leaseToken] = values;
      const event = events.find((entry) =>
        entry.id === eventId && entry.lease_token === leaseToken && entry.published_at === null &&
        entry.dead_lettered_at === null && entry.lease_expires_at !== null &&
        entry.lease_expires_at > Number(retiredAt),
      );
      if (!event) return [];
      event.dead_lettered_at = Number(retiredAt);
      event.last_error = 'simulated';
      event.claimed_at = null;
      event.lease_expires_at = null;
      event.lease_token = null;
      return [{ id: event.id }];
    }

    if (normalized.startsWith('UPDATE zunari_realtime_event_outbox') && normalized.includes('SET published_at')) {
      if (failPublishedUpdate) throw new Error('simulated mark-published crash');
      const [, eventId, leaseToken] = values;
      const event = events.find((entry) => entry.id === eventId && entry.lease_token === leaseToken);
      if (!event || event.published_at !== null) return [];
      event.published_at = Number(values[0]);
      event.claimed_at = null;
      event.lease_expires_at = null;
      event.lease_token = null;
      event.last_error = null;
      return [{ id: event.id }];
    }

    if (normalized.startsWith('UPDATE zunari_realtime_event_outbox') && normalized.includes('SET last_error')) {
      const [, nextAttemptAt, deadLetteredAt, eventId, leaseToken] = values;
      const event = events.find((entry) => entry.id === eventId && entry.lease_token === leaseToken);
      if (!event || event.published_at !== null) return [];
      event.last_error = 'simulated';
      event.next_attempt_at = Number(nextAttemptAt);
      event.dead_lettered_at = deadLetteredAt === null ? null : Number(deadLetteredAt);
      event.claimed_at = null;
      event.lease_expires_at = null;
      event.lease_token = null;
      return [{ id: event.id }];
    }

    throw new Error(`Unexpected outbox SQL: ${normalized}`);
  };

  const fakeQuery = async <Row extends QueryResultRow = QueryResultRow>(
    sql: string,
    values?: unknown[],
  ): Promise<QueryResult<Row>> => result(await execute(sql, values)) as QueryResult<Row>;

  const withTransaction = async <T>(work: (client: PoolClient) => Promise<T>): Promise<T> =>
    work({ query: fakeQuery } as unknown as PoolClient);

  const createDispatcher = (): RealtimeOutboxDispatcher =>
    new RealtimeOutboxDispatcher({
      query: fakeQuery as typeof import('./db/pool.ts').query,
      withTransaction: withTransaction as typeof import('./db/pool.ts').withTransaction,
      publishConversationMessage: async (event) => {
        if (publishFailure) throw new Error('simulated publish failure');
        published.push({ eventId: event.eventId, recipientIds: event.recipientIds });
        return true;
      },
      publishConversationMessageEdit: async (event) => {
        if (publishFailure) throw new Error('simulated publish failure');
        published.push({ eventId: event.eventId, recipientIds: event.recipientIds });
        return true;
      },
      resolveMessage: async (messageId: string, userId: string) => ({
        id: messageId,
        conversationId: 'conversation-1',
        senderId: userId,
        clientId: null,
        text: 'message',
        replyToMessageId: null,
        replyToMessage: null,
        isEdited: false,
        editedAt: null,
        isDeleted: false,
        deletedAt: null,
        createdAt: now,
        attachments: [],
        reactions: [],
        receipts: [],
      }),
      batchSize: 10,
      maxConcurrency: 1,
      leaseMs: 1000,
      pollIntervalMs: 60_000,
      maxAttempts: 3,
      now: () => now,
      random: () => 0.5,
      log: (entry) => logs.push(entry),
    });

  const dispatcher = createDispatcher();

  return {
    dispatcher,
    createDispatcher,
    events,
    published,
    logs,
    statements,
    setNow: (value: number) => { now = value; },
    setPublishFailure: (value: boolean) => { publishFailure = value; },
    setFailPublishedUpdate: (value: boolean) => { failPublishedUpdate = value; },
  };
}

describe('RealtimeOutboxDispatcher wake-up behavior', () => {
  test('dispatches immediately without waiting for the poll interval', async () => {
    clearMessageTimings();
    const event = createEvent();
    const fixture = createFixture([event]);

    assert.equal(await fixture.dispatcher.dispatchOnce(), 1);
    assert.equal(fixture.events[0].published_at, 100_000);
    assert.equal(fixture.published.length, 1);
    assert.deepEqual(fixture.published[0].recipientIds, ['user-a', 'user-b']);
    assert.equal(fixture.events[0].attempt_count, 1);
  });

  test('wake does not publish by itself but short-circuits the poll wait', async () => {
    clearMessageTimings();
    const event = createEvent();
    const fixture = createFixture([event]);

    assert.equal(fixture.published.length, 0);

    fixture.dispatcher.wake();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(fixture.published.length, 0);

    await (fixture.dispatcher as unknown as { waitForPoll: () => Promise<void> }).waitForPoll();
    assert.equal((fixture.dispatcher as unknown as { wakePending: boolean }).wakePending, false);

    assert.equal(await fixture.dispatcher.dispatchOnce(), 1);
    assert.equal(fixture.events[0].published_at, 100_000);
    assert.equal(fixture.published.length, 1);
  });

  test('multiple events arriving rapidly are dispatched in order', async () => {
    clearMessageTimings();
    const events = [
      createEvent({ id: 'evt-1', payload: { ...createEvent().payload, messageId: 'message-1' } }),
      createEvent({ id: 'evt-2', payload: { ...createEvent().payload, messageId: 'message-2' } }),
    ];
    const fixture = createFixture(events);

    assert.equal(await fixture.dispatcher.dispatchOnce(), 1);
    assert.equal(await fixture.dispatcher.dispatchOnce(), 1);
    assert.equal(fixture.published.length, 2);
    assert.deepEqual(fixture.published.map((p) => p.eventId), ['evt-1', 'evt-2']);
    assert.ok(fixture.events.every((event) => event.published_at === 100_000));
    assert.equal(
      getMessageStageEntries('outboxClaimed').filter((e) => e.eventId === 'evt-1' || e.eventId === 'evt-2').length,
      2,
    );
  });

  test('preserves ordering with a single dispatcher concurrency slot', async () => {
    clearMessageTimings();
    const events = [
      createEvent({ id: 'evt-first', payload: { ...createEvent().payload, messageId: 'message-first' } }),
      createEvent({ id: 'evt-second', payload: { ...createEvent().payload, messageId: 'message-second' } }),
    ];
    const fixture = createFixture(events);

    assert.equal(await fixture.dispatcher.dispatchOnce(), 1);
    assert.equal(await fixture.dispatcher.dispatchOnce(), 1);
    assert.deepEqual(fixture.published.map((p) => p.eventId), ['evt-first', 'evt-second']);
  });

  test('concurrent claims do not double-claim the same event', async () => {
    const event = createEvent();
    const fixture = createFixture([event]);

    const [firstClaim, secondClaim] = await Promise.all([
      fixture.dispatcher.claimPendingEvents(),
      fixture.dispatcher.claimPendingEvents(),
    ]);

    assert.equal(firstClaim.length + secondClaim.length, 1);
    assert.match(fixture.statements[0], /FOR UPDATE SKIP LOCKED/);
  });

  test('missed wake-up is recovered by periodic polling', async () => {
    const event = createEvent({ next_attempt_at: 300_000 });
    const fixture = createFixture([event]);
    fixture.setNow(100_000);

    assert.equal(await fixture.dispatcher.dispatchOnce(), 0, 'not yet due');

    fixture.setNow(300_000);
    assert.equal(await fixture.dispatcher.dispatchOnce(), 1);
    assert.equal(fixture.events[0].published_at, 300_000);
  });

  test('active lease blocks a second dispatcher until the lease expires', async () => {
    const event = createEvent();
    const fixture = createFixture([event]);

    const claimed = await fixture.dispatcher.claimPendingEvents();
    assert.equal(claimed.length, 1);
    const activeToken = claimed[0].lease_token;

    const dispatcher2 = fixture.createDispatcher();
    assert.equal((await dispatcher2.claimPendingEvents()).length, 0);

    fixture.setNow(101_000);
    assert.equal((await dispatcher2.claimPendingEvents()).length, 1);
    assert.notEqual(fixture.events[0].lease_token, activeToken);
    assert.equal(fixture.events[0].published_at, null);
  });

  test('failed publication is retried with backoff', async () => {
    const event = createEvent({
      event_type: 'conversation.message',
      payload: {
        messageId: 'message-1',
        senderId: 'user-a',
        recipientIds: ['user-a', 'user-b'],
        recipientMemberships: [
          { userId: 'user-a', epoch: '00000000-0000-4000-8000-000000000001' },
          { userId: 'user-b', epoch: '00000000-0000-4000-8000-000000000001' },
        ],
      },
    });
    const fixture = createFixture([event]);
    fixture.setPublishFailure(true);

    assert.equal(await fixture.dispatcher.dispatchOnce(), 1);
    assert.equal(fixture.published.length, 0);
    assert.equal(fixture.events[0].published_at, null);
    assert.equal(fixture.events[0].attempt_count, 1);
    assert.equal(fixture.events[0].next_attempt_at, 101_000);
    assert.equal(fixture.events[0].published_at, null);
    assert.equal(fixture.events[0].attempt_count, 1);
    assert.equal(fixture.events[0].next_attempt_at, 101_000);
    assert.equal(fixture.logs.at(-1)?.action, 'retry');

    fixture.setPublishFailure(false);
    fixture.setNow(fixture.events[0].next_attempt_at);
    assert.equal(await fixture.dispatcher.dispatchOnce(), 1);
    assert.equal(fixture.published.length, 1);
    assert.equal(fixture.events[0].published_at, 101_000);
  });

  test('crash after publication but before acknowledgement retries with stable event ID', async () => {
    const event = createEvent({
      event_type: 'conversation.message',
      payload: {
        messageId: 'message-1',
        senderId: 'user-a',
        recipientIds: ['user-a', 'user-b'],
        recipientMemberships: [
          { userId: 'user-a', epoch: '00000000-0000-4000-8000-000000000001' },
          { userId: 'user-b', epoch: '00000000-0000-4000-8000-000000000001' },
        ],
      },
    });
    const fixture = createFixture([event]);
    fixture.setFailPublishedUpdate(true);

    await fixture.dispatcher.dispatchOnce();
    assert.equal(fixture.published.length, 1);
    assert.equal(fixture.events[0].published_at, null);

    fixture.setFailPublishedUpdate(false);
    fixture.setNow(fixture.events[0].next_attempt_at);
    await fixture.dispatcher.dispatchOnce();
    assert.equal(fixture.published.length, 2);
    assert.equal(fixture.events[0].published_at, 101_000);
    assert.deepEqual(fixture.published.map((p) => p.eventId), [event.id, event.id]);
  });

  test('permanently failing events are dead-lettered', async () => {
    const event = createEvent({
      event_type: 'conversation.message',
      payload: {
        messageId: 'message-1',
        senderId: 'user-a',
        recipientIds: ['user-a', 'user-b'],
        recipientMemberships: [
          { userId: 'user-a', epoch: '00000000-0000-4000-8000-000000000001' },
          { userId: 'user-b', epoch: '00000000-0000-4000-8000-000000000001' },
        ],
      },
    });
    const fixture = createFixture([event]);
    fixture.setPublishFailure(true);

    await fixture.dispatcher.dispatchOnce();
    fixture.setNow(fixture.events[0].next_attempt_at);
    await fixture.dispatcher.dispatchOnce();
    fixture.setNow(103_000);
    await fixture.dispatcher.dispatchOnce();

    assert.equal(fixture.events[0].attempt_count, 3);
    assert.equal(fixture.events[0].dead_lettered_at, 103_000);
    assert.equal(fixture.events[0].lease_token, null);
    assert.equal(fixture.logs.at(-1)?.action, 'dead-letter');
  });
});
