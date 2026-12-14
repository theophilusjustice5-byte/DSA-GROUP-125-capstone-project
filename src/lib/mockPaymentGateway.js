// A pretend payment company. No real money moves, and it never sees a card
// number: the client sends a token instead.
//
//   tok_success  -> the charge works
//   anything else (for example tok_declined) -> the card is declined
//
// `charges` lists every successful charge, so a test can prove that paying
// twice only charged once.

export function createMockPaymentGateway() {
  const charges = [];

  return {
    charges,
    async charge({ token, amountCents, reference }) {
      if (!Number.isInteger(amountCents) || amountCents < 0) {
        throw new TypeError('amountCents must be a whole number of cents');
      }
      if (token !== 'tok_success') {
        return { approved: false, reason: 'card_declined' };
      }
      const charge = { chargeId: `ch_mock_${charges.length + 1}`, reference, amountCents };
      charges.push(charge);
      return { approved: true, chargeId: charge.chargeId };
    },
  };
}
