// =============================================================================
// src/auth/services/auth.service.ts
// Orchestrates the full authentication flow:
//   login → [email OTP] → [TOTP] → [security question] → session
// Also handles: account provisioning, password change, MFA setup, admin ops
// =============================================================================

import crypto from 'crypto';
import bcrypt from 'bcrypt';
import { AUTH_CONFIG } from '../../config/auth.config';
import { AuthRepository } from '../repositories/auth.repository';
import { PasswordService  } from './password.services';
import { MFAService } from './mfa.services';
import { SessionService } from './session.services';
import { AuditService } from './audit.services';

import {
  AuthLevel,
  AuthError,  
  ProvisionAccountRequest,
  IdentityContext,
} from '../types/auth.types';


export class AuthService {
  constructor(
    private readonly repo: AuthRepository,
    private readonly passwordService: PasswordService,
    private readonly mfaService: MFAService,
    private readonly sessionService: SessionService,
    private readonly auditService: AuditService,
  ) {}

// ==========================================================================
// ACCOUNT PROVISIONING
// Called by admin when creating a new identity account
// ==========================================================================
  // determine default auth level
  private async determineAuthLevel(identity: IdentityContext): Promise<AuthLevel> {
    const { identity_type, sub_category, nationality } = identity;
    if (sub_category  === 'international_exchange') return 'L2';
    if (identity_type === 'student') return 'L1';
    if (identity_type === 'faculty') return 'L2';
    if (sub_category  === 'temporary') return 'L1';
    if (identity_type === 'staff') return 'L2';
    if (identity_type === 'external') return 'L1';
    return 'L1';
  }

  async adminProvisionAccount(
    request: ProvisionAccountRequest,
    provisioned_by: string,
  ): Promise<void> {
    const { identity_id, username, temporary_password } = request;

    // Get identity context to validate the temporary password against policy
    const identity = await this.repo.getIdentityContext(identity_id);
    if (!identity) { throw new AuthError('Identity not found.', "ACCOUNT_NOT_FOUND", 404); }

    // Determine auth level if not explicitly proviede
    const auth_level = request.auth_level ?? (await this.determineAuthLevel(identity));

    // Validate temporary password policy
    const policyResult = this.passwordService.validatePolicy(
      temporary_password,
      identity,
      username,
    );

    if (!policyResult.valid) { throw new AuthError( policyResult.errors.join(' '), 'PASSWORD_POLICY_VIOLATION', 422); }

    // create account record
    await this.repo.createAccount(identity_id, username, auth_level);

    // hash and save the temporary password
    const hash = await this.passwordService.hash(temporary_password);
    await this.repo.savePassword(identity_id, hash);

    // log event
    await this.auditService.accountProvisioned(identity_id, username, provisioned_by);
  }
  
// ==========================================================================
// STEP 1 — PASSWORD AUTHENTICATION
// ==========================================================================
  async login(request: LoginRequest): Promise<LoginStep1Response> {
    const {username, password, ip_address, user_agent} = request;

    // fetch account
    const account = await this.repo.findAccountByUsername(username);

    if (!account) { 
      await this.auditService.loginFailed(username, 'username_not_found', ip_address);
      throw new AuthError('Invalid username or password.', 'INVALID_CREDENTIALS', 401);
    }

    // check if account is locked
    if (account.is_locked) {
      if (account.locked_until && account.locked_until <= new Date()) {
        await this.repo.unlockAccount(account.identity_id);
        await this.auditService.accountUnlocked(account.identity_id, username, 'auto_unlock');
      } else {
        await this.auditService.loginFailed(username, 'account_locked', ip_address, user_agent, account?.identity_id);
        const until = account.locked_until  
          ? ` until ${account.locked_until?.toISOString()}` : ' permanently';
        throw new AuthError (`Account is locked ${until}. contact your system admin.`, "ACCOUNT_LOCKED", 423);
      }
    }

    // verify identity is active
    const identity = await this.repo.getIdentityContext(account.identity_id);
    if (!identity) { throw new AuthError('Identity record not found.', 'ACCOUNT_NOT_FOUND', 404) };

    // verify password if 5 failed attempts lock
    const currentPwd = await this.repo.getCurrentPassword(account.identity_id);
    const passwordValid = currentPwd
      ? await this.passwordService.verify(password, currentPwd.password_hash)
      : false;
    
    if (!passwordValid) {
      const newFailCount = account.failed_attempts + 1;
      const shouldLock = newFailCount >= AUTH_CONFIG.password.maxFailedAttempts;
      const lockedUntil = shouldLock
        ? new Date(Date.now() + AUTH_CONFIG.password.lockDurationMinutes * 60 * 1000)
        : undefined;
      const lockReason = shouldLock ? 'exceeded_max_failed_attempts' : undefined;

      await this.repo.incrementFailedAttempts(
        account.identity_id,
        shouldLock,
        lockedUntil,
        lockReason,
      );

      await this.auditService.loginFailed(username, 'invalid_password', ip_address, user_agent, account.identity_id) 

      if (shouldLock) { 
        await this.auditService.accountLocked(account.identity_id, username, lockedUntil!, ip_address)
        throw new AuthError(
          `Account locked for ${AUTH_CONFIG.password.lockDurationMinutes} minutes after too many failed attempts.`,
          'ACCOUNT_LOCKED',
          423
        );
      }

      const remaining = AUTH_CONFIG.password.maxFailedAttempts - newFailCount;
      throw new AuthError (
        `Invalid username or password. ${remaining} attempt(s) remaining.`,
        `INVALID_CREDENTIALS`,
        400
      )
    }

    // passowrd is valid - reset failure counter
    await this.repo.resetFailedAttempts(account.identity_id, ip_address);

    // Handle first login ---------------------------
    if (account.is_first_login) {
      const challenge = await this.repo.createChallenge(
        account.identity_id,
        true,
        ip_address,
        user_agent,
      )

      await this.repo.addCompletedStep(challenge.challenge_id, 'password');

      await this.auditService.firstLogin(account.identity_id, username, ip_address);

      return {
        status: 'password_change_required',
        challenge_id: challenge.challenge_id,
      }
    }

    // L1: password only create session immediately ---------------------------
    if (account.auth_level === 'L1') {
      const session = await this.sessionService.createSession(account.identity_id, username, 'L1', ip_address, user_agent);

      await this.auditService.loginSuccess(account.identity_id, username, ip_address, user_agent);

      await this.auditService.sessionCreated(account.identity_id, username, ip_address, user_agent);

      return { status: 'session_created', session }
    }

    // L2/L3/L4: create challenge (send email OTP) ---------------------------
  }



}