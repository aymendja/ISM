// =============================================================================
// src/auth/services/mfa.service.ts
// Email OTP generation/verification, TOTP setup/verification, Security Questions
// =============================================================================

import crypto from 'crypto';
import bcrypt from 'bcrypt';
import speakeasy from 'speakeasy';
import qrcode from 'qrcode';
import { AUTH_CONFIG } from '../../config/auth.config';
import { AuthRepository } from '../repositories/auth.repository';
import { AuthError, TOTPSetupData } from '../types/auth.types';

export interface EmailSender {
  sendOTP(to: string, otp: string, expiryMinutes: number): Promise<void>
  sendTemporaryPassword(to: string, username: string, tempPassword: string): Promise<void>
  sendPasswordChangeNotification(to: string, username: string, changedByAdmin?: boolean): Promise<void>
  sendLoginWarning(to: string, username: string, attemptsRemaining: number): Promise<void>
}


export class MFAService {
  constructor(
    private readonly repo: AuthRepository,
    private readonly emailSender: EmailSender,
  ) {}

// --------------------------------------------------------------------------
// EMAIL OTP
// --------------------------------------------------------------------------
  private generateNumericOTP(length: number): string {
    // cryptographicall random numeric OTP
    const max = Math.pow(10, length);
    const num = crypto.randomInt(0, max);
    return num.toString().padStart(length, '0');
  }
  
  //generate 6-digit OTP, hash it, persist it, email it to user
  async sendEmailOTP(
    identity_id: string,
    username: string,
    recipient_email: string,
    purpose: 'login' | 'password_reset',
    challenge_id: string | null = null,
  ):  Promise<void> {
    const otp = this.generateNumericOTP(AUTH_CONFIG.otp.length);
    const otp_hash = await bcrypt.hash(otp, AUTH_CONFIG.bcrypt.rounds);
    const expires_at = new Date( Date.now() + AUTH_CONFIG.otp.expiryMinutes * 60 * 1000);

    await this.repo.saveEmailOTP(identity_id, otp_hash, purpose, challenge_id, expires_at);

    await this.emailSender.sendOTP(recipient_email, otp, AUTH_CONFIG.otp.expiryMinutes);
  }

  async verifyEmailOTP(
    identity_id: string,
    purpose: 'login' | 'password_reset',
    submittedOTP: string,
  ): Promise<void> {
    const record = await this.repo.getActiveEmailOTP(identity_id, purpose);

    if (!record) { throw new AuthError('OTP has expired or was not found.', 'OTP_EXPIRED', 400); }

    const valid = await bcrypt.compare(submittedOTP.trim(), record.otp_hash);

    if (!valid) { throw new AuthError('Invalid OTP code.', 'INVALID_OTP', 400); }

    await this.repo.markOTPUsed(record.otp_id);
  }

// --------------------------------------------------------------------------
// TOTP
// --------------------------------------------------------------------------
  private encryptSecret(plaintext: string): string {
    const key = Buffer.from(AUTH_CONFIG.encryption.key.padEnd(32).slice(0, 32));
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();
    // Format: iv(hex):authTag(hex):ciphertext(hex)
    return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
  }

  private decryptSecret(stored: string): string {
    try {
      const [ivHex, authTagHex, dataHex] = stored.split(':');
      const key = Buffer.from(AUTH_CONFIG.encryption.key.padEnd(32).slice(0, 32));
      const iv = Buffer.from(ivHex, 'hex');
      const authTag = Buffer.from(authTagHex, 'hex');
      const data = Buffer.from(dataHex, 'hex');
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(authTag);
      return decipher.update(data).toString('utf8') + decipher.final('utf8');
    } catch (err) {
      throw new AuthError('decrytion failed', 'INTERNAL_ERROR', 500);
    }
  }

  private generateBackupCodes(count: number): string[] {
    return Array.from({ length: count }, () => (crypto.randomBytes(4).toString('hex').toLowerCase()));
  }

  private async verifyBackupCode(
    identity_id: string,
    code: string,
    hashedCodes: (string | null) [],
  ): Promise<void> {
    for (let i=0; i < hashedCodes.length; i++ ){
      const hashed = hashedCodes[i];
      // console.log("INPUT:", code);
      // console.log("UPPER:", code.toUpperCase());
      // console.log("HASHED:", hashed);
      if (!hashed) continue;
      const match = await bcrypt.compare(code.toLowerCase(), hashed);
      if (match) { await this.repo.consumeTOTPBackupCode(identity_id, i); return; }
    }
    throw new AuthError('invalid backup code', 'INVALID_TOTP', 400);
  }

