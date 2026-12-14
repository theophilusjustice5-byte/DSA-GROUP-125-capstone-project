# API examples (Build 4, in memory)

Start the server with `npm start`, then run these in a **second** terminal (Git Bash on Windows).
The data lives in memory, so it disappears when you stop the server.

Until login arrives in Build 7, you say who you are with the `x-user-id` header.
Every error has the same shape: `{ "error": { "code": "...", "message": "..." } }`.

The examples need an event id, a tier id and a booking reference. Each response shows them;
copy them into the next command. Replace `EVENT_ID`, `TIER_ID` and `REFERENCE`.

## 1. Health check

```bash
curl http://localhost:3000/health
```

## 2. Create an event (organizer) → 201

```bash
curl -X POST http://localhost:3000/api/events \
  -H "content-type: application/json" -H "x-user-id: organizer-1" \
  -d '{"title":"Lagos Tech Meetup","city":"Lagos","venue":"Eko Hotel","startsAt":"2027-02-05T17:00:00Z"}'
```

Copy the `id` from the answer: that is `EVENT_ID`. The event is a draft.

## 3. Add a ticket tier → 201

```bash
curl -X POST http://localhost:3000/api/events/EVENT_ID/tiers \
  -H "content-type: application/json" -H "x-user-id: organizer-1" \
  -d '{"name":"General","priceCents":500000,"capacity":100}'
```

Copy the tier `id`: that is `TIER_ID`.

## 4. Publish the event → 200

```bash
curl -X POST http://localhost:3000/api/events/EVENT_ID/publish -H "x-user-id: organizer-1"
```

To take it off the public list again:

```bash
curl -X POST http://localhost:3000/api/events/EVENT_ID/unpublish -H "x-user-id: organizer-1"
```

## 5. Search published events (anyone) → 200

```bash
curl "http://localhost:3000/api/events"
curl "http://localhost:3000/api/events?q=tech&city=lagos&maxPriceCents=600000&sort=price"
```

Query parameters: `q`, `city`, `from`, `to`, `maxPriceCents`, `onlyAvailable` (`true` or `false`) and `sort` (`date`, `price` or `availability`).

## 6. View one event with its tiers → 200

```bash
curl http://localhost:3000/api/events/EVENT_ID
```

## 7. Book tickets (attendee) → 201

```bash
curl -X POST http://localhost:3000/api/bookings \
  -H "content-type: application/json" -H "x-user-id: attendee-1" \
  -d '{"tierId":"TIER_ID","quantity":2}'
```

The booking is `pending`. Copy its `reference`: that is `REFERENCE`.

## 8. Pay with the mock payment → 200

```bash
curl -X POST http://localhost:3000/api/bookings/REFERENCE/pay \
  -H "content-type: application/json" -H "x-user-id: attendee-1" \
  -d '{"paymentToken":"tok_success"}'
```

The booking becomes `paid`. To see a declined card (HTTP 402, `PAYMENT_DECLINED`, booking stays `pending`), book again and use:

```bash
curl -X POST http://localhost:3000/api/bookings/REFERENCE/pay \
  -H "content-type: application/json" -H "x-user-id: attendee-1" \
  -d '{"paymentToken":"tok_declined"}'
```

## 9. Look at your booking → 200

```bash
curl http://localhost:3000/api/bookings/REFERENCE -H "x-user-id: attendee-1"
```

## 10. Cancel an unpaid booking → 200

```bash
curl -X POST http://localhost:3000/api/bookings/REFERENCE/cancel -H "x-user-id: attendee-1"
```

The seats go back to the tier. A paid booking cannot be cancelled yet (refunds arrive in Build 8).

## Error codes

| HTTP | Code | When |
|---|---|---|
| 400 | `VALIDATION`, `INVALID_JSON` | Bad or missing input |
| 401 | `UNAUTHENTICATED` | No `x-user-id` header |
| 402 | `PAYMENT_DECLINED` | The mock card was declined |
| 403 | `FORBIDDEN` | Not your event or booking |
| 404 | `NOT_FOUND` | Unknown id or reference (or a draft event you may not see) |
| 409 | `SOLD_OUT`, `INVALID_STATE`, `INVALID_TRANSITION` | The request clashes with the current state |
