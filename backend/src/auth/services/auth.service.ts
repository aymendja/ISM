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
import type { EmailSender } from './mfa.services';
import { SessionService } from './session.services';
import { AuditService } from './audit.services';

import {
  AuthLevel,
  AuthError,  
  ProvisionAccountRequest,
  IdentityContext,
  LoginRequest,
  LoginStep1Response,
  MFAStep,
  MFAStepResponse,
  FirstLoginPasswordChangeRequest,
  ChangePasswordRequest,
} from '../types/auth.types';


export class AuthService {
  constructor(
    private readonly repo: AuthRepository,
    private readonly passwordService: PasswordService,
    private readonly mfaService: MFAService,
    private readonly emailSender: EmailSender,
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

    // Determine auth level if not explicitly provided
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
          ? ` until ${account.locked_until}` : ' permanently';
        throw new AuthError (`Account is locked ${until}. contact your system admin.`, "ACCOUNT_LOCKED", 423);
      }
    }

    // verify identity is active (exit in the ISM)
    const identity = await this.repo.getIdentityContext(account.identity_id);
    if (!identity) { throw new AuthError('Identity record not found.', 'ACCOUNT_NOT_FOUND', 404) };

    // verify password and if 5 failed attempts lock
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

      if (newFailCount === 2) {
        const identityCtx = await this.repo.getIdentityContext(account.identity_id);
        if (identityCtx?.personal_email) {
          this.emailSender
            .sendLoginWarning(
              identityCtx.personal_email,
              account.username,
              AUTH_CONFIG.password.maxFailedAttempts - newFailCount,
            )
            .catch(console.error)
        }
      }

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
    const challenge = await this.repo.createChallenge(account.identity_id, false, ip_address, user_agent);
    
    await this.repo.addCompletedStep(challenge.challenge_id, 'password');

    // send OTP to email
    await this.mfaService.sendEmailOTP(
      account.identity_id,
      username,
      identity.personal_email,
      'login',
      challenge.challenge_id
    );

    await this.auditService.mfaEmailOTPSent(account.identity_id, username);

    return {
      status: 'mfa_required', 
      challenge_id: challenge.challenge_id,
      next_step: 'email_otp',
    };
  }

// ==========================================================================
// FIRST LOGIN - Foreced password change
// ==========================================================================
  async completeFirstLoginPasswordChange(
    request: FirstLoginPasswordChangeRequest,
  ): Promise<MFAStepResponse> {
    const { challenge_id, new_password, current_password} = request;

    const challenge = await this.validateChallenge(challenge_id, ['password']);
    if (!challenge.requires_password_change) {
      throw new AuthError('this challange does not require a password change', 'INVALID_STEP_ORDER', 400);
    }

    const account = await this.getAccountOrThrow(challenge.identity_id);

    const identity = await this.getIdentityContextOrThrow(challenge.identity_id);

    // Change password (validates policy + history)
    await this.passwordService.userChangePassword(challenge.identity_id, account.username, new_password, current_password)

    await this.repo.markFirstLoginComplete(challenge.identity_id);

    await this.repo.addCompletedStep(challenge_id, 'password_change');

    await this.auditService.passwordChanged(challenge.identity_id, account.username, challenge.ip_address ?? undefined);

    // IF (L1), create session
    if (account.auth_level === 'L1') {
      const session = await this.sessionService.createSession(
        account.identity_id,
        account.username,
        'L1',
        challenge.ip_address ?? undefined,
        challenge.user_agent ?? undefined,
      );
      await this.repo.deleteChallenge(challenge_id);
      await this.auditService.loginSuccess(account.identity_id, account.username);
      return {
        status: 'session_created',
        session
      };
    }

    // send email OTP for L2+ users after password change
    await this.mfaService.sendEmailOTP(
      challenge.identity_id,
      account.username,
      'test@gmail.com',
      'login',
      challenge_id,
    );
    await this.auditService.mfaEmailOTPSent(challenge.identity_id, account.username);
    return {
      status: 'next_step',
      challenge_id,
      next_step: 'email_otp',
    };
  }
  