  // generate new TOTP secret, encrypt it, persist it (unverified)
  // return setup data (QR code URI for authenticatior apps).
  async initiateTOTPSetup(
    identity_id: string,
    username: string,
  ): Promise <TOTPSetupData> {
    const secret = speakeasy.generateSecret({
      name: `${AUTH_CONFIG.totp.issuer}:${username}`,
      issuer: AUTH_CONFIG.totp.issuer,
      length: 20,
    }); 

    // generate a secret - encrypt it 
    const plainSecret = secret.base32;
    const encryptedSecret = this.encryptSecret(plainSecret);

    // Generate QR code as a data URI 
    // ! trust me is not null or undefined
    const otpauthUrl = secret.otpauth_url!;
    const qrCodeDataUri = await qrcode.toDataURL(otpauthUrl);

    // Generate backup codes 
    // await Promise.all() used to run multiple async operation at the same time and wait for all of them.
    const backupCodes = this.generateBackupCodes(AUTH_CONFIG.totp.backupCodesCount);
    const hashedCodes = await Promise.all(
      backupCodes.map((c: string) => bcrypt.hash(c, AUTH_CONFIG.bcrypt.rounds)),
    );

    await this.repo.saveTOTP(identity_id, encryptedSecret, hashedCodes);

    return {
      secret: plainSecret,
      qr_code_url: qrCodeDataUri,
      backup_codes: backupCodes,
    };
  }

  // verify a TOTP token submitted during login.
  // also checks backup codes if the token looks like one
  async verifyTOTP(identity_id: string, token: string): Promise<void> {
    const record = await this.repo.getTOTP(identity_id);

    if (!record || !record.is_verified) { throw new AuthError ('TOTP is not configured for this account', 'MFA_NOT_CONFIGURED', 400);}

    // check if it's a backup code attempt
    if (token.length === 8) {
      await this.verifyBackupCode(identity_id, token, record.backup_codes);
      return;
    }
    
    const plainSecret = this.decryptSecret(record.secret_encrypted);

    const valid = speakeasy.totp.verify({
      secret: plainSecret,
      encoding: 'base32',
      token: token.replace(/\s/g, ''),
      window: AUTH_CONFIG.totp.window,
    });

    if (!valid) { throw new AuthError("Invalid TOTP token.", 'INTERNAL_ERROR', 400);}
  }

  // called during TOTP setup to confirm the user's authenticator is working
  // verfies the code before marking TOTP is active
  async confirmTOTPSetup(identity_id: string, token: string): Promise<void> {
    const record = await this.repo.getTOTP(identity_id);

    if (!record) { throw new AuthError('TOTP not initiated. set up first', 'MFA_NOT_CONFIGURED', 400) }

    const plainSecret = this.decryptSecret(record.secret_encrypted);
    const valid = speakeasy.totp.verify({
      secret: plainSecret,
      encoding: 'base32',
      token: token.replace(/\s/g, ''),
      window: AUTH_CONFIG.totp.window,
    });

    if (!valid) {
      throw new AuthError('TOTP verification failed. check your authenticator  app', 'INVALID_TOTP', 400)
    }

    // mark as verified
    await this.repo.verifyTOTPSetup(identity_id);
  }

// --------------------------------------------------------------------------
// SECURITY QUESTIONS
// --------------------------------------------------------------------------
  async setupSecurityQuestion(
    identity_id: string,
    question: string,
    answer: string,
  ): Promise<void> {
    if (!question.trim()) { throw new AuthError('Security question cannot be', 'INVALID_CREDENTIALS', 400); }
    if (answer.trim().length < 3) { throw new AuthError('Security answer must be at least 3 characters.', 'INVALID_CREDENTIALS', 400); }

    // normalize answer: lowercase + trim before hashing
    const normalizedAnswer = answer.toLowerCase().trim();
    const answer_hash = await bcrypt.hash(normalizedAnswer, AUTH_CONFIG.bcrypt.rounds);

    await this.repo.saveSecurityQuestion(identity_id, question.trim(), answer_hash)
  }

  async verifySecurityQuestion(identity_id: string, submittedAnswer: string): Promise<void> {
    const record = await this.repo.getActiveSecurityQuestion(identity_id);

    if (!record) { throw new AuthError('No security question configured for this account.', 'MFA_NOT_CONFIGURED', 400)}

    const normalized = submittedAnswer.toLowerCase().trim();
    const valid = await bcrypt.compare(normalized, record.answer_hash);

    if (!valid) { throw new AuthError('Incorrect answer', 'INVALID_SECURITY_ANSWER', 400) };
  }

  async getSecurityQuestion(identity_id: string): Promise<string> {
    const record = await this.repo.getActiveSecurityQuestion(identity_id);
    if (!record) {
      throw new AuthError('No security question configured.', 'MFA_NOT_CONFIGURED', 400);
    }
    return record.question;
  }
}