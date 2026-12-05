import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import mongoose from 'mongoose';

import { reconnectDatabase, startApi, type TestApi } from './harness';

interface Health {
  ok: boolean;
  db: string;
}

describe('health', () => {
  let api: TestApi;

  before(async () => {
    api = await startApi();
  });

  after(async () => {
    await api.close();
  });

  it('reports healthy while MongoDB is connected', async () => {
    const response = await fetch(`${api.baseUrl}/health`);
    const body = (await response.json()) as Health;

    assert.equal(response.status, 200);
    assert.deepEqual(body, { ok: true, db: 'connected' });
  });

  it('reports unhealthy once MongoDB is disconnected', async () => {
    await mongoose.disconnect();

    const response = await fetch(`${api.baseUrl}/health`);
    const body = (await response.json()) as Health;

    assert.equal(response.status, 503);
    assert.deepEqual(body, { ok: false, db: 'disconnected' });

    await reconnectDatabase();
  });

  it('comes back up for the next suite after a disconnect', async () => {
    // The previous test left the connection torn down; a fresh app must
    // reconnect rather than inherit a dead client.
    await mongoose.disconnect();

    const next = await startApi();

    try {
      const response = await fetch(`${next.baseUrl}/health`);
      const body = (await response.json()) as Health;

      assert.equal(response.status, 200);
      assert.deepEqual(body, { ok: true, db: 'connected' });
    } finally {
      await next.close();
    }
  });
});