// ==========================================================================
// STEP 2 — EMAIL OTP VERIFICATION
// ==========================================================================
  async verifyEmailOTP(
    challenge_id: string,
    otp: string,
    ip_address?: string,
  ): Promise<MFAStepResponse> {
    const challenge = await this.validateChallenge(challenge_id, ['password']);
    const account = await this.getAccountOrThrow(challenge.identity_id);

  try {
    await this.mfaService.verifyEmailOTP(challenge.identity_id, 'login', otp);
  } catch (err) {
    await this.auditService.mfaEmailOTPFailed(challenge.identity_id, account.username, ip_address);
    throw err;
  }

  await this.repo.addCompletedStep(challenge_id, 'email_otp');
  await this.auditService.mfaEmailOTPVerified(challenge.identity_id, account.username, ip_address);

  // L2 complete — create session
  if (account.auth_level === 'L2') {
    return this.finalizeSession(challenge, account, 'L2');
  }

  // L3/L4 — check if TOTP is set up
  const totp = await this.repo.getTOTP(challenge.identity_id);
  if (!totp?.is_verified) {
    // TOTP not yet configured — initiate setup
    const setupData = await this.mfaService.initiateTOTPSetup(
      challenge.identity_id, account.username,
    );
    await this.auditService.mfaTOTPSetup(challenge.identity_id, account.username);
    return {
      status: 'setup_required',
      challenge_id,
      next_step: 'totp',
      totp_setup: setupData,
    };
  }

  return { status: 'next_step', challenge_id, next_step: 'totp' };
}

// ==========================================================================
// STEP 3 — TOTP VERIFICATION
// ==========================================================================
  async verifyTOTP(
    challenge_id: string,
    totp_token: string,
    ip_address?: string,
  ): Promise<MFAStepResponse> {
    const challenge = await this.validateChallenge(challenge_id, ['password', 'email_otp']);
    const account = await this.getAccountOrThrow(challenge.identity_id);

    try {
      await this.mfaService.verifyTOTP(challenge.identity_id, totp_token);
    } catch (err) {
      await this.auditService.mfaTOTPFailed(challenge.identity_id, account.username, ip_address);
      throw err;
    }

    await this.repo.addCompletedStep(challenge_id, 'totp');
    await this.auditService.mfaTOTPVerified(challenge.identity_id, account.username, ip_address);

    // L3 complete — create session
    if (account.auth_level === 'L3') {
      return this.finalizeSession(challenge, account, 'L3');
    }

    // L4 — move to security question
    const question = await this.repo.getActiveSecurityQuestion(challenge.identity_id);
    if (!question) {
      // Security question not yet configured
      return {
        status: 'setup_required',
        challenge_id,
        next_step: 'security_question',
      };
    }

    return { status: 'next_step', challenge_id, next_step: 'security_question' };
  }
// ==========================================================================
// STEP 4 — SECURITY QUESTION (L4 only)
// ==========================================================================
    async verifySecurityQuestion(
    challenge_id: string,
    answer: string,
    ip_address?: string,
  ): Promise<MFAStepResponse> {
    const challenge = await this.validateChallenge(challenge_id, ['password', 'email_otp', 'totp']);
    const account = await this.getAccountOrThrow(challenge.identity_id);

    try {
      await this.mfaService.verifySecurityQuestion(challenge.identity_id, answer);
    } catch (err) {
      await this.auditService.mfaSecurityQuestionFailed(
        challenge.identity_id, account.username, ip_address,
      );
      throw err;
    }

    await this.repo.addCompletedStep(challenge_id, 'security_question');
    await this.auditService.mfaSecurityQuestionVerified(
      challenge.identity_id, account.username, ip_address,
    );

    return this.finalizeSession(challenge, account, 'L4');
  }

// ==========================================================================
// TOTP CONFIRMATION (during setup flow)
// ==========================================================================
  async confirmTOTPSetup(challenge_id: string, totp_token: string): Promise<MFAStepResponse> {
    const challenge = await this.validateChallenge(challenge_id, ['password', 'email_otp']);
    const account = await this.getAccountOrThrow(challenge.identity_id);

    await this.mfaService.confirmTOTPSetup(challenge.identity_id, totp_token);
    await this.repo.addCompletedStep(challenge_id, 'totp');
    await this.auditService.mfaTOTPVerified(challenge.identity_id, account.username);

    if (account.auth_level === 'L3') {
      return this.finalizeSession(challenge, account, 'L3');
    }

    return { status: 'next_step', challenge_id, next_step: 'security_question' };
  }

// ==========================================================================
// SECURITY QUESTION SETUP (during first L4 login)
// ==========================================================================
  async setupSecurityQuestion(
    challenge_id: string,
    question: string,
    answer: string,
  ): Promise<MFAStepResponse> {
    const challenge = await this.validateChallenge(challenge_id, ['password', 'email_otp', 'totp']);
    const account = await this.getAccountOrThrow(challenge.identity_id);

    await this.mfaService.setupSecurityQuestion(challenge.identity_id, question, answer);
    await this.auditService.mfaSecurityQuestionSet(challenge.identity_id, account.username);

    await this.mfaService.verifySecurityQuestion(challenge.identity_id, answer);
    await this.repo.addCompletedStep(challenge_id, 'security_question');

    return this.finalizeSession(challenge, account, 'L4');
  }

