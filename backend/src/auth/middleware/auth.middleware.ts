// =====================================================================
// src/auth/middleware/auth.middleware.ts
// =====================================================================

import { Request, Response, NextFunction } from 'express';
import { JWTPayload, AuthLevel } from '../types/auth.types';
import { SessionService } from '../services/session.services';


// Attach decoded JWT payload to every authenticated request
declare global {
  namespace Express {
    interface Request {
      auth?: JWTPayload;
    }
  }
}

// ------------------------------------------------------------------
// requireAuth — verifies JWT and attaches payload to req.auth
// ------------------------------------------------------------------
export function requireAuth(sessionService: SessionService) {

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const authHeader = req.headers.authorization;

      if (!authHeader?.startsWith('Bearer ')) {
        res.status(401).json({ error: "missing or invalid authorization token."});
        return;
      }

      const token = authHeader.split(' ')[1];
      const payload = await sessionService.verifySession(token);
      req.auth = payload;
      next()

    } catch (err) {
      res.status(401).json({ error: 'authentication failed'})
    }
  }
}


// --------------------------------------------------------------------------
// requireLevel — enforces a minimum auth level
// e.g. requireLevel('L3') allows L3 and L4 through
// --------------------------------------------------------------------------
const LEVEL_ORDER: Record<AuthLevel, number> = { L1: 1, L2: 2, L3: 3, L4: 4 };

export function requireLevel(minimum: AuthLevel) {
  return (req: Request, res: Response, next: NextFunction): void => {

    if (!req.auth) {
      res.status(401).json({ error: 'Not authenticated.' });
      return;
    }

    if (LEVEL_ORDER[req.auth.auth_level] < LEVEL_ORDER[minimum]) {
      res.status(403).json({ error: 'This resource requires authentication level ${minimum} or higher.', code: 'FORBIDDEN' })
      return;
    }

    next();
  }
}