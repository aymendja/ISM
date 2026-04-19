// =============================================================================
// src/auth/services/session.service.ts
// JWT access token creation and server-side session management
// =============================================================================

import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { AUTH_CONFIG } from '../../config/auth.config';
import { AuthRepository } from '../repositories/auth.repository';
import {
  AuthLevel,
  JWTPayload,
  SessionTokens,
  AuthError,
} from '../types/auth.types';



export class SessionService {
  constructor(private readonly repo: AuthRepository) {}

// --------------------------------------------------------------------------
// Create a new session
// --------------------------------------------------------------------------
  async createSession(
    identity_id: string,
    username: string,
    auth_level: AuthLevel,
    ip_address?: string,
    user_agent?: string,
  ): Promise<SessionTokens> { 
    const jti = crypto.randomUUID();
    const expiryMs = AUTH_CONFIG.session.accessTokenExpiryMinutes * 60 * 1000;
    const expires_at = new Date(Date.now() + expiryMs);

    // Persist session record (enables server-side revocation)
    await this.repo.createSession(
        identity_id,
        jti,
        auth_level,
        expires_at,
        ip_address,
        user_agent,
    );

    // create and sign JWT
    const payload: Omit<JWTPayload, 'iat' | 'exp'> = {
      sub: identity_id,
      jti,
      username,
      auth_level,
      iss: AUTH_CONFIG.session.issuer,
      aud: AUTH_CONFIG.session.audience,
    };

    const access_token = jwt.sign(payload, AUTH_CONFIG.session.secret, {
      expiresIn: `${AUTH_CONFIG.session.accessTokenExpiryMinutes}m`,
    });

    return {
      access_token,
      expires_at,
      identity_id,
      username,
      auth_level,
    }
  }

// --------------------------------------------------------------------------
// Verify a session token
// Checks JWT signature AND database record (not revoked, not expired)
// --------------------------------------------------------------------------
  async verifySession(token: string): Promise<JWTPayload> {
    // 1. Verify JWT signature and expiry
    let decoded: JWTPayload;
    try {
      decoded = jwt.verify(token, AUTH_CONFIG.session.secret, {
        issuer: AUTH_CONFIG.session.issuer,
        audience: AUTH_CONFIG.session.audience,
      }) as JWTPayload;
    } catch (err) {
      if (err instanceof jwt.TokenExpiredError) {
        throw new AuthError('Session has expired. Please log in again.', 'SESSION_EXPIRED', 401);
      }
      throw new AuthError('Invalid or malformed token.', 'INVALID_TOKEN', 401);
    }

    // 2. look up session in database
    const session = await this.repo.findSessionByJti(decoded.jti);
    if (!session) { throw new AuthError('Session not found.', 'SESSION_NOT_FOUND', 401); }

    // 3. check revocation
    if (session.is_revoked) { throw new AuthError('Session has been revoked.', 'SESSION_REVOKED', 401); }

    // 4. check db-level expiry
    if (session.expires_at < new Date()) { throw new AuthError('Session has expired.', 'SESSION_EXPIRED', 401); }

    return decoded;
  }

// --------------------------------------------------------------------------
// Revocation
// --------------------------------------------------------------------------
  async revokeCurrentSession(jti: string): Promise<void> {
    await this.repo.revokeSession(jti, 'user_logout');
  }

  async revokeAllSessions(identity_id: string): Promise<number | null> {
    return await this.repo.revokeAllUserSessions(identity_id, 'admin_revoke_all');
  }

  async getActiveSessions(identity_id: string) {
    return this.repo.getActiveSessions(identity_id);
  }
}