// ==========================================================================
// AUTHENTICATED ACTIONS
// ==========================================================================
    /** Self-service password change (user must provide current password) */
  async changePassword(
    identity_id: string,
    request: ChangePasswordRequest,
    ip_address?: string,
  ): Promise<void> {
    const account = await this.getAccountOrThrow(identity_id);

    await this.passwordService.userChangePassword(
      identity_id,
      account.username,
      request.new_password,
      request.current_password,
    );

    // Revoke all other sessions (password change = new security context)
    await this.sessionService.revokeAllSessions(identity_id);
    await this.auditService.passwordChanged(identity_id, account.username, ip_address);

    const identity = await this.repo.getIdentityContext(identity_id);
    if (identity?.personal_email) {
      this.emailSender
        .sendPasswordChangeNotification(identity.personal_email, account.username, false)
        .catch(console.error)
    }

  }

  async logout(identity_id: string, jti: string): Promise<void> {
    const account = await this.getAccountOrThrow(identity_id);
    await this.sessionService.revokeCurrentSession(jti);
    await this.auditService.sessionRevoked(identity_id, account.username, 'user_logout');
  }

  async getActiveSessions(identity_id: string) {
    return this.sessionService.getActiveSessions(identity_id);
  }

  /** Returns the security question text so the UI can display it */
  async getSecurityQuestion(identity_id: string): Promise<string> {
    return this.mfaService.getSecurityQuestion(identity_id);
  }

// ==========================================================================
// ADMIN OPERATIONS
// ==========================================================================
  async adminUnlockAccount(
    target_identity_id: string,
    reason: string,
    admin_id: string,
  ): Promise<void> {
    const account = await this.getAccountOrThrow(target_identity_id);
    await this.repo.unlockAccount(target_identity_id);
    await this.auditService.accountUnlocked(target_identity_id, account.username, admin_id);
  }

  async adminChangeAuthLevel(
    target_identity_id: string,
    new_level: AuthLevel,
    admin_id: string,
  ): Promise<void> {
    const account = await this.getAccountOrThrow(target_identity_id);
    const current_level = account.auth_level;

    // Auth level can only be upgraded, never downgraded (spec: no downgrade)
    const levels: AuthLevel[] = ['L1', 'L2', 'L3', 'L4'];
    if (levels.indexOf(new_level) < levels.indexOf(current_level)) {
      throw new AuthError(
        `Cannot downgrade auth level from ${current_level} to ${new_level}.`,
        'FORBIDDEN',
        403,
      );
    }

    await this.repo.updateAuthLevel(target_identity_id, new_level);
    await this.auditService.log({
      identity_id: target_identity_id,
      username: account.username,
      event_type: 'account_provisioned',
      event_detail: { action: 'auth_level_changed', from: current_level, to: new_level, by: admin_id },
      success: true,
    });

    // Revoke existing sessions — user must re-authenticate with new level
    await this.sessionService.revokeAllSessions(target_identity_id);
  }

  async adminResetPassword(
    target_identity_id: string,
    new_temporary_password: string,
    admin_id: string,
  ): Promise<void> {
    const account = await this.getAccountOrThrow(target_identity_id);

    // Change password without requiring current password
    await this.passwordService.adminResetPassword(
      target_identity_id,
      account.username,
      new_temporary_password,
    );

    // Force re-login
    await this.repo.markFirstLoginComplete(target_identity_id); // reset to force change
    // Note: we set is_first_login back to TRUE manually for a forced reset
    await this.pool_updateFirstLogin(target_identity_id, true);

    await this.sessionService.revokeAllSessions(target_identity_id);
    await this.auditService.passwordChanged(target_identity_id, account.username);

    const identity = await this.repo.getIdentityContext(target_identity_id);
    if (identity?.personal_email) {
      this.emailSender
        .sendPasswordChangeNotification(identity.personal_email, account.username, true)
        .catch(console.error)
    }
  }

  private async pool_updateFirstLogin(identity_id: string, value: boolean): Promise<void> {
    // Direct query because the repo only has markFirstLoginComplete(false)
    await this.repo['pool'].query(
      `UPDATE auth_accounts SET is_first_login = $2, updated_at = NOW() WHERE identity_id = $1`,
      [identity_id, value],
    );
  }

  async adminGetAuditLog(identity_id: string, limit = 100, offset = 0) {
    return this.auditService.getAccountAuditLog(identity_id, limit, offset);
  }

  async adminListAccounts(limit: number, offset: number) {
    const [accounts, total] = await Promise.all([
      this.repo.getAllAccounts(limit, offset),
      this.repo.countAllAccounts(),
    ]);
    return { accounts, total, limit, offset };
  }

  async adminDeleteAccount(
  target_identity_id: string,
  admin_id: string,
  ): Promise<void> {
    const account = await this.getAccountOrThrow(target_identity_id);
    
    // Revoke all sessions first so any live tokens stop working immediately
    await this.sessionService.revokeAllSessions(target_identity_id);
    
    // Write audit log BEFORE deleting — after deletion identity_id becomes NULL
    await this.auditService.log({
      identity_id:   target_identity_id,
      username:      account.username,
      event_type:    'account_provisioned',       // closest existing type
      event_detail:  { action: 'account_deleted', deleted_by: admin_id },
      success:       true,
    });
  
    await this.repo.deleteAccount(target_identity_id);
  }

  // Admin clears TOTP — user will be prompted to set it up again on next login 
  async adminResetTOTP(
    target_identity_id: string,
    admin_id: string,
  ): Promise<void> {
    const account = await this.getAccountOrThrow(target_identity_id);

    await this.repo.clearTOTP(target_identity_id);

    // Revoke all sessions — next login will go through fresh TOTP setup
    await this.sessionService.revokeAllSessions(target_identity_id);

    await this.auditService.log({
      identity_id:  target_identity_id,
      username:     account.username,
      event_type:   'mfa_totp_setup',
      event_detail: { action: 'totp_reset_by_admin', reset_by: admin_id },
      success:      true,
    });
  }

  // Admin clears security question — user will be prompted to set one on next login 
  async adminResetSecurityQuestion(
    target_identity_id: string,
    admin_id: string,
  ): Promise<void> {
    const account = await this.getAccountOrThrow(target_identity_id);

    await this.repo.clearSecurityQuestion(target_identity_id);

    await this.sessionService.revokeAllSessions(target_identity_id);

    await this.auditService.log({
      identity_id:  target_identity_id,
      username:     account.username,
      event_type:   'mfa_security_question_set',
      event_detail: { action: 'security_question_reset_by_admin', reset_by: admin_id },
      success:      true,
    });
  }

  // Admin updates the email address OTPs are sent to 
  async adminUpdateEmail(
    target_identity_id: string,
    new_email: string,
    admin_id: string,
  ): Promise<void> {
    const account = await this.getAccountOrThrow(target_identity_id);

    // Basic email format check
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(new_email)) {
      throw new AuthError('Invalid email address.', 'INVALID_CREDENTIALS', 400);
    }

    await this.repo.updateIdentityEmail(target_identity_id, new_email.trim().toLowerCase());

    await this.auditService.log({
      identity_id:  target_identity_id,
      username:     account.username,
      event_type:   'account_provisioned',
      event_detail: { action: 'email_updated_by_admin', updated_by: admin_id },
      success:      true,
    });
  }

