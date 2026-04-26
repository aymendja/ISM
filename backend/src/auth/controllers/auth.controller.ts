// =============================================================================
// src/auth/controllers/auth.controller.ts
// HTTP request handlers — thin layer: validate input, call service, format response
// =============================================================================

import { Request, Response, NextFunction, response } from 'express';
import { AuthService } from '../services/auth.service';
import { AuthError } from '../types/auth.types'


export class AuthController {
  // constructor is function inside class that run auto when we create an object.
  // it receives authService as param
  // here it setup function for your class like:  this.authService = authService
  constructor(private readonly authService: AuthService) {}

  // error handler 
  private handleError(err: unknown, res: Response, next: NextFunction): void {
    if (err instanceof AuthError) {
      res.status(err.statusCode).json({ error: err.message, code: err.code });
    } else {
      next (err); // pass unexpected errors to express error handler
    }
  }

  // STEP 1: username + password
  // POST /auth/login
  login = async (req: Request, res: Response, next: NextFunction) : Promise<void> => {
    try {
      const { username, password } = req.body;

      if (!username || !password) { res.status(400).json({ error: 'username and password are required.' }); return;}

      const result = await this.authService.login({
        username: username.trim(),
        password,
        ip_address: req.ip,
        user_agent: req.get('User-Agent'),
      });

      res.status(200).json(result);
    } catch (err) {
      this.handleError(err, res, next);
    }
  };

  // FIRST LOGIN: forc password change
  // POST /auth/first-login/change-password
  // {challange_id, new_password, current_password}
  firstLoginChangePassword = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { challenge_id, new_password, current_password} = req.body;

      if (!challenge_id || !new_password) { res.status(400).json({ error: 'challenge_id and new_password are required.' }); return;}

      const result = await this.authService.completeFirstLoginPasswordChange({
        challenge_id,
        new_password,
        current_password
      });

