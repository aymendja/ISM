// =============================================================================
// src/auth/repositories/auth.repository.ts
// All database interactions for the authentication system
// =============================================================================

import { Pool } from 'pg';
import {
  AuthLevel,
  AuthAccountRow,
  AuthPasswordRow,
  AuthChallengeRow,
  AuthEmailOtpRow,
  MFAStep,
  AuthTotpRow,
  AuthSecurityQuestionRow,
  AuthSessionRow,
  IdentityContext,
  AuditLogEntry
} from '../types/auth.types';


export class AuthRepository {
  constructor(private readonly pool: Pool) {}


// --------------------------------------------------------------------------------------------------------------------------------------------
// AUTH ACCOUNTS table
// --------------------------------------------------------------------------------------------------------------------------------------------
  async createAccount(
    identity_id: string,
    username: string,
    auth_level: AuthLevel,
  ): Promise<AuthAccountRow> {
    // query() return obj not array  => { rows: [...], rowcount:1, ...}
    // <AuthAccountRow> tell TS what type inside rows
    const result = await this.pool.query<AuthAccountRow>(
      `INSERT INTO auth_accounts (identity_id, username, auth_level)
      VALUES ($1, $2, $3)
      RETURNING *`,
      [identity_id, username, auth_level],
    );

    return result.rows[0];
  }

  async findAccountById(identity_id: string): Promise<AuthAccountRow | null > {
    const result = await this.pool.query<AuthAccountRow>(
      `SELECT * FROM auth_accounts WHERE identity_id = $1`,
      [identity_id],
    );
    return result.rows[0] ?? null;
  }

  async findAccountByUsername(username: string): Promise<AuthAccountRow | null> {
    const result = await this.pool.query<AuthAccountRow>(
      `SELECT * FROM auth_accounts WHERE username = $1`,
      [username],
    );
    return result.rows[0] ?? null;
  }

  // increment failed attempts and optionally lock the account
  async incrementFailedAttempts(
    identity_id: string,
    lock: boolean,
    lock_until?: Date,
    lock_reason?: string,
  ): Promise<void> {
    await this.pool.query(
      `UPDATE auth_accounts
      SET
        failed_attempts = failed_attempts + 1,
        is_locked       = $2,
        locked_until    = $3,
        locked_reason   = $4
      WHERE identity_id = $1`,
      [identity_id, lock, lock_until ?? null, lock_reason ?? null],
    );
  }

  // reset failed attempts on successful login
  async resetFailedAttempts(identity_id: string, ip_address?: string): Promise<void> {
    await this.pool.query(
      `UPDATE auth_accounts
      SET
        failed_attempts  = 0,
        last_login_at    = NOW(),
        last_login_ip    = $2
      WHERE identity_id = $1`,
      [identity_id, ip_address ?? null],
    )
  }

  async markFirstLoginComplete(identity_id: string): Promise<void> {
    await this.pool.query(
      `UPDATE auth_accounts
      SET is_first_login = FALSE
      WHERE identity_id = $1`,
      [identity_id],
    );
  }

  async updatePasswordChangedAt(identity_id: string): Promise<void> {
    await this.pool.query(
      `UPDATE auth_accounts
      SET password_changed_at = NOW()
      WHERE identity_id = $1`,
      [identity_id],
    );
  }

  async unlockAccount(identity_id: string): Promise<void> {
    await this.pool.query(
      `UPDATE auth_accounts
      SET
        is_locked       = FALSE,
        locked_until    = NULL,
        locked_reason   = NULL,
        failed_attempts = 0
      WHERE identity_id = $1`,
      [identity_id],
    );
  }

  async unlockExpiredLockouts(): Promise<void> {
    await this.pool.query(`SELECT unlock_expired_lockouts()`);
  }

  async updateAuthLevel (identity_id: string, auth_level: AuthLevel): Promise<void> {
    await this.pool.query(
      `UPDATE auth_accounts
      SET auth_level = $2
      WHERE identity_id = $1`,
      [identity_id, auth_level],
    );
  }

  async getAllAccounts(limit: number, offset: number): Promise<AuthAccountRow[]> {
    const { rows } = await this.pool.query<AuthAccountRow>(
      `SELECT
        a.*,
        i.first_name,
        i.last_name,
        i.personal_email,
        i.identity_type,
        i.sub_category
      FROM auth_accounts a
      JOIN identities    i USING (identity_id)
      ORDER BY a.created_at DESC
      LIMIT $1 OFFSET $2`,
      [limit, offset],
    );
    return rows;
  }

