import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  recordMessageStage,
  getMessageStageEntries,
  getMessageStageDurations,
  getMessageStagePercentiles,
  getMessageTimingCount,
  clearMessageTimings,
} from './server-message-timing.ts';

describe('server-message-timing', () => {
  test('records bounded entries and percentiles', () => {
    clearMessageTimings();
    assert.equal(getMessageTimingCount(), 0);

    recordMessageStage({
      eventId: 'evt-1',
      clientId: 'client-1',
      conversationId: 'conv-1',
      senderId: 'user-a',
      stage: 'transactionStarted',
      startMs: 100,
      endMs: 100,
    });
    recordMessageStage({
      eventId: 'evt-1',
      clientId: 'client-1',
      conversationId: 'conv-1',
      senderId: 'user-a',
      stage: 'transactionCommitted',
      startMs: 100,
      endMs: 120,
      ok: true,
    });
    recordMessageStage({
      eventId: 'evt-1',
      clientId: 'client-1',
      conversationId: 'conv-1',
      senderId: 'user-a',
      stage: 'publicationFailed',
      startMs: 120,
      endMs: 150,
      ok: false,
      error: 'publisherUnavailable',
    });

    assert.equal(getMessageTimingCount(), 3);
    const committed = getMessageStageEntries('transactionCommitted');
    assert.equal(committed.length, 1);
    assert.equal(committed[0].eventId, 'evt-1');
    assert.equal(committed[0].durationMs, 20);
    assert.equal(committed[0].ok, true);

    const failed = getMessageStageEntries('publicationFailed');
    assert.equal(failed.length, 1);
    assert.equal(failed[0].error, 'publisherUnavailable');

    const durations = getMessageStageDurations('transactionCommitted');
    assert.deepEqual(durations, [20]);

    const percentiles = getMessageStagePercentiles('transactionCommitted', [50, 95, 99]);
    assert.equal(percentiles[50], 20);
    assert.equal(percentiles[95], 20);
    assert.equal(percentiles[99], 20);

    const empty = getMessageStagePercentiles('httpRequestReceived', [50]);
    assert.equal(empty[50], 0);

    clearMessageTimings();
    assert.equal(getMessageTimingCount(), 0);
  });

  test('bounds the in-memory ring buffer', () => {
    clearMessageTimings();
    const count = 6000;
    for (let i = 0; i < count; i++) {
      recordMessageStage({
        stage: 'transactionCommitted',
        startMs: i,
        endMs: i + 1,
      });
    }
    assert.equal(getMessageTimingCount(), 5000);
    const durations = getMessageStageDurations('transactionCommitted');
    assert.equal(durations.length, 5000);
    assert.equal(durations[0], 1);
    clearMessageTimings();
  });
});