// ==========================================================================
// PRIVATE HELPERS
// ==========================================================================
  private async validateChallenge(
    challenge_id: string,
    requiredCompletedSteps: MFAStep[],
  ) {
    const challenge = await this.repo.findChallenge(challenge_id);

    if (!challenge) { throw new AuthError('challange not found or has expired. please start the login process again', 'CHALLENGE_EXPIRED', 400); }

    // ensure required preceding steps were completed
    for (const step of requiredCompletedSteps) {
      if (!challenge.completed_steps.includes(step)) {
        throw new AuthError(`stpe ${step} must be completed before this step.`, 'INVALID_STEP_ORDER', 400);
      }
    }

    return challenge;
  }

  private async getAccountOrThrow(identity_id: string) {
    const account = await this.repo.findAccountById(identity_id);
    if (!account) throw new AuthError('auth account not found.', 'ACCOUNT_NOT_FOUND', 404);
    return account;
  }

  private async getIdentityContextOrThrow(identity_id: string) {
    const identity = await this.repo.getIdentityContext(identity_id);
    if (!identity) throw new AuthError('identity not found', 'ACCOUNT_NOT_FOUND', 404);
  }

  private async finalizeSession(
  challenge: { challenge_id: string; identity_id: string; ip_address: string | null; user_agent: string | null },
  account: { identity_id: string; username: string },
  auth_level: AuthLevel,
  ): Promise<MFAStepResponse> {

    const session = await this.sessionService.createSession(
      account.identity_id,
      account.username,
      auth_level,
      challenge.ip_address ?? undefined,
      challenge.user_agent ?? undefined,
    );

    await this.repo.deleteChallenge(challenge.challenge_id);

    await this.auditService.loginSuccess(
      account.identity_id, account.username,
      challenge.ip_address ?? undefined,
      challenge.user_agent ?? undefined,
    );
    await this.auditService.sessionCreated(
      account.identity_id, account.username,
      challenge.ip_address ?? undefined,
    ); 
  
    return { status: 'session_created', session };
  }
}



