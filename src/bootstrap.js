// The one place that connects the layers: repository -> services -> routes -> server.
// Tests call createApplication() to get a fresh server with empty data each time.

import { createAppServer } from './http/app.js';
import { Router } from './http/router.js';
import { registerApiRoutes } from './http/routes.js';
import { createMemoryRepository } from './repositories/memory.js';
import { createBookingService } from './services/bookingService.js';
import { createEventService } from './services/eventService.js';
import { createMockPaymentGateway } from './lib/mockPaymentGateway.js';

export function createApplication({
  repository = createMemoryRepository(),
  paymentGateway = createMockPaymentGateway(),
  publicDirectory,
} = {}) {
  const eventService = createEventService(repository);
  const bookingService = createBookingService({ repository, paymentGateway });
  const router = registerApiRoutes(new Router(), { eventService, bookingService });
  const server = createAppServer({ router, ...(publicDirectory ? { publicDirectory } : {}) });
  return { server, repository, paymentGateway };
}
