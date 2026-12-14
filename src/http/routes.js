// Routes only translate HTTP into service calls and back. No business rules here.
// Until Build 7 (login), callers identify themselves with an x-user-id header.

import { DomainError } from '../domain/errors.js';

function requireUserId(request) {
  const value = request.headers['x-user-id'];
  const userId = typeof value === 'string' ? value.trim() : '';
  if (!userId || userId.length > 64) {
    throw new DomainError('UNAUTHENTICATED', 'Send your user id in the x-user-id header (1 to 64 characters)');
  }
  return userId;
}

function optionalUserId(request) {
  const value = request.headers['x-user-id'];
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function readSearch(request) {
  const params = new URL(request.url, 'http://localhost').searchParams;
  const criteria = {
    q: params.get('q') ?? undefined,
    city: params.get('city') ?? undefined,
    from: params.get('from') ?? undefined,
    to: params.get('to') ?? undefined,
  };

  if (params.has('maxPriceCents')) {
    const raw = params.get('maxPriceCents').trim();
    // "" and "abc" become NaN, which the domain rules reject as VALIDATION.
    criteria.maxPriceCents = raw === '' ? Number.NaN : Number(raw);
  }
  if (params.has('onlyAvailable')) {
    const raw = params.get('onlyAvailable');
    if (raw !== 'true' && raw !== 'false') {
      throw new DomainError('VALIDATION', 'onlyAvailable must be true or false');
    }
    criteria.onlyAvailable = raw === 'true';
  }
  return { criteria, sortBy: params.get('sort') ?? undefined };
}

export function registerApiRoutes(router, { eventService, bookingService }) {
  router.post('/api/events', async ({ request, body }) => ({
    status: 201,
    body: await eventService.createEvent(requireUserId(request), body),
  }));

  router.post('/api/events/:id/tiers', async ({ request, params, body }) => ({
    status: 201,
    body: await eventService.addTier(requireUserId(request), params.id, body),
  }));

  router.post('/api/events/:id/publish', async ({ request, params }) => ({
    status: 200,
    body: await eventService.publish(requireUserId(request), params.id),
  }));

  router.post('/api/events/:id/unpublish', async ({ request, params }) => ({
    status: 200,
    body: await eventService.unpublish(requireUserId(request), params.id),
  }));

  router.get('/api/events', async ({ request }) => {
    const { criteria, sortBy } = readSearch(request);
    const events = await eventService.searchPublished(criteria, sortBy);
    return { status: 200, body: { events } };
  });

  router.get('/api/events/:id', async ({ request, params }) => ({
    status: 200,
    body: await eventService.getEvent(optionalUserId(request), params.id),
  }));

  router.post('/api/bookings', async ({ request, body }) => ({
    status: 201,
    body: await bookingService.book(requireUserId(request), body),
  }));

  router.get('/api/bookings/:reference', async ({ request, params }) => ({
    status: 200,
    body: await bookingService.getBooking(requireUserId(request), params.reference),
  }));

  router.post('/api/bookings/:reference/pay', async ({ request, params, body }) => ({
    status: 200,
    body: await bookingService.pay(requireUserId(request), params.reference, body),
  }));

  router.post('/api/bookings/:reference/cancel', async ({ request, params }) => ({
    status: 200,
    body: await bookingService.cancel(requireUserId(request), params.reference),
  }));

  return router;
}
