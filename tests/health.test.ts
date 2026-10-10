import { describe, it, expect, afterAll } from 'vitest';
import { buildApp } from '../apps/api/src/app.js';

describe('API Health Endpoint', () => {
  const { app, client } = buildApp();

  afterAll(async () => {
    await app.close();
    await client.end();
  });

  it('responds with standard health structure', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/health',
    });

    // Even if local DB is not currently running in test env, it should return well-formed health payload
    expect([200, 503]).toContain(response.statusCode);
    const body = JSON.parse(response.body);
    expect(body).toHaveProperty('status');
    expect(body).toHaveProperty('timestamp');
    expect(body).toHaveProperty('version');
    expect(body).toHaveProperty('database');
  });
});
