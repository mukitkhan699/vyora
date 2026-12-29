import { describe, test, mock } from 'node:test';
import assert from 'node:assert/strict';
import type { PoolClient, QueryResult, QueryResultRow } from 'pg';
import {
  clearMessageTimings,
  getMessageStageEntries,
} from '../lib/messaging/server-message-timing.ts';

function result<Row extends QueryResultRow>(rows: QueryResultRow[]): QueryResult<Row> {
  return {
    command: 'UPDATE',
    rowCount: rows.length,
    oid: 0,
    fields: [],
    rows: rows as Row[],
  };
}

const outboxSpec = new URL('./outbox.ts', import.meta.url).href;
let MessagingRepository: any;
let enqueuedId: string | undefined;
let wakeCalled = false;

test('setup: mock outbox wake and import messaging repository', async () => {
  mock.module(outboxSpec, {
    exports: {
      enqueueOutboxEvent: mock.fn(async () => {
        enqueuedId = 'evt-1';
        return 'evt-1';
      }),
      wakeOutboxDispatcher: mock.fn(() => {
        wakeCalled = true;
      }),
      setOutboxWakeCallback: mock.fn(() => {}),
    },
  } as any);
  const mod = await import('./messaging.ts');
  MessagingRepository = mod.MessagingRepository;
});

function resetWakeState() {
  enqueuedId = undefined;
  wakeCalled = false;
  clearMessageTimings();
}

function makeFakeQuery(conversationId: string, senderId: string) {
  return async (_sql: string, _values?: unknown[]): Promise<QueryResult<QueryResultRow>> => {
    const sql = String(_sql).replace(/\s+/g, ' ').trim();
    const values = _values ?? [];

    if (sql.startsWith('SELECT id FROM zunari_conversations_v2 WHERE id = $1 FOR KEY SHARE')) {
      return result([{ id: conversationId }]);
    }
    if (sql.startsWith('SELECT left_at, membership_epoch FROM zunari_conversation_participants')) {
      if (values[1] === senderId) {
        return result([{ left_at: null, membership_epoch: 'epoch-1' }]);
      }
      return result([]);
    }
    if (sql.startsWith('SELECT id FROM zunari_messages_v2 WHERE conversation_id = $1 AND sender_id = $2 AND client_id = $3')) {
      return result([]);
    }
    if (sql.startsWith('INSERT INTO zunari_messages_v2')) {
      return result([{ id: 'msg-1' }]);
    }
    if (sql.startsWith('UPDATE zunari_conversations_v2 SET last_message_at')) {
      return result([{}]);
    }
    if (sql.startsWith('INSERT INTO zunari_message_receipts')) {
      return result([{}]);
    }
    if (
      sql.startsWith('SELECT user_id, membership_epoch FROM zunari_conversation_participants') &&
      sql.includes('user_id <> $2')
    ) {
      return result([{ user_id: 'user-b', membership_epoch: 'epoch-1' }]);
    }
    throw new Error(`Unexpected instrumentation query: ${sql}`);
  };
}

const sentMessage: any = {
  id: 'msg-1',
  conversationId: 'conv-1',
  senderId: 'user-a',
  clientId: 'client-1',
  text: 'hi',
  replyToMessageId: null,
  replyToMessage: null,
  isEdited: false,
  editedAt: null,
  isDeleted: false,
  deletedAt: null,
  createdAt: 100_000,
  attachments: [],
  reactions: [],
  receipts: [],
};

describe('messaging instrumentation and outbox wake-up', () => {
  test('wakes the dispatcher only after the transaction commits', async () => {
    resetWakeState();
    let resolveTx: ((value: void) => void) | undefined;
    const txReady = new Promise<void>((resolve) => {
      resolveTx = resolve;
    });

    const repo = new MessagingRepository({
      withTransaction: async (work: (client: PoolClient) => Promise<unknown>) => {
        await txReady;
        return work({ query: makeFakeQuery('conv-1', 'user-a') } as unknown as PoolClient);
      },
      loadSentMessage: async () => sentMessage,
    });

    const promise = repo.sendMessage('user-a', 'conv-1', {
      text: 'hi',
      clientId: 'client-1',
    });

    // The transaction has started but has not committed yet.
    await Promise.resolve();
    assert.equal(wakeCalled, false);
    assert.equal(enqueuedId, undefined);

    resolveTx?.();
    await promise;

    assert.equal(wakeCalled, true);
    assert.equal(enqueuedId, 'evt-1');

    const committed = getMessageStageEntries('transactionCommitted');
    assert.equal(committed.length, 1);
    assert.equal(committed[0].eventId, 'evt-1');
    assert.equal(committed[0].clientId, 'client-1');
    assert.equal(committed[0].conversationId, 'conv-1');
    assert.equal(committed[0].senderId, 'user-a');
    assert.equal(committed[0].ok, true);
    assert.ok(committed[0].durationMs > 0);

    const enqueued = getMessageStageEntries('outboxEnqueued');
    assert.equal(enqueued.length, 1);
    assert.equal(enqueued[0].eventId, 'evt-1');
  });

  test('does not wake the dispatcher for unauthorized sends', async () => {
    resetWakeState();
    const repo = new MessagingRepository({
      withTransaction: async (work: (client: PoolClient) => Promise<unknown>) => {
        return work({ query: makeFakeQuery('conv-1', 'user-a') } as unknown as PoolClient);
      },
      loadSentMessage: async () => sentMessage,
    });

    await assert.rejects(
      repo.sendMessage('user-c', 'conv-1', { text: 'hi', clientId: 'client-1' }),
      (err: { status?: number; code?: string }) => err.status === 403 && err.code === 'FORBIDDEN',
    );

    assert.equal(wakeCalled, false);
    assert.equal(enqueuedId, undefined);
    assert.equal(getMessageStageEntries('transactionCommitted').length, 0);
  });

  test('records transaction start before commit', async () => {
    resetWakeState();
    const repo = new MessagingRepository({
      withTransaction: async (work: (client: PoolClient) => Promise<unknown>) => {
        return work({ query: makeFakeQuery('conv-1', 'user-a') } as unknown as PoolClient);
      },
      loadSentMessage: async () => sentMessage,
    });

    await repo.sendMessage('user-a', 'conv-1', { text: 'hi', clientId: 'client-1' });

    const started = getMessageStageEntries('transactionStarted');
    assert.equal(started.length, 1);
    assert.equal(started[0].conversationId, 'conv-1');
    assert.equal(started[0].senderId, 'user-a');
    assert.equal(started[0].durationMs, 0);

    const committed = getMessageStageEntries('transactionCommitted');
    assert.equal(committed.length, 1);
    assert.ok(committed[0].endMs >= committed[0].startMs);
  });
});
