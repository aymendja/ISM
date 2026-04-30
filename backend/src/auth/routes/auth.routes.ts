// =====================================================================
// src/auth/routes/auth.routes.ts
//
// public routes (no JWT needed):
//    POST  /auth/login
//    POST  /auth/first-login/change-password
//    POST  /auth/mfa/email-otp
//    POST  /auth/mfa/totp
//    POST  /auth/mfa/confirm
//    GET   /auth/mfa/security-question ?challenge_id=
//    POST  /auth/mfa/security-question
//    POST  /auth/mfa/security-question/setup
//
// Authenticated user routes (Bearer token required):
//   POST   /auth/logout
//   GET    /auth/sessions
//   POST   /auth/password/change
//
// Admin routes (Bearer token + L4 required):
//   POST   /auth/admin/accounts
//   POST   /auth/admin/accounts/:identity_id/unlock
//   PATCH  /auth/admin/accounts/:identity_id/auth-level
//   POST   /auth/admin/accounts/:identity_id/reset-password
//   GET    /auth/admin/accounts/:identity_id/audit-log
// =====================================================================

import { Router } from "express";
import { Pool } from 'pg';
import { requireAuth, requireLevel } from '../middleware/auth.middleware';
import { AuthRepository } from '../repositories/auth.repository';
import { PasswordService  } from '../services/password.services';
import { MFAService } from '../services/mfa.services';
import { SessionService } from '../services/session.services';
import { AuditService } from '../services/audit.services';
import { AuthService } from "../services/auth.service";
import { AuthController } from "../controllers/auth.controller";
import { EmailSender } from "../../config/email.sender";

// import { EmailSender } from "../../config/email.sender";

export function createAuthRouter(pool: Pool, emailSender: EmailSender): Router {

  // Dependnecy injection -------------------------------------------------
  const repo            = new AuthRepository(pool);
  const passwordService = new PasswordService(repo);
  const mfaService      = new MFAService(repo, emailSender);
  const sessionService  = new SessionService(repo);
  const auditService    = new AuditService(repo);

  const authService = new AuthService(
    repo,
    passwordService,
    mfaService,
    emailSender,
    sessionService,
    auditService,
  );

  const ctrl = new AuthController(authService);
  
  // middleware
  const auth      = requireAuth(sessionService);
  const adminOnly = requireLevel('L4');

  const router = Router();

  // =======================================================
  // PUBLIC routes - authentication flow (no token required)  
  // =======================================================
  /**
   * Body: { username, password }
   * Response (L1):       { status: "session_created", session: { access_token, expires_at, … }}
   * Response (L2/L3/L4): { status: "mfa_required", challenge_id, next_step: "email_otp" }
   * Response (first):    { status: "password_change_required", challenge_id }
   */
  router.post('/login', ctrl.login);

  /**
   * Body: { challenge_id, new_password }
   */
  router.post('/first-login/change-password', ctrl.firstLoginChangePassword);

  /**
   * Body: { challenge_id, otp }
   * verifies the 6-digit OTP sent to the user's email.
   * Response (L2 done):     { status: "session_created", session: { … } }
   * Response (L3/L4 next):  { status: "next_step", challenge_id, next_step: "totp" }
   * Response (TOTP setup):  { status: "setup_required", totp_setup: { secret, qr_code_url, backup_codes } }
   */
  router.post('/mfa/email-otp', ctrl.verifyEmailOTP);

  /**
   * Body: { challenge_id, totp_token }
   * verifies a 6-digit TOTP code (or 8-char backup code)
   * Response (L3 done):    { status: "session_created", session: { … } }
   * Response (L4 next):    { status: "next_step",       challenge_id, next_step: "security_question" }
   * Response (SQ setup):   { status: "setup_required",  challenge_id, next_step: "security_question" }
   */
  router.post('/mfa/totp', ctrl.verifyTOTP);

  /**
   * Body: { challenge_id, totp_token }
   * Called after the client receives totp_setup data to confirm TOTP is working.
   */
  router.post('/mfa/totp/confirm', ctrl.confirmTOTPSetup);

  /**
   * Returns the configured security question text for display on the UI.
   */
  router.get('/mfa/security-question', ctrl.getSecurityQuestion);

  
  /**
   * Body: { challenge_id, answer }
   * Verifies the security question answer (L4 final step).
   * Response (L4 done): { status: "session_created", session: { … } }
   */
  router.post('/mfa/security-question', ctrl.verifySecurityQuestion);

  /**
   * Body: { challenge_id, question, answer }
   * Called when the user hasn't set a security question yet (first L4 login).
   */
  router.post('/mfa/security-question/setup', ctrl.setupSecurityQuestion);


  // =======================================================
  // auth user routes - valid bearer token required  
  // =======================================================
  // Revokes the current session (token is blacklisted server-side).
  router.post('/logout',  auth, ctrl.logout);
  // Returns a list of all active sessions for the current user.
  router.get('/sessions', auth, ctrl.getActiveSessions);
  // change the authenticated user's own password.
  router.post('/password/change', auth, ctrl.changePassword);

  // =======================================================
  // ADMIN ROUTES — L4 (IT Admin) only 
  // =======================================================
    router.post('/admin/accounts',  auth,  adminOnly,  ctrl.adminProvisionAccount);
    router.post('/admin/accounts/:identity_id/unlock', auth, adminOnly, ctrl.adminUnlockAccount);
    router.patch('/admin/accounts/:identity_id/auth-level',  auth,  adminOnly,  ctrl.adminChangeAuthLevel);
    router.post('/admin/accounts/:identity_id/reset-password',  auth,  adminOnly,  ctrl.adminResetPassword);
    router.get('/admin/accounts/:identity_id/audit-log',  auth,  adminOnly,  ctrl.adminGetAuditLog);
    router.get('/admin/accounts', auth, adminOnly, ctrl.adminListAccounts);
    router.delete('/admin/accounts/:identity_id', auth, adminOnly, ctrl.adminDeleteAccount);
    router.post( '/admin/accounts/:identity_id/reset-totp', auth, adminOnly, ctrl.adminResetTOTP);
    router.post('/admin/accounts/:identity_id/reset-security-question', auth, adminOnly, ctrl.adminResetSecurityQuestion);
  router.patch('/admin/accounts/:identity_id/email', auth, adminOnly, ctrl.adminUpdateEmail );

    return router;
}