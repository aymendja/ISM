// =============================================================================
// src/auth/types/auth.types.ts
// all TS types for the authentication system
// ============================================================================


export type AuthLevel = 'L1' | 'L2' | 'L3' | 'L4';

export type AuthEventType =
  | 'login_success'
  | 'login_failed'
  | 'login_locked'
  | 'login_unlocked'
  | 'password_changed'
  | 'password_reset_requested'
  | 'password_policy_violation'
  | 'mfa_email_otp_sent'
  | 'mfa_email_otp_verified'
  | 'mfa_email_otp_failed'
  | 'mfa_totp_setup'
  | 'mfa_totp_verified'
  | 'mfa_totp_failed'
  | 'mfa_security_question_set'
  | 'mfa_security_question_failed'
  | 'mfa_security_question_verified'
  | 'session_created'
  | 'session_revoked'
  | 'session_expired'
  | 'first_login'
  | 'account_provisioned'
  | 'account_locked'
  | 'account_unlocked';

  export type MFAStep = 
  | 'password' 
  | 'email_otp' 
  | 'totp' 
  | 'security_question' 
  | 'password_change';


// ---------------------------------------------------------------------------
// database row type (what comes back from postgreSQL)
// ---------------------------------------------------------------------------
export interface AuthAccountRow {
  identity_id: string;
  username: string;
  auth_level: AuthLevel;
  is_locked: boolean;
  locked_until: Date | null;
  locked_reason: string | null;
  failed_attempts: number;
  is_first_login: boolean;
  password_changed_at: Date | null;
  last_login_at: Date | null;
  last_login_ip: string | null;
  created_at: Date;
  updated_at: Date;
}

export interface AuthPasswordRow {
  password_id: number;
  identity_id: string;
  password_hash: string;
  is_current: boolean;
  created_at: Date;
}

export interface AuthChallengeRow {
  challenge_id: string;
  identity_id: string;
  completed_steps: MFAStep[];
  requires_password_change: boolean;
  ip_address: string | null;
  user_agent: string | null;
  expires_at: Date;
  created_at: Date;
}

export interface AuthEmailOtpRow {
  otp_id: number;
  identity_id: string;
  otp_hash: string;
  purpose: 'login' | 'password_reset';
  challenge_id: string | null;
  is_used: boolean;
  expires_at: Date;
  created_at: Date;
}

export interface AuthTotpRow {
  identity_id: string;
  secret_encrypted: string;
  is_verified: boolean;
  backup_codes: (string | null)[];
  created_at: Date;
  verified_at: Date | null;
}

export interface AuthSecurityQuestionRow {
  question_id: number;
  identity_id: string;
  question: string;
  answer_hash: string;
  is_active: boolean;
  created_at: Date;
}

export interface AuthSessionRow {
  session_id: string;
  identity_id: string;
  jti: string;
  auth_level_used: AuthLevel;
  ip_address: string | null;
  user_agent: string | null;
  is_revoked: boolean;
  revoked_reason: string | null;
  expires_at: Date;
  created_at: Date;
}

// ---------------------------------------------------------------------------
// Identity context (joined from identities table for password policy checks)
// ---------------------------------------------------------------------------
export interface IdentityContext {
  identity_id:    string;
  identity_type:  string;
  sub_category:   string;
  first_name:     string;
  last_name:      string;
  date_of_birth:  string;   
  place_of_birth: string;
  nationality:    string;
  gender:         string;
  personal_email: string;
  phone_number:   string;
  created_at:     string;
  updated_at:     string;
}

// ---------------------------------------------------------------------------
// Response types Result
// ---------------------------------------------------------------------------
export interface PasswordValidationResult {
  valid: boolean;
  errors: string[];
}

export interface TOTPSetupData {
  secret: string;
  qr_code_url: string;
  backup_codes: string[];
}

export interface SessionTokens {
  access_token: string;
  expires_at: Date;
  identity_id: string;
  username: string;
  auth_level: AuthLevel;
}

