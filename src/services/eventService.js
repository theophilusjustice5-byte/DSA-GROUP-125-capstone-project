// Business rules for events and tiers. The repository is passed in; it is never imported.

import { DomainError } from '../domain/errors.js';
import { newId } from '../domain/ids.js';
import { requireText, requireWholeNumber } from '../domain/inventory.js';
import { searchEvents, summarizeEvent } from '../domain/eventSearch.js';
import { optionalText, requireIsoDate, requireObject } from '../domain/validation.js';

export function presentEvent(event) {
  const { id, organizerId, title, city, venue, startsAt, status } = event;
  return { id, organizerId, title, city, venue, startsAt, status };
}

export function presentTier(tier) {
  return { ...tier, seatsLeft: tier.capacity - tier.sold };
}

export function createEventService(repository) {
  async function loadEvent(eventId) {
    const event = await repository.getEvent(eventId);
    if (!event) throw new DomainError('NOT_FOUND', 'Event not found');
    return event;
  }

  async function loadOwnEvent(userId, eventId) {
    const event = await loadEvent(eventId);
    if (event.organizerId !== userId) {
      throw new DomainError('FORBIDDEN', 'Only the organizer of this event can do that');
    }
    return event;
  }

  return {
    // S02
    async createEvent(userId, body) {
      const input = requireObject(body);
      const event = {
        id: newId(),
        organizerId: userId,
        title: requireText(input.title, 'Title'),
        city: requireText(input.city, 'City'),
        venue: optionalText(input.venue, 'venue'),
        startsAt: requireIsoDate(input.startsAt, 'startsAt'),
        status: 'draft',
      };
      await repository.saveEvent(event);
      return presentEvent(event);
    },

    // S03
    async addTier(userId, eventId, body) {
      await loadOwnEvent(userId, eventId);
      const input = requireObject(body);
      const tier = {
        id: newId(),
        eventId,
        name: requireText(input.name, 'Tier name'),
        priceCents: requireWholeNumber(input.priceCents, 'priceCents', 0),
        capacity: requireWholeNumber(input.capacity, 'capacity', 1),
        sold: 0,
      };
      await repository.saveTier(tier);
      return presentTier(tier);
    },

    // S04
    async publish(userId, eventId) {
      const event = await loadOwnEvent(userId, eventId);
      const tiers = await repository.listTiersByEvent(eventId);
      if (tiers.length === 0) {
        throw new DomainError('INVALID_STATE', 'Add at least one ticket tier before publishing');
      }
      event.status = 'published';
      await repository.saveEvent(event);
      return presentEvent(event);
    },

    async unpublish(userId, eventId) {
      const event = await loadOwnEvent(userId, eventId);
      event.status = 'draft';
      await repository.saveEvent(event);
      return presentEvent(event);
    },

    // One event with its tiers. A draft is only visible to its organizer.
    async getEvent(userId, eventId) {
      const event = await loadEvent(eventId);
      if (event.status !== 'published' && event.organizerId !== userId) {
        throw new DomainError('NOT_FOUND', 'Event not found');
      }
      const tiers = await repository.listTiersByEvent(eventId);
      return { ...presentEvent(event), tiers: tiers.map(presentTier) };
    },

    // S05: published events only. Filtering and sorting come from src/domain/eventSearch.js.
    async searchPublished(criteria = {}, sortBy = 'date') {
      const events = (await repository.listEvents()).filter((event) => event.status === 'published');
      const summaries = [];
      for (const event of events) {
        summaries.push(summarizeEvent(event, await repository.listTiersByEvent(event.id)));
      }
      return searchEvents(summaries, criteria, sortBy);
    },
  };
}
