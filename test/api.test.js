import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createApplication } from '../src/bootstrap.js';

// Each test starts from empty data: a fresh application on a free port.
describe('REST API (in memory)', () => {
  let app;
  let baseUrl;

  async function listen() {
    app = createApplication();
    await new Promise((resolve, reject) => {
      app.server.once('error', reject);
      app.server.listen(0, '127.0.0.1', resolve);
    });
    baseUrl = `http://127.0.0.1:${app.server.address().port}`;
  }

  async function close() {
    await new Promise((resolve, reject) => app.server.close((e) => (e ? reject(e) : resolve())));
  }

  beforeEach(async () => {
    if (app) await close();
    await listen();
  });
  after(async () => {
    if (app) await close();
  });

  async function call(method, path, { user, body, raw } = {}) {
    const headers = {};
    if (user) headers['x-user-id'] = user;
    if (body !== undefined || raw !== undefined) headers['content-type'] = 'application/json';
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
    });
    return { status: response.status, json: await response.json() };
  }

  function assertError(result, status, code) {
    assert.equal(result.status, status);
    assert.deepEqual(Object.keys(result.json), ['error']);
    assert.deepEqual(Object.keys(result.json.error), ['code', 'message']);
    assert.equal(result.json.error.code, code);
    assert.equal(typeof result.json.error.message, 'string');
  }

  const ORGANIZER = 'organizer-1';
  const ATTENDEE = 'attendee-1';

  async function makeEvent(overrides = {}) {
    const result = await call('POST', '/api/events', {
      user: ORGANIZER,
      body: { title: 'Lagos Tech Meetup', city: 'Lagos', venue: 'Eko Hotel', startsAt: '2027-02-05T17:00:00Z', ...overrides },
    });
    assert.equal(result.status, 201);
    return result.json;
  }

  async function makeTier(eventId, overrides = {}) {
    const result = await call('POST', `/api/events/${eventId}/tiers`, {
      user: ORGANIZER,
      body: { name: 'General', priceCents: 500000, capacity: 3, ...overrides },
    });
    assert.equal(result.status, 201);
    return result.json;
  }

  async function publishedEvent(eventOverrides, tierOverrides) {
    const event = await makeEvent(eventOverrides);
    const tier = await makeTier(event.id, tierOverrides);
    const published = await call('POST', `/api/events/${event.id}/publish`, { user: ORGANIZER });
    assert.equal(published.status, 200);
    return { event, tier };
  }

  async function book(tierId, quantity, user = ATTENDEE) {
    return call('POST', '/api/bookings', { user, body: { tierId, quantity } });
  }

  async function seatsLeft(eventId, tierId) {
    const detail = await call('GET', `/api/events/${eventId}`, { user: ORGANIZER });
    return detail.json.tiers.find((tier) => tier.id === tierId).seatsLeft;
  }

  describe('the whole journey', () => {
    it('create, tier, publish, search, book, pay', async () => {
      const { event, tier } = await publishedEvent({}, { capacity: 100 });

      const search = await call('GET', '/api/events');
      assert.equal(search.status, 200);
      assert.equal(search.json.events.length, 1);
      assert.equal(search.json.events[0].id, event.id);
      assert.equal(search.json.events[0].seatsLeft, 100);

      const booking = await book(tier.id, 2);
      assert.equal(booking.status, 201);
      assert.equal(booking.json.status, 'pending');
      assert.equal(booking.json.amountCents, 1000000);

      const paid = await call('POST', `/api/bookings/${booking.json.reference}/pay`, {
        user: ATTENDEE,
        body: { paymentToken: 'tok_success' },
      });
      assert.equal(paid.status, 200);
      assert.equal(paid.json.status, 'paid');
      assert.equal(paid.json.reference, booking.json.reference);
    });
  });

  describe('every error has the same shape', () => {
    it('unknown route, bad JSON, missing user, validation, not found', async () => {
      assertError(await call('GET', '/api/nothing'), 404, 'NOT_FOUND');
      assertError(await call('POST', '/api/events', { user: ORGANIZER, raw: '{' }), 400, 'INVALID_JSON');
      assertError(await call('POST', '/api/events', { body: {} }), 401, 'UNAUTHENTICATED');
      assertError(await call('POST', '/api/events', { user: ORGANIZER, body: {} }), 400, 'VALIDATION');
      assertError(await call('POST', '/api/events/nope/publish', { user: ORGANIZER }), 404, 'NOT_FOUND');
    });

    it('rejects a body that is not a JSON object', async () => {
      assertError(await call('POST', '/api/events', { user: ORGANIZER, body: [1, 2] }), 400, 'VALIDATION');
      assertError(await call('POST', '/api/events', { user: ORGANIZER, raw: 'null' }), 400, 'VALIDATION');
    });
  });

  describe('S02: create an event', () => {
    it('saves a draft with a new id that is not on the public list', async () => {
      const event = await makeEvent();
      assert.equal(event.status, 'draft');
      assert.equal(event.organizerId, ORGANIZER);
      assert.ok(event.id);
      assert.equal((await call('GET', '/api/events')).json.events.length, 0);
    });

    it('rejects a missing title or city, or a date that is not real, and saves nothing', async () => {
      const good = { title: 'T', city: 'Lagos', venue: 'V', startsAt: '2027-02-05T17:00:00Z' };
      for (const bad of [{ title: '' }, { title: undefined }, { city: '  ' }, { city: undefined }, { startsAt: 'soon' }, { startsAt: undefined }, { startsAt: 12345 }]) {
        assertError(await call('POST', '/api/events', { user: ORGANIZER, body: { ...good, ...bad } }), 400, 'VALIDATION');
      }
      // The service still works normally after the rejected requests.
      assert.equal((await makeEvent()).status, 'draft');
    });

    it('rejects a venue that is not text', async () => {
      assertError(
        await call('POST', '/api/events', { user: ORGANIZER, body: { title: 'T', city: 'C', startsAt: '2027-02-05', venue: 5 } }),
        400,
        'VALIDATION',
      );
    });
  });

  describe('S03: add ticket tiers', () => {
    it('saves a tier with 0 sold and all seats left', async () => {
      const event = await makeEvent();
      const tier = await makeTier(event.id, { capacity: 100 });
      assert.equal(tier.name, 'General');
      assert.equal(tier.priceCents, 500000);
      assert.equal(tier.sold, 0);
      assert.equal(tier.seatsLeft, 100);
    });

    it('rejects a price that is not a whole number, or a capacity below 1', async () => {
      const event = await makeEvent();
      for (const bad of [{ priceCents: 10.5 }, { priceCents: -1 }, { priceCents: '500' }, { capacity: 0 }, { capacity: 1.5 }, { name: '' }]) {
        const result = await call('POST', `/api/events/${event.id}/tiers`, {
          user: ORGANIZER,
          body: { name: 'General', priceCents: 100, capacity: 5, ...bad },
        });
        assertError(result, 400, 'VALIDATION');
      }
    });

    it('rejects an event that does not exist', async () => {
      const result = await call('POST', '/api/events/missing/tiers', {
        user: ORGANIZER,
        body: { name: 'General', priceCents: 100, capacity: 5 },
      });
      assertError(result, 404, 'NOT_FOUND');
    });

    it('only the organizer of the event can add tiers', async () => {
      const event = await makeEvent();
      const result = await call('POST', `/api/events/${event.id}/tiers`, {
        user: 'someone-else',
        body: { name: 'General', priceCents: 100, capacity: 5 },
      });
      assertError(result, 403, 'FORBIDDEN');
    });
  });

  describe('S04: publish and unpublish', () => {
    it('refuses to publish an event with no tiers', async () => {
      const event = await makeEvent();
      assertError(await call('POST', `/api/events/${event.id}/publish`, { user: ORGANIZER }), 409, 'INVALID_STATE');
    });

    it('publish puts the event on the public list and unpublish removes it', async () => {
      const { event } = await publishedEvent();
      assert.equal((await call('GET', '/api/events')).json.events.length, 1);

      const unpublished = await call('POST', `/api/events/${event.id}/unpublish`, { user: ORGANIZER });
      assert.equal(unpublished.status, 200);
      assert.equal(unpublished.json.status, 'draft');
      assert.equal((await call('GET', '/api/events')).json.events.length, 0);

      const again = await call('POST', `/api/events/${event.id}/publish`, { user: ORGANIZER });
      assert.equal(again.json.status, 'published');
      assert.equal((await call('GET', '/api/events')).json.events.length, 1);
    });

    it('only the organizer can publish or unpublish', async () => {
      const { event } = await publishedEvent();
      assertError(await call('POST', `/api/events/${event.id}/unpublish`, { user: ATTENDEE }), 403, 'FORBIDDEN');
      assertError(await call('POST', `/api/events/${event.id}/publish`, { user: ATTENDEE }), 403, 'FORBIDDEN');
    });

    it('a draft is hidden from attendees but visible to its organizer', async () => {
      const event = await makeEvent();
      assertError(await call('GET', `/api/events/${event.id}`, { user: ATTENDEE }), 404, 'NOT_FOUND');
      assertError(await call('GET', `/api/events/${event.id}`), 404, 'NOT_FOUND');
      assert.equal((await call('GET', `/api/events/${event.id}`, { user: ORGANIZER })).status, 200);
    });
  });

  describe('S05: search, filter and sort', () => {
    beforeEach(async () => {
      await publishedEvent({ title: 'Lagos Tech Meetup', city: 'Lagos', startsAt: '2027-03-10T10:00:00Z' }, { priceCents: 500000 });
      await publishedEvent({ title: 'Abuja Jazz Night', city: 'Abuja', startsAt: '2027-02-05T17:00:00Z' }, { priceCents: 200000 });
      await publishedEvent({ title: 'Lagos Food Fair', city: 'Lagos', startsAt: '2027-04-01T10:00:00Z' }, { priceCents: 100000 });
      await makeEvent({ title: 'Secret Draft', city: 'Lagos' }); // never published
    });

    const titles = (result) => result.json.events.map((event) => event.title);

    it('searches text ignoring case', async () => {
      assert.deepEqual(titles(await call('GET', '/api/events?q=JAZZ')), ['Abuja Jazz Night']);
    });

    it('filters by city ignoring case', async () => {
      assert.deepEqual(titles(await call('GET', '/api/events?city=lagos&sort=date')), ['Lagos Tech Meetup', 'Lagos Food Fair']);
    });

    it('filters by maximum price and sorts cheapest first', async () => {
      const result = await call('GET', '/api/events?maxPriceCents=250000&sort=price');
      assert.deepEqual(titles(result), ['Lagos Food Fair', 'Abuja Jazz Night']);
    });

    it('sorts by date, earliest first, by default', async () => {
      assert.deepEqual(titles(await call('GET', '/api/events')), ['Abuja Jazz Night', 'Lagos Tech Meetup', 'Lagos Food Fair']);
    });

    it('a date-only "to" includes that whole day', async () => {
      assert.deepEqual(titles(await call('GET', '/api/events?to=2027-02-05')), ['Abuja Jazz Night']);
    });

    it('never lists drafts', async () => {
      assert.equal(titles(await call('GET', '/api/events')).includes('Secret Draft'), false);
    });

    it('rejects a bad date, a price that is not a whole number, or an unknown sort', async () => {
      for (const query of ['from=yesterday', 'to=2027-13-45', 'maxPriceCents=12.5', 'maxPriceCents=abc', 'maxPriceCents=', 'sort=popularity', 'onlyAvailable=maybe']) {
        assertError(await call('GET', `/api/events?${query}`), 400, 'VALIDATION');
      }
    });
  });

  describe('S06: book tickets', () => {
    it('creates a pending booking in whole cents and takes the seats', async () => {
      const { event, tier } = await publishedEvent({}, { capacity: 3, priceCents: 500000 });
      const booking = await book(tier.id, 2);
      assert.equal(booking.status, 201);
      assert.equal(booking.json.status, 'pending');
      assert.equal(booking.json.quantity, 2);
      assert.equal(booking.json.amountCents, 1000000);
      assert.match(booking.json.reference, /^[A-Z2-9]{8}$/);
      assert.equal(await seatsLeft(event.id, tier.id), 1);
    });

    it('rejects asking for more than the seats left, and changes nothing', async () => {
      const { event, tier } = await publishedEvent({}, { capacity: 1 });
      assertError(await book(tier.id, 2), 409, 'SOLD_OUT');
      assert.equal(await seatsLeft(event.id, tier.id), 1);
    });

    it('says sold out when no seats are left', async () => {
      const { tier } = await publishedEvent({}, { capacity: 1 });
      assert.equal((await book(tier.id, 1)).status, 201);
      assertError(await book(tier.id, 1, 'attendee-2'), 409, 'SOLD_OUT');
    });

    it('rejects a quantity of 0, negative, fractional, text or more than 10', async () => {
      const { tier } = await publishedEvent({}, { capacity: 50 });
      for (const quantity of [0, -1, 1.5, 11, '2', null, undefined]) {
        assertError(await book(tier.id, quantity), 400, 'VALIDATION');
      }
    });

    it('rejects a missing tier id and an unknown tier', async () => {
      assertError(await call('POST', '/api/bookings', { user: ATTENDEE, body: { quantity: 1 } }), 400, 'VALIDATION');
      assertError(await book('does-not-exist', 1), 404, 'NOT_FOUND');
    });

    it('cannot book a tier of an unpublished event', async () => {
      const { event, tier } = await publishedEvent();
      await call('POST', `/api/events/${event.id}/unpublish`, { user: ORGANIZER });
      assertError(await book(tier.id, 1), 404, 'NOT_FOUND');
    });

    it('requires x-user-id', async () => {
      const { tier } = await publishedEvent();
      assertError(await call('POST', '/api/bookings', { body: { tierId: tier.id, quantity: 1 } }), 401, 'UNAUTHENTICATED');
    });

    it('only the person who booked can look at the booking', async () => {
      const { tier } = await publishedEvent();
      const booking = (await book(tier.id, 1)).json;
      assert.equal((await call('GET', `/api/bookings/${booking.reference}`, { user: ATTENDEE })).status, 200);
      assertError(await call('GET', `/api/bookings/${booking.reference}`, { user: 'attendee-2' }), 403, 'FORBIDDEN');
      assertError(await call('GET', '/api/bookings/ZZZZZZZZ', { user: ATTENDEE }), 404, 'NOT_FOUND');
    });
  });

  describe('S07: pay', () => {
    async function pendingBooking(options = {}) {
      const { event, tier } = await publishedEvent({}, { capacity: 5, ...options });
      const booking = (await book(tier.id, 2)).json;
      return { event, tier, booking };
    }

    const pay = (reference, token = 'tok_success', user = ATTENDEE) =>
      call('POST', `/api/bookings/${reference}/pay`, { user, body: { paymentToken: token } });

    it('a valid card makes the booking paid and shows the reference', async () => {
      const { booking } = await pendingBooking();
      const paid = await pay(booking.reference);
      assert.equal(paid.status, 200);
      assert.equal(paid.json.status, 'paid');
      assert.equal(paid.json.reference, booking.reference);
      assert.equal(app.paymentGateway.charges.length, 1);
      assert.equal(app.paymentGateway.charges[0].amountCents, booking.amountCents);
    });

    it('a declined card is PAYMENT_DECLINED, the booking stays pending and the attendee can retry', async () => {
      const { booking } = await pendingBooking();
      assertError(await pay(booking.reference, 'tok_declined'), 402, 'PAYMENT_DECLINED');
      assert.equal((await call('GET', `/api/bookings/${booking.reference}`, { user: ATTENDEE })).json.status, 'pending');
      assert.equal(app.paymentGateway.charges.length, 0);

      const retry = await pay(booking.reference);
      assert.equal(retry.json.status, 'paid');
      assert.equal(app.paymentGateway.charges.length, 1);
    });

    it('paying a cancelled booking is INVALID_TRANSITION', async () => {
      const { booking } = await pendingBooking();
      await call('POST', `/api/bookings/${booking.reference}/cancel`, { user: ATTENDEE });
      assertError(await pay(booking.reference), 409, 'INVALID_TRANSITION');
      assert.equal(app.paymentGateway.charges.length, 0);
    });

    it('paying twice is rejected and the card is charged only once', async () => {
      const { booking } = await pendingBooking();
      assert.equal((await pay(booking.reference)).status, 200);
      assertError(await pay(booking.reference), 409, 'INVALID_TRANSITION');
      assert.equal(app.paymentGateway.charges.length, 1);
    });

    it('nobody else can pay for your booking', async () => {
      const { booking } = await pendingBooking();
      assertError(await pay(booking.reference, 'tok_success', 'attendee-2'), 403, 'FORBIDDEN');
      assert.equal(app.paymentGateway.charges.length, 0);
      assert.equal((await call('GET', `/api/bookings/${booking.reference}`, { user: ATTENDEE })).json.status, 'pending');
    });

    it('needs a payment token, a known booking and a user', async () => {
      const { booking } = await pendingBooking();
      assertError(await call('POST', `/api/bookings/${booking.reference}/pay`, { user: ATTENDEE, body: {} }), 400, 'VALIDATION');
      assertError(await pay('ZZZZZZZZ'), 404, 'NOT_FOUND');
      assertError(await call('POST', `/api/bookings/${booking.reference}/pay`, { body: { paymentToken: 'tok_success' } }), 401, 'UNAUTHENTICATED');
    });
  });

  describe('cancel (unpaid bookings only)', () => {
    it('cancels a pending booking and gives the seats back', async () => {
      const { event, tier } = await publishedEvent({}, { capacity: 3 });
      const booking = (await book(tier.id, 2)).json;
      assert.equal(await seatsLeft(event.id, tier.id), 1);

      const cancelled = await call('POST', `/api/bookings/${booking.reference}/cancel`, { user: ATTENDEE });
      assert.equal(cancelled.status, 200);
      assert.equal(cancelled.json.status, 'cancelled');
      assert.equal(await seatsLeft(event.id, tier.id), 3);
    });

    it('cancelling twice does not give the seats back twice', async () => {
      const { event, tier } = await publishedEvent({}, { capacity: 3 });
      const booking = (await book(tier.id, 2)).json;
      await call('POST', `/api/bookings/${booking.reference}/cancel`, { user: ATTENDEE });
      assertError(await call('POST', `/api/bookings/${booking.reference}/cancel`, { user: ATTENDEE }), 409, 'INVALID_TRANSITION');
      assert.equal(await seatsLeft(event.id, tier.id), 3);
    });

    it('a paid booking cannot be cancelled yet', async () => {
      const { event, tier } = await publishedEvent({}, { capacity: 3 });
      const booking = (await book(tier.id, 1)).json;
      await call('POST', `/api/bookings/${booking.reference}/pay`, { user: ATTENDEE, body: { paymentToken: 'tok_success' } });
      assertError(await call('POST', `/api/bookings/${booking.reference}/cancel`, { user: ATTENDEE }), 409, 'INVALID_STATE');
      assert.equal(await seatsLeft(event.id, tier.id), 2);
    });

    it('only the person who booked can cancel', async () => {
      const { tier } = await publishedEvent();
      const booking = (await book(tier.id, 1)).json;
      assertError(await call('POST', `/api/bookings/${booking.reference}/cancel`, { user: 'attendee-2' }), 403, 'FORBIDDEN');
      assertError(await call('POST', '/api/bookings/ZZZZZZZZ/cancel', { user: ATTENDEE }), 404, 'NOT_FOUND');
    });
  });
});