// returned after successful password validation
export interface LoginStep1Response {
  status: 'password_change_required' | 'session_created' | 'mfa_required';
  challenge_id?: string; // present when mfa_requesed or passowrd_changed_required
  next_step?: MFAStep;   // the next MFA step to complete
  session?: SessionTokens;
}

// return after each MFA step
export interface MFAStepResponse {
  status: 'next_step' | 'session_created' | 'setup_required';
  challenge_id?: string;
  next_step?: MFAStep;             // next MFA step
  session?: SessionTokens;         // present when auth is complete
  totp_setup?: TOTPSetupData;      // present when status = 'setup_required' + step = totp
}


// ---------------------------------------------------------------------------
// Request types Result
// ---------------------------------------------------------------------------
export interface ProvisionAccountRequest {
  identity_id: string;
  username: string;
  temporary_password: string;
  auth_level?: AuthLevel;
}

export interface LoginRequest {
  username: string;
  password: string;
  ip_address?: string;
  user_agent?: string;
}

export interface FirstLoginPasswordChangeRequest {
  challenge_id: string;
  new_password: string;
  current_password: string;
}

export interface VerifyEmailOTPRequest {
  challenge_id: string;
  otp: string;
  ip_address?: string;
}

export interface VerifyTOTPRequest {
  challenge_id: string;
  totp_token: string;
  ip_address?: string;
}

export interface VerifySecurityQuestionRequest {
  challenge_id: string;
  answer: string;
  ip_address?: string;
}

export interface ChangePasswordRequest {
  current_password: string;
  new_password: string;
}


export interface SetupTOTPRequest {
  totp_token: string;             // first TOTP code to verify setup
}

export interface SetupSecurityQuestionRequest {
  question: string;
  answer: string;
}

export interface AdminUnlockRequest {
  reason?: string;
}

export interface AdminChangeAuthLevelRequest {
  new_level: AuthLevel;
  reason: string;
}

// ---------------------------------------------------------------------------
// Audit log entry
// ---------------------------------------------------------------------------
export interface AuditLogEntry {
  log_id?: string
  identity_id?: string;
  username?: string;
  event_type: AuthEventType;
  event_detail?: Record<string, unknown>;
  ip_address?: string;
  user_agent?: string;
  success: boolean;
  created_at: Date;
}

// ---------------------------------------------------------------------------
// JWT payload (what we encode in the access token)
// ---------------------------------------------------------------------------
export interface JWTPayload {
  sub: string;          // identity_id
  jti: string;          // unique token ID (for revocation)
  username: string;
  auth_level: AuthLevel;
  iat: number;
  exp: number;
  iss: string;
  aud: string;
}

// ---------------------------------------------------------------------------
// Error Types 
// ---------------------------------------------------------------------------

// creating custom erro class ( my own error type 'AuthError' )
export class AuthError extends Error {
  constructor(
    message: string,
    public readonly code: AuthErrorCode, 
    public readonly statusCode: number,
  ) {
    super(message);          // call the constructor of the parent class: new Error(message)
    this.name = 'AuthError'; // make debuggin nicer 
  }
}

export type AuthErrorCode = 
  | 'INVALID_CREDENTIALS'
  | 'ACCOUNT_LOCKED'
  | 'ACCOUNT_NOT_FOUND'
  | 'ACCOUNT_INACTIVE'
  | 'CHALLENGE_EXPIRED'
  | 'CHALLENGE_NOT_FOUND'
  | 'INVALID_OTP'
  | 'OTP_EXPIRED'
  | 'INVALID_TOTP'
  | 'INVALID_SECURITY_ANSWER'
  | 'MFA_NOT_CONFIGURED'
  | 'INVALID_STEP_ORDER'
  | 'PASSWORD_POLICY_VIOLATION'
  | 'PASSWORD_REUSE'
  | 'SESSION_NOT_FOUND'
  | 'SESSION_EXPIRED'
  | 'SESSION_REVOKED'
  | 'INVALID_TOKEN'
  | 'FORBIDDEN'
  | 'INTERNAL_ERROR';