      res.status(200).json(result);
    } catch (err) {
      this.handleError(err, res, next);
    }
  };

  // STEP 2: Email OTP verification
  // POST /auth/mfa/email-otp
  verifyEmailOTP = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { challenge_id, otp} = req.body;

      if (!challenge_id || !otp) { res.status(400).json({ error: 'challenge_id and otp are required' }); return;}

      const result = await this.authService.verifyEmailOTP(challenge_id, otp, req.ip);

      res.status(200).json(result);
    } catch (err) {
      this.handleError(err, res, next);
    }
  };

  // STEP 3: TOTP verifcation
  // POST /auth/mfa/totp
  verifyTOTP = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { challenge_id, totp_token } = req.body;

      if (!challenge_id || !totp_token) { res.status(400).json({ error: 'challenge_id and totp_token are required' }); return;}

      const result = await this.authService.verifyTOTP(challenge_id, totp_token, req.ip)

      res.status(200).json(result);
    } catch (err) {
      this.handleError(err, res, next);
    }
  };

  // TOTP setup confirmation (called during first L3/L4 login)
  // POST /auth/mfa/totp/confirm
  confirmTOTPSetup = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { challenge_id, totp_token } = req.body;

      if (!challenge_id || !totp_token) { res.status(400).json({ error: "challenge_id and totp_token are required." }); return;}

      const result = await this.authService.confirmTOTPSetup(challenge_id, totp_token);

      res.status(200).json(result);
    } catch (err) {
      this.handleError(err, res, next);
    }
  };

  // STEP 4: security question (L4 only)
  // GET /auth/mfa/security-question  - returns the question
  // POST /auth/mfa/security-question - verifies the answer
  getSecurityQuestion = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { challenge_id } = req.query;

      if (!challenge_id || typeof challenge_id !== 'string' ) {
        res.status(400).json({ error: 'challenge_id query param is required.' }); 
        return;
      }

      const challenge = await this.authService['repo'].findChallenge(challenge_id);
      if (!challenge) { res.status(400).json({ error: 'challenge not found or expired.' }); return;}

      const question = await this.authService.getSecurityQuestion(challenge.identity_id);

      res.status(200).json({ question });
    } catch (err) {
      this.handleError(err, res, next);
    }
  };
  
  verifySecurityQuestion  = async(req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { challenge_id, question, answer } = req.body;

      if (!challenge_id || !answer) { res.status(400).json({ error: 'challenge_id and answer are required,' }); return;}

      const result = await this.authService.verifySecurityQuestion(challenge_id, answer, req.ip);

      res.status(200).json(result);
    } catch (err) {
      this.handleError(err, res, next);
    }
  }
  
  // Secruity question setup (first L4 login)
  // POST /auth/mfa/security-question/setup
  setupSecurityQuestion = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { challenge_id, question, answer } = req.body;

      if (!challenge_id || !question || !answer) { res.status(400).json({ error: 'challenge_id, question, and answer are required,' }); return;};
      
      const result = await this.authService.setupSecurityQuestion(challenge_id, question, answer);

      res.status(200).json(result);
    } catch (err) {
      this.handleError(err, res, next);
    }
  };
  
  // Logout (requires valid session)
  // POST /auth/logout
  logout = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.auth) { res.status(401).json({ error: 'Not authenticated.' }); return;}

      await this.authService.logout(req.auth!.sub, req.auth!.jti);

      res.status(200).json({ message: 'Logged out successfully.' });
    } catch (err) {
      this.handleError(err, res, next);
    }
  };

  // Active sessions (requires valid session)
  // GET /auth/sessions
  getActiveSessions = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.auth) { res.status(401).json({ error: 'Not authenticated.' }); return;}

      const sessions = await this.authService.getActiveSessions(req.auth.sub);

      res.status(200).json({ sessions });
    } catch (err) {
      this.handleError(err, res, next);
    }
  };

  // Change password (authenticated)
  // POST /auth/password/change
  changePassword = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.auth) { res.status(401).json({ error: 'Not authenticated.' }); return;}

      const { current_password, new_password } = req.body;

      if (!current_password || !new_password) { res.status(400).json({ error: 'current_password and new_password are required.' }); return;}

      await this.authService.changePassword(req.auth.sub, { current_password, new_password }, req.ip);

      res.status(200).json({ message: 'Password changed successfully. Please log in again.' });
    } catch (err) {
      this.handleError(err, res, next);
    }
  };

  // ------------------
  // ADMIN 
  // ------------------

  // ADMIN: provision account
  // POST /auth/admin/accounts
  adminProvisionAccount = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { identity_id, username, temporary_password, auth_level } = req.body;

      if (!identity_id || !username || !temporary_password) { res.status(400).json({ error: 'identity_id, username, and temporary_password are required.' }); return; }

      await this.authService.adminProvisionAccount(
        { identity_id, username, temporary_password, auth_level },
        req.auth?.sub ?? 'system',
      );

      res.status(201).json({ message: 'Account provisioned successfully.' });
    } catch (err) {
      this.handleError(err, res, next);
    }
  };

  // ADMIN: Unlock account
  // POST /auth/admin/accounts/:identity_id/unlock
  adminUnlockAccount = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const identity_id = String(req.params.identity_id);
      const reason = req.body?.reason ?? "no reason provided";

      await this.authService.adminUnlockAccount(identity_id, reason ?? 'admin_manual_unlock', req.auth?.sub ?? 'system');

      res.status(200).json({ message: 'Account unlocked successfully.' });
    } catch (err) {
      this.handleError(err, res, next);
    }
  };

  // ADMIN: Chagneg auth level
  // PATCH /auth/admin/accounts/:identity_id/auth-level
  adminChangeAuthLevel = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const identity_id = String(req.params.identity_id);
      const { new_level} = req.body;

      if (!new_level) { res.status(400).json({ error: 'new_level are required.' }); return; }

      await this.authService.adminChangeAuthLevel(identity_id, new_level, req.auth?.sub ?? 'system');

      res.status(200).json({ message: `Auth level updated to ${new_level}.` });
    } catch (err) {
      this.handleError(err, res, next);
    }
  };

  // ADMIN: Reset password
  // POST /auth/admin/accounts/:identity_id/reset-password
  adminResetPassword = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const identity_id = String(req.params.identity_id);
      const { temporary_password } = req.body;

      if (!temporary_password) { res.status(400).json({ error: 'temporary_password is required.' }); return;}

      await this.authService.adminResetPassword(identity_id, temporary_password, req.auth?.sub ?? 'system')

      res.status(200).json({ message: 'Password reset. User must change password on next login.' });
    } catch (err) {
      this.handleError(err, res, next);
    }
  };

  // ADMIN: Get audit log
  // GET /auth/admin/accounts/:identity_id/audit-log?limit=100&offset=0
  adminGetAuditLog = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const identity_id = String(req.params.identity_id);
      const limit  = Math.min(parseInt(req.query.limit  as string) || 100, 500);
      const offset = parseInt(req.query.offset as string) || 0;

      const logs = await this.authService.adminGetAuditLog(identity_id, limit, offset);

      res.status(200).json({ logs, limit, offset });
    } catch (err) {
      this.handleError(err, res, next);
    }
  };

  // ADMIN: Get all auth accounts
  adminListAccounts = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const limit  = Math.min(parseInt(req.query.limit  as string) || 50, 200);
      const offset = parseInt(req.query.offset as string) || 0;

      const result = await this.authService.adminListAccounts(limit, offset);
      res.status(200).json(result);
    } catch (err) {
      this.handleError(err, res, next);
    }
  };

  // ADMIN: Delete auth account
  adminDeleteAccount = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const identity_id = String(req.params.identity_id);
    
      // Prevent self-deletion
      if (req.auth?.sub === identity_id) {
        res.status(400).json({ error: 'You cannot delete your own account.', code: 'FORBIDDEN' });
        return;
      }
    
      await this.authService.adminDeleteAccount(identity_id, req.auth?.sub ?? 'system');
      res.status(200).json({ message: 'Account deleted successfully.' });
    } catch (err) {
      this.handleError(err, res, next);
    }
  };

  //  Admin reset MFA steps 
  adminResetTOTP = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const identity_id = String(req.params.identity_id);
      await this.authService.adminResetTOTP(identity_id, req.auth?.sub ?? 'system');
      res.status(200).json({
        message: 'TOTP cleared. User will be prompted to set up a new authenticator on next login.',
      });
    } catch (err) {
      this.handleError(err, res, next);
    }
  };

  adminResetSecurityQuestion = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const identity_id = String(req.params.identity_id);
      await this.authService.adminResetSecurityQuestion(identity_id, req.auth?.sub ?? 'system');
      res.status(200).json({
        message: 'Security question cleared. User will be prompted to set a new one on next login.',
      });
    } catch (err) {
      this.handleError(err, res, next);
    }
  };

  adminUpdateEmail = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const identity_id = String(req.params.identity_id);
      const { new_email } = req.body;

      if (!new_email) {
        res.status(400).json({ error: 'new_email is required.', code: 'INVALID_CREDENTIALS' });
        return;
      }

      await this.authService.adminUpdateEmail(identity_id, new_email, req.auth?.sub ?? 'system');
      res.status(200).json({ message: 'Email updated successfully. OTPs will be sent to the new address.' });
    } catch (err) {
      this.handleError(err, res, next);
    }
  };

}