  async countAllAccounts(): Promise<number> {
    const { rows } = await this.pool.query(
      `SELECT COUNT(*)::int AS total FROM auth_accounts`,
    );
    return rows[0].total;
  }

  async deleteAccount(identity_id: string): Promise<void> {
    // Cascades to: auth_passwords, auth_challenges, auth_email_otp,
    //              auth_totp, auth_security_questions, auth_sessions
    // audit_log rows are kept (ON DELETE SET NULL)
    await this.pool.query(
      `DELETE FROM auth_accounts WHERE identity_id = $1`,
      [identity_id],
    );
  }
  
// ------------------------------------------------------------------------------------
// PASSWORDS table
// ------------------------------------------------------------------------------------
  async savePassword(identity_id: string, password_hash: string): Promise<void> {

    // run in transaction: deactivate old current, insert new current
    // and delete history to keep only last 5 password
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      await client.query(
        `UPDATE auth_passwords 
        SET is_current = FALSE 
        WHERE identity_id = $1 AND is_current = TRUE`,
        [identity_id],
      );

      await client.query(
        `INSERT INTO auth_passwords (identity_id, password_hash, is_current)
        VALUES ($1, $2, TRUE)`,
        [identity_id, password_hash],
      );

      await client.query(
        `DELETE FROM auth_passwords
        WHERE identity_id = $1 AND password_id NOT IN (
          SELECT password_id
          FROM   auth_passwords
          WHERE  identity_id = $1
          ORDER  BY created_at DESC
          LIMIT  5
        )`, 
        [identity_id],
      )

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async getCurrentPassword(identity_id: string): Promise<AuthPasswordRow | null> {
    const result = await this.pool.query<AuthPasswordRow>(
      `SELECT * FROM auth_passwords WHERE identity_id = $1 AND is_current = TRUE`,
      [identity_id],
    );
    return result.rows[0] ?? null;
  }

  // return the last N password hashes (include current) for history check
  async getPasswordHistory(identity_id: string, limit: number): Promise<AuthPasswordRow[]> {
    const result = await this.pool.query<AuthPasswordRow>(
      `SELECT * FROM auth_passwords
      WHERE  identity_id = $1
      ORDER  BY created_at DESC
      LIMIT  $2`,
      [identity_id, limit],
    );
    return result.rows;
  }

// ------------------------------------------------------------------------------------
// AUTH CHALLENGES table
// ------------------------------------------------------------------------------------
  async createChallenge(
    identity_id: string,
    requires_password_change: boolean,
    ip_address?: string,
    user_agent?: string,
  ): Promise<AuthChallengeRow> {
    const result = await this.pool.query<AuthChallengeRow>(
      `INSERT INTO auth_challenges
      (identity_id, completed_steps, requires_password_change, ip_address, user_agent, expires_at)
      VALUES
      ($1, '{}', $2, $3, $4, NOW() + INTERVAL '10 minutes')
      RETURNING *`,
      [identity_id, requires_password_change, ip_address ?? null, user_agent ?? null],
    );
    return result.rows[0];
  }

  async findChallenge(challenge_id: string): Promise<AuthChallengeRow | null> {
    const result = await this.pool.query<AuthChallengeRow>(
      `SELECT * FROM auth_challenges WHERE challenge_id = $1 AND expires_at > NOW()`,
      [challenge_id],
    );
    return result.rows[0] ?? null;
  }

  async addCompletedStep(challenge_id: string, step: MFAStep): Promise<AuthChallengeRow> {
    const result = await this.pool.query<AuthChallengeRow>(
      `UPDATE auth_challenges
      SET completed_steps = array_append(completed_steps, $2)
      WHERE challenge_id = $1
      RETURNING *`,
      [challenge_id, step],
    );
    return result.rows[0];
  }

  async deleteChallenge(challenge_id: string): Promise<void> {
    await this.pool.query(`DELETE FROM auth_challenges WHERE challenge_id = $1`, [challenge_id])
  }

// ------------------------------------------------------------------------------------
// EMAIL OTP table
// ------------------------------------------------------------------------------------
  async saveEmailOTP(
    identity_id: string,
    otp_hash: string,
    purpose: 'login' | 'password_reset',
    challenge_id: string | null,
    expires_at: Date,
  ): Promise<AuthEmailOtpRow> {
    // set every previous OTPs for this identity + purpose to unused
    await this.pool.query(
      `UPDATE auth_email_otp
      SET is_used = TRUE
      WHERE identity_id = $1 AND purpose = $2 AND is_used = FALSE`,
      [identity_id, purpose],
    );

    const result =  await this.pool.query<AuthEmailOtpRow>(
      `INSERT INTO auth_email_otp
      (identity_id, otp_hash, purpose, challenge_id, expires_at)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING *`,
      [identity_id, otp_hash, purpose, challenge_id, expires_at]
    );
    return result.rows[0];
  }

  // why i need this ?? :D
  async getActiveEmailOTP(
    identity_id: string,
    purpose: 'login' | 'password_reset',
  ): Promise<AuthEmailOtpRow | null> {
    const result = await this.pool.query<AuthEmailOtpRow>(
      `SELECT * FROM auth_email_otp
      WHERE  identity_id = $1
        AND  purpose     = $2
        AND  is_used     = FALSE
        AND  expires_at  > NOW()
      ORDER  BY created_at DESC
      LIMIT  1`,
      [identity_id, purpose]
    );
    return result.rows[0] ?? null; 
  }

  async markOTPUsed(otp_id: number): Promise<void> {
    await this.pool.query(
      `UPDATE auth_email_otp 
        SET is_used = TRUE 
      WHERE otp_id = $1`,
      [otp_id],
    );
  }

// ------------------------------------------------------------------------------------
// TOTP table
// ------------------------------------------------------------------------------------
  async saveTOTP(identity_id: string, secret_encrypted: string, backup_codes: string[]): Promise<AuthTotpRow> {
    // insert new TOTP reocord for identity, but if exists, update it instead. 'UPSERT'
    // EXCLUDED = the new data you tried to insert
    const result = await this.pool.query<AuthTotpRow>(
      `INSERT INTO auth_totp (identity_id, secret_encrypted, backup_codes)
      VALUES ($1, $2, $3)
      ON CONFLICT (identity_id) 
      DO UPDATE SET 
        secret_encrypted = EXCLUDED.secret_encrypted,
        backup_codes = EXCLUDED.backup_codes,
        is_verified = FALSE,
        verified_at = NULL
      RETURNING *`,
      [identity_id, secret_encrypted, backup_codes],
    );
    return result.rows[0];
  }

  async getTOTP(identity_id: string): Promise<AuthTotpRow | null> {
    const result = await this.pool.query<AuthTotpRow>(
      `SELECT * FROM auth_totp WHERE identity_id = $1`,
      [identity_id],
    );
    return result.rows[0];
  }

  async verifyTOTPSetup(
    identity_id: string,
  ): Promise<void> {
    await this.pool.query(
      `UPDATE auth_totp
      SET 
        is_verified = TRUE, 
        verified_at = NOW()
      WHERE identity_id = $1`,
      [identity_id],
    );
  }

  async consumeTOTPBackupCode (identity_id: string, code_index: number): Promise<void> {
    // replace used backup code with null marker
    await this.pool.query(
      `UPDATE auth_totp
      SET backup_codes[$2] = NULL
      WHERE identity_id = $1`,
      [identity_id, code_index + 1], // PostgreSQL arrays are 1-indexed
    );
  }

  async clearTOTP(identity_id: string): Promise<void> {
    await this.pool.query(
      `DELETE FROM auth_totp WHERE identity_id = $1`,
      [identity_id],
    );
  }
  
// ------------------------------------------------------------------------------------
// SECURITY QUESTIONS table
// ------------------------------------------------------------------------------------
  async saveSecurityQuestion(
    identity_id: string,
    question: string,
    answer_hash: string,
  ): Promise<AuthSecurityQuestionRow> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      // deactive any previous question
      await client.query(
        `UPDATE auth_security_questions SET is_active = FALSE WHERE identity_id = $1`,
        [identity_id],
      );

      const result = await client.query<AuthSecurityQuestionRow>(
        `INSERT INTO auth_security_questions (identity_id, question, answer_hash)
        VALUES ($1, $2, $3)
        RETURNING *`,
        [identity_id, question, answer_hash],
      );

      await client.query('COMMIT');
      return result.rows[0];
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async getActiveSecurityQuestion(
    identity_id: string,
  ): Promise<AuthSecurityQuestionRow | null> {
    const result = await this.pool.query<AuthSecurityQuestionRow>(
      `SELECT * FROM auth_security_questions
      WHERE identity_id = $1 AND is_active = TRUE`,
      [identity_id],
    );
    return result.rows[0] ?? null;
  }

  async clearSecurityQuestion(identity_id: string): Promise<void> {
    await this.pool.query(
      `UPDATE auth_security_questions
        SET is_active = FALSE
        WHERE identity_id = $1`,
      [identity_id],
    );
  }
// ------------------------------------------------------------------------------------
// SESSIONS table
// ------------------------------------------------------------------------------------
  async createSession(
    identity_id: string,
    jti: string,
    auth_level_used: AuthLevel,
    expires_at: Date,
    ip_address?: string,
    user_agent?: string,
  ): Promise<AuthSessionRow> {
    const result = await this.pool.query<AuthSessionRow>(
      `INSERT INTO auth_sessions 
      (identity_id, jti, auth_level_used, expires_at, ip_address, user_agent)
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING *`,
      [identity_id, jti, auth_level_used, expires_at, ip_address ?? null, user_agent ?? null],
    );
    return result.rows[0];
  }

  async findSessionByJti(jti: string): Promise<AuthSessionRow | null> {
    const result = await this.pool.query<AuthSessionRow>(
      `SELECT * FROM auth_sessions WHERE jti = $1`,
      [jti],
    );
    return result.rows[0] ?? null;
  }

  async revokeSession(jti: string, reason: string): Promise<void> {
    await this.pool.query(
      `UPDATE auth_sessions
      SET 
        is_revoked = TRUE,
        revoked_reason = $2
      WHERE jti = $1`,
      [jti, reason],
    )
  }

  async revokeAllUserSessions(identity_id: string, reason: string): Promise<number | null> {
    const result = await this.pool.query(
      `UPDATE auth_sessions
      SET 
        is_revoked = TRUE,
        revoked_reason = $2
      WHERE identity_id = $1`,
      [identity_id, reason],
    );

    return result.rowCount ?? null;
  }

  async getActiveSessions(identity_id: string): Promise<AuthSessionRow[]> {
    const result = await this.pool.query<AuthSessionRow>(
      `SELECT * FROM auth_sessions
      WHERE identity_id = $1
        AND is_revoked  = FALSE
        AND expires_at  > NOW()
      ORDER BY created_at DESC`,
      [identity_id],
    );
    return result.rows;
  }

// --------------------------------------------------------------------------
// IDENTITY CONTEXT (for password policy: name/username/DOB checks)
// --------------------------------------------------------------------------
  async writeAuditLog(entry: Omit<AuditLogEntry, 'created_at'>): Promise<void> {
    await this.pool.query(
      `INSERT INTO auth_audit_log
          (identity_id, username, event_type, event_detail, ip_address, user_agent, success)
      VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        entry.identity_id ?? null,
        entry.username ?? null,
        entry.event_type,
        entry.event_detail ? JSON.stringify(entry.event_detail) : null,
        entry.ip_address ?? null,
        entry.user_agent ?? null,
        entry.success,
      ],
    );
  }

  async getAuditLog(
    identity_id: string,
    limit: number = 100,
    offset: number = 0,
  ): Promise<AuditLogEntry[]> {
    const result = await this.pool.query(
      `SELECT * FROM auth_audit_log
      WHERE identity_id = $1
      ORDER BY created_at DESC
      LIMIT $2 OFFSET $3`,
      [identity_id, limit, offset]
    );
    return result.rows;
  }

// --------------------------------------------------------------------------
// IDENTITY CONTEXT (for password policy: name/username/DOB checks)
// --------------------------------------------------------------------------
  async getIdentityContext(identity_id: string): Promise<IdentityContext | null> {
    const result = await this.pool.query<IdentityContext>(
      `SELECT
        i.identity_id,
        i.identity_type,
        i.sub_category,
        i.first_name,
        i.last_name,
        i.date_of_birth,
        i.place_of_birth,
        i.nationality,
        i.gender,
        i.personal_email,
        i.phone_number,
        i.created_at,
        i.updated_at
      FROM identities i
      WHERE i.identity_id = $1`,
      [identity_id],
    );
    return result.rows[0] ?? null;
  }

  async updateIdentityEmail(identity_id: string, new_email: string): Promise<void> {
    await this.pool.query(
      `UPDATE identities
        SET personal_email = $2
        WHERE identity_id  = $1`,
      [identity_id, new_email],
    );
  }
}

