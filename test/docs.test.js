import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createApplication } from '../src/bootstrap.js';

describe('API documentation page', () => {
  const { server } = createApplication();
  let baseUrl;

  before(async () => {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });
  after(async () => {
    await new Promise((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
  });

  it('serves /docs as an HTML page that points at /openapi.json', async () => {
    const response = await fetch(`${baseUrl}/docs`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /^text\/html/);
    assert.match(await response.text(), /\/openapi\.json/);
  });

  it('serves an OpenAPI file that lists exactly the routes we built', async () => {
    const response = await fetch(`${baseUrl}/openapi.json`);
    assert.equal(response.status, 200);
    const spec = await response.json();
    const operations = Object.entries(spec.paths).flatMap(([path, item]) =>
      Object.keys(item).map((method) => `${method.toUpperCase()} ${path}`),
    );
    assert.deepEqual(operations.sort(), [
      'GET /api/bookings/{reference}',
      'GET /api/events',
      'GET /api/events/{id}',
      'POST /api/bookings',
      'POST /api/bookings/{reference}/cancel',
      'POST /api/bookings/{reference}/pay',
      'POST /api/events',
      'POST /api/events/{id}/publish',
      'POST /api/events/{id}/tiers',
      'POST /api/events/{id}/unpublish',
    ]);
  });
});
