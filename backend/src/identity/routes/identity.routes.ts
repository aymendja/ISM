// src/routes/identity.routes.ts


import { Router } from 'express';
import { IdentityController } from '../controllers/identity.controller';

export function buildIdentityRouter(controller: IdentityController): Router {
  const router = Router();

  // ┌─────────────────────────────────────────────────────────────────────────┐
  // │  ROUTE TABLE                                                            │
  // │                                                                         │
  // │  POST   /api/identities                  Create new identity            │
  // │  POST   /api/identities/:id/upgrade      Upgrade to a new role/type     │
  // │  GET    /api/identities                  Search / list identities       │
  // │  GET    /api/identities/:id              Get full profile               │
  // │  PATCH  /api/identities/:id              Update core/detail fields      │
  // │  PATCH  /api/identities/:id/status       Change lifecycle status        │
  // │  GET    /api/identities/:id/history      Field-change audit log         │
  // │  GET    /api/identities/:id/status-history  Status transition log       │
  // └─────────────────────────────────────────────────────────────────────────┘

  router.post('/', controller.create);
  router.get('/', controller.search);
  router.post('/:id/upgrade', controller.upgrade);
  router.get('/:id', controller.getById);
  router.patch('/:id', controller.update);
  router.patch('/:id/status', controller.changeStatus);
  router.get('/:id/history', controller.getHistory);
  router.get('/:id/status-history', controller.getStatusHistory);
  router.delete('/:id', controller.delete);

  return router;
}