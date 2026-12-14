// Business rules for bookings and payment. The repository and the payment
// gateway are passed in; they are never imported.

import { DomainError } from '../domain/errors.js';
import { newId, referenceCode } from '../domain/ids.js';
import { MAX_TICKETS_PER_BOOKING } from '../domain/inventory.js';
import { assertTransition } from '../domain/bookingStateMachine.js';
import { requireObject } from '../domain/validation.js';

export function presentBooking(booking) {
  const { id, reference, userId, tierId, quantity, amountCents, status, createdAt, paidAt } = booking;
  return { id, reference, userId, tierId, quantity, amountCents, status, createdAt, ...(paidAt ? { paidAt } : {}) };
}

export function createBookingService({ repository, paymentGateway }) {
  async function loadOwnBooking(userId, reference) {
    const booking = await repository.getBookingByReference(reference);
    if (!booking) throw new DomainError('NOT_FOUND', 'Booking not found');
    if (booking.userId !== userId) {
      throw new DomainError('FORBIDDEN', 'This booking belongs to someone else');
    }
    return booking;
  }

  return {
    // S06
    async book(userId, body) {
      const { tierId, quantity } = requireObject(body);
      if (typeof tierId !== 'string' || tierId.trim() === '') {
        throw new DomainError('VALIDATION', 'tierId is required');
      }
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_TICKETS_PER_BOOKING) {
        throw new DomainError('VALIDATION', `quantity must be between 1 and ${MAX_TICKETS_PER_BOOKING}`);
      }

      const tier = await repository.getTier(tierId);
      const event = tier && (await repository.getEvent(tier.eventId));
      // A draft event is invisible to attendees, so its tiers cannot be booked.
      if (!tier || event?.status !== 'published') {
        throw new DomainError('NOT_FOUND', 'Ticket tier not found');
      }

      const left = tier.capacity - tier.sold;
      if (left < quantity) {
        const message = left === 0 ? `${tier.name} is sold out` : `Only ${left} ticket(s) left in ${tier.name}`;
        throw new DomainError('SOLD_OUT', message, { seatsLeft: left });
      }

      let reference;
      do {
        reference = referenceCode();
      } while (await repository.getBookingByReference(reference));

      tier.sold += quantity;
      await repository.saveTier(tier);

      const booking = {
        id: newId(),
        reference,
        userId,
        tierId,
        quantity,
        amountCents: tier.priceCents * quantity,
        status: 'pending',
        createdAt: new Date().toISOString(),
      };
      await repository.saveBooking(booking);
      return presentBooking(booking);
    },

    async getBooking(userId, reference) {
      return presentBooking(await loadOwnBooking(userId, reference));
    },

    // S07. The order matters: check everything BEFORE any money moves.
    async pay(userId, reference, body) {
      const { paymentToken } = requireObject(body);
      if (typeof paymentToken !== 'string' || paymentToken.trim() === '') {
        throw new DomainError('VALIDATION', 'paymentToken is required');
      }

      const booking = await loadOwnBooking(userId, reference);
      assertTransition(booking.status, 'paid'); // paid, cancelled... -> INVALID_TRANSITION, no charge

      const result = await paymentGateway.charge({
        token: paymentToken,
        amountCents: booking.amountCents,
        reference: booking.reference,
      });
      if (!result.approved) {
        // The booking is left exactly as it was (pending), so the attendee can try again.
        throw new DomainError('PAYMENT_DECLINED', 'The card was declined', { reason: result.reason });
      }

      booking.status = 'paid';
      booking.paidAt = new Date().toISOString();
      await repository.saveBooking(booking);
      return presentBooking(booking);
    },

    // Unpaid bookings only for now. Refunds for paid bookings arrive in Build 8.
    async cancel(userId, reference) {
      const booking = await loadOwnBooking(userId, reference);
      assertTransition(booking.status, 'cancelled'); // cancelled, refunded, checked_in -> INVALID_TRANSITION
      if (booking.status !== 'pending') {
        throw new DomainError('INVALID_STATE', 'Only unpaid bookings can be cancelled for now');
      }

      const tier = await repository.getTier(booking.tierId);
      tier.sold -= booking.quantity; // give the seats back
      await repository.saveTier(tier);

      booking.status = 'cancelled';
      await repository.saveBooking(booking);
      return presentBooking(booking);
    },
  };
}
