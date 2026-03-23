// =============================================================================
// src/auth/services/audit.service.ts
// Structured audit logging for all authentication events
// Fire-and-forget: never throw on logging failure
// =============================================================================

import { AuthRepository } from '../repositories/auth.repository';
import { AuditLogEntry } from '../types/auth.types';

export class AuditService {
  constructor(private readonly repo: AuthRepository) {}

  // --------------------------------------------------------------------------
  // Core write — swallows errors so audit failures never break auth flow
  // --------------------------------------------------------------------------
  async log(entry: Omit<AuditLogEntry, 'created_at'>): Promise<void> {
    try {
      await this.repo.writeAuditLog(entry);
    } catch (err) {
      // Log to stdout so ops can detect DB issues
      console.error('[AuditService] Failed to write audit log:', err);
    }
  }

  // --------------------------------------------------------------------------
  // Convenience methods for common events
  // --------------------------------------------------------------------------

  async loginSuccess(identity_id: string, username: string, ip?: string, ua?: string): Promise<void> {
    await this.log({
      identity_id, username,
      event_type: 'login_success',
      ip_address: ip, user_agent: ua,
      success: true,
    });
  }

  async loginFailed(
    username: string,
    reason: string,
    ip?: string,
    ua?: string,
    identity_id?: string,
  ): Promise<void> {
    await this.log({
      identity_id,
      username,
      event_type: 'login_failed',
      event_detail: { reason },
      ip_address: ip, user_agent: ua,
      success: false,
    });
  }

  async accountLocked(
    identity_id: string,
    username: string,
    locked_until: Date,
    ip?: string,
  ): Promise<void> {
    await this.log({
      identity_id, username,
      event_type: 'account_locked',
      event_detail: { locked_until: locked_until.toISOString() },
      ip_address: ip,
      success: false,
    });
  }

  async accountUnlocked(
    identity_id: string,
    username: string,
    unlocked_by: string,
  ): Promise<void> {
    await this.log({
      identity_id, username,
      event_type: 'account_unlocked',
      event_detail: { unlocked_by },
      success: true,
    });
  }

  async passwordChanged(identity_id: string, username: string, ip?: string): Promise<void> {
    await this.log({
      identity_id, username,
      event_type: 'password_changed',
      ip_address: ip,
      success: true,
    });
  }

  async passwordPolicyViolation(
    identity_id: string,
    username: string,
    violations: string[],
  ): Promise<void> {
    await this.log({
      identity_id, username,
      event_type: 'password_policy_violation',
      event_detail: { violations },
      success: false,
    });
  }

  async mfaEmailOTPSent(identity_id: string, username: string): Promise<void> {
    await this.log({
      identity_id, username,
      event_type: 'mfa_email_otp_sent',
      success: true,
    });
  }

  async mfaEmailOTPVerified(identity_id: string, username: string, ip?: string): Promise<void> {
    await this.log({
      identity_id, username,
      event_type: 'mfa_email_otp_verified',
      ip_address: ip,
      success: true,
    });
  }

  async mfaEmailOTPFailed(identity_id: string, username: string, ip?: string): Promise<void> {
    await this.log({
      identity_id, username,
      event_type: 'mfa_email_otp_failed',
      ip_address: ip,
      success: false,
    });
  }

  async mfaTOTPSetup(identity_id: string, username: string): Promise<void> {
    await this.log({
      identity_id, username,
      event_type: 'mfa_totp_setup',
      success: true,
    });
  }

  async mfaTOTPVerified(identity_id: string, username: string, ip?: string): Promise<void> {
    await this.log({
      identity_id, username,
      event_type: 'mfa_totp_verified',
      ip_address: ip,
      success: true,
    });
  }

  async mfaTOTPFailed(identity_id: string, username: string, ip?: string): Promise<void> {
    await this.log({
      identity_id, username,
      event_type: 'mfa_totp_failed',
      ip_address: ip,
      success: false,
    });
  }

  async mfaSecurityQuestionSet(identity_id: string, username: string): Promise<void> {
    await this.log({
      identity_id, username,
      event_type: 'mfa_security_question_set',
      success: true,
    });
  }

  async mfaSecurityQuestionVerified(identity_id: string, username: string, ip?: string): Promise<void> {
    await this.log({
      identity_id, username,
      event_type: 'mfa_security_question_verified',
      ip_address: ip,
      success: true,
    });
  }

  async mfaSecurityQuestionFailed(identity_id: string, username: string, ip?: string): Promise<void> {
    await this.log({
      identity_id, username,
      event_type: 'mfa_security_question_failed',
      ip_address: ip,
      success: false,
    });
  }

  async sessionCreated(identity_id: string, username: string, ip?: string, ua?: string): Promise<void> {
    await this.log({
      identity_id, username,
      event_type: 'session_created',
      ip_address: ip, user_agent: ua,
      success: true,
    });
  }

  async sessionRevoked(identity_id: string, username: string, reason: string): Promise<void> {
    await this.log({
      identity_id, username,
      event_type: 'session_revoked',
      event_detail: { reason },
      success: true,
    });
  }

  async firstLogin(identity_id: string, username: string, ip?: string): Promise<void> {
    await this.log({
      identity_id, username,
      event_type: 'first_login',
      ip_address: ip,
      success: true,
    });
  }

  async accountProvisioned(identity_id: string, username: string, provisioned_by: string): Promise<void> {
    await this.log({
      identity_id, username,
      event_type: 'account_provisioned',
      event_detail: { provisioned_by },
      success: true,
    });
  }

  // --------------------------------------------------------------------------
  // Admin queries
  // --------------------------------------------------------------------------

  async getAccountAuditLog(
    identity_id: string,
    limit: number = 100,
    offset: number = 0,
  ) {
    return this.repo.getAuditLog(identity_id, limit, offset);
  }
}