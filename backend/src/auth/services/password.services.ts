// =============================================================================
// src/auth/services/password.service.ts
// Password hashing, policy enforcement, and history management
// =============================================================================

import bcrypt from 'bcrypt';
import { AUTH_CONFIG } from '../../config/auth.config';
import { AuthRepository } from '../repositories/auth.repository';
import { IdentityContext, AuthError, PasswordValidationResult} from '../types/auth.types';


export class PasswordService {
  constructor(private readonly repo: AuthRepository) {}

// -----------------------------------------------------------------------
// hashing
// -----------------------------------------------------------------------
  async hash(plaintext: string): Promise<string> {
    return bcrypt.hash(plaintext, AUTH_CONFIG.bcrypt.rounds);
  }

  async verify(plaintext: string, hash: string): Promise<boolean> {
    return bcrypt.compare(plaintext, hash);
  }

// -----------------------------------------------------------------------
// policy validation
// -----------------------------------------------------------------------
  // build common data of birth format to block
  private buildDOBVariants(dob: Date): string[] {
    const y = dob.getFullYear().toString();
    const m = String(dob.getMonth() + 1).padStart(2, '0');
    const d = String(dob.getDate()).padStart(2, '0');
    return [
      `${y}${m}${d}`,   // 19991231
      `${d}${m}${y}`,   // 31121999
      `${m}${d}${y}`,   // 12311999
      `${d}/${m}/${y}`, // 31/12/1999
      `${m}/${d}/${y}`, // 12/31/1999
      `${d}-${m}-${y}`, // 31-12-1999
      y,                // just the year
    ];
  }

  validatePolicy(password: string, identity: IdentityContext, username: string): PasswordValidationResult {
    const errors: string[] = [];
    const { minLength, maxLength, policyRegex } = AUTH_CONFIG.password

    // length
    if (password.length < minLength) { errors.push(`password must be at least ${minLength} long.`) };
    if (password.length > maxLength) { errors.push(`too long password`) };
    // complexity
    if (!policyRegex.test(password)) { errors.push(`password must contain at letter, number, and special character`)};

    // can't contain first name (case-insenitive, min 3 chars to avoid false positives)
    const lower = password.toLowerCase();
    const firstName = identity.first_name.toLowerCase().trim();
    if (firstName.length >=3 && lower.includes(firstName)) { errors.push(`password must not contain your first name.`)};

    // can't contain first name
    const lastName = identity.last_name.toLowerCase().trim();
    if (lastName.length >=3 && lower.includes(lastName)) { errors.push(`password must not contain your last name.`)}

    // can't contain username
    const uname = identity.last_name.toLowerCase().trim();
    if (lastName.length >=3 && lower.includes(uname)) { errors.push(`password must not contain your username.`)}

    // can't contain data of birth
    const dob = new Date(identity.date_of_birth);
    const dobFormats = this.buildDOBVariants(dob);
    const containsDOB = dobFormats.some((f) => lower.includes(f));
    if (containsDOB) { errors.push('Password must not contain your date of birth.'); }

    return { valid: errors.length === 0, errors};
  }

// -----------------------------------------------------------------------
// password history check (return true if the password was used recently)
// -----------------------------------------------------------------------
  async isPasswordReused(identity_id: string, plaintext: string): Promise<Boolean> {
    const history = await this.repo.getPasswordHistory(
      identity_id,
      AUTH_CONFIG.password.historyLimit,
    )

    for (const row of history) {
      const matche = await bcrypt.compare(plaintext, row.password_hash)
      if ( matche) return true;
    }

    return false;
  }

// -----------------------------------------------------------------------
// full "change password" flow
// validate policy, checks history, save new hash
// throws AuthError on any violation
// -----------------------------------------------------------------------
  async adminResetPassword(
    identity_id: string,
    username: string,
    newPassword: string,
  ): Promise<void> {

    // get identity context for policy checks
    const identity = await this.repo.getIdentityContext(identity_id);
    if (!identity) { throw new AuthError('user not found.', 'ACCOUNT_NOT_FOUND', 404);}

    // policy validation
    const policyResult = this.validatePolicy(newPassword, identity, username);
    if (!policyResult.valid) { throw new AuthError(policyResult.errors.join(' '), 'PASSWORD_POLICY_VIOLATION', 422);}

    // hash and save
    const hash = await this.hash(newPassword);
    await this.repo.savePassword(identity_id, hash);
    await this.repo.updatePasswordChangedAt(identity_id);
  }

  async userChangePassword(
    identity_id: string,
    username: string,
    newPassword: string,
    inputedCurrentPasswordPlain: string, // required when user change
  ): Promise<void> {
    // user inputed password check
    // verify the user input current password match his current password before change
    const current = await this.repo.getCurrentPassword(identity_id); 
    if (!current) { throw new AuthError('this user don\'t not exist!', "INVALID_CREDENTIALS", 400); }
    const valid = await this.verify(inputedCurrentPasswordPlain, current.password_hash);
    if (!valid) { throw new AuthError('Current password is incorrect.', "INVALID_CREDENTIALS", 400 )}
    // histocy ckeck
    const reused = await this.isPasswordReused(identity_id, inputedCurrentPasswordPlain);
    if (reused) { 
      throw new AuthError (
        `Password was used recently. you can't use one of your last ${AUTH_CONFIG.password.historyLimit} passwords`,
        'PASSWORD_REUSE',
        422
      );
    }
    

    // get identity context for policy checks
    const identity = await this.repo.getIdentityContext(identity_id);
    if (!identity) { throw new AuthError('user not found.', 'ACCOUNT_NOT_FOUND', 404);}

    // policy validation
    const policyResult = this.validatePolicy(newPassword, identity, username);
    if (!policyResult.valid) { throw new AuthError(policyResult.errors.join(' '), 'PASSWORD_POLICY_VIOLATION', 422);}


    // hash and save
    const hash = await this.hash(newPassword);
    await this.repo.savePassword(identity_id, hash);
    await this.repo.updatePasswordChangedAt(identity_id);
  }
}