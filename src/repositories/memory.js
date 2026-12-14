// The in-memory repository. It only reads and writes data: no business decisions.
// Every method is async so that Build 5 can swap this file for SQLite without
// changing any service.
//
// Values are copied on the way in and out. That way a service cannot change
// stored data by accident; it has to call a save method.

const copy = (value) => (value === undefined ? undefined : structuredClone(value));

export function createMemoryRepository() {
  const events = new Map(); // id -> event
  const tiers = new Map(); // id -> tier
  const bookings = new Map(); // reference -> booking

  return {
    async saveEvent(event) {
      events.set(event.id, copy(event));
      return copy(event);
    },
    async getEvent(id) {
      return copy(events.get(id));
    },
    async listEvents() {
      return [...events.values()].map(copy);
    },

    async saveTier(tier) {
      tiers.set(tier.id, copy(tier));
      return copy(tier);
    },
    async getTier(id) {
      return copy(tiers.get(id));
    },
    async listTiersByEvent(eventId) {
      return [...tiers.values()].filter((tier) => tier.eventId === eventId).map(copy);
    },

    async saveBooking(booking) {
      bookings.set(booking.reference, copy(booking));
      return copy(booking);
    },
    async getBookingByReference(reference) {
      return copy(bookings.get(reference));
    },
  };
}
