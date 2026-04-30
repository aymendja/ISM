
import nodemailer from 'nodemailer';
import type { EmailSender as EmailSenderContract } from '../auth/services/mfa.services';


const SMTP_CONFIG = {
  host:     process.env.SMTP_HOST     ?? 'smtp.gmail.com',
  port:     parseInt(process.env.SMTP_PORT ?? '587'),
  user:     process.env.SMTP_USER     ?? '',
  password: process.env.SMTP_PASSWORD ?? '',
  from:     '"University Auth" <no-reply@university.dz>',
}


export class EmailSender implements EmailSenderContract {
  
  private readonly transporter;

  constructor() {
    // create reusabel transporter (connection to SMTP server)
    this.transporter = nodemailer.createTransport(
      {
      host: SMTP_CONFIG.host,        // SMTP server adderss (smtp.ethereal.email ...)
      port: SMTP_CONFIG.port,        // port SMTP server listen on (TLS 587 ...)
      auth: {
        user: SMTP_CONFIG.user,      // SMTP username for (authentication)
        pass: SMTP_CONFIG.password,  // SMTP password for (authentication)
        }
      }
    )
  }

  // ===========================
  //  Implementation
  // ===========================

  // send a 6-digit OTP code
  async sendOTP(to: string, otp: string, expiryMinutes: number): Promise<void> {
    await this.transporter.sendMail({
      from:  SMTP_CONFIG.from,
      to,
      subject: 'Login verification code',
      text:    this.otpText(otp, expiryMinutes),
      html:    this.otpHtml(otp, expiryMinutes),
    });
  }

  // send a temporary password on account provisioning
  async sendTemporaryPassword(to: string, username: string, tempPassword: string): Promise<void> {
    await this.transporter.sendMail({
      from: SMTP_CONFIG.from,
      to,
      subject: 'university account has been created',
      text:   this.tempPasswordText(username, tempPassword),
      html:   this.tempPasswordHtml(username, tempPassword), 
    })
  }

  async sendPasswordChangeNotification(
    to: string,
    username: string,
    changedByAdmin: boolean = false,
  ): Promise<void> {
    await this.transporter.sendMail({
      from: SMTP_CONFIG.from,
      to,
      subject: 'Password changed on your account',
      text: this.passwordChangedText(username, changedByAdmin),
      html: this.passwordChangedHtml(username, changedByAdmin),
    })
  }

  async sendLoginWarning(
    to: string,
    username: string,
    attemptsRemaining: number,
  ): Promise<void> {
    await this.transporter.sendMail({
      from: SMTP_CONFIG.from,
      to,
      subject: 'Warning: failed login attempt on your account',
      text: this.loginWarningText(username, attemptsRemaining),
      html: this.loginWarningHtml(username, attemptsRemaining),
    })
  }

  // ===========================
  // Email templates
  // ===========================
  private otpText(otp: string, expiryMinutes: number): string {
    return [
      'Your, Verification code is: ',
      '',
      ` ${otp}`,
      '',
      `this code expires in ${expiryMinutes} minutes.`,
      'if you did not request this, please contact IT support immeditely',
      '',
      'University IT security',
    ].join('\n')
  }

  private otpHtml(otp: string, expiryMinutes: number): string {
    return `
      ${this.htmlHeader()}
      <h2 style="margin:0 0 8px">Verification code</h2>
      <p style="margin:0 0 24px;color:#6b7280">Enter this code to continue signing in.</p>

      <div style="
        display:inline-block;
        background:#f3f4f6;
        border-radius:8px;
        padding:16px 32px;
        font-size:32px;
        font-weight:700;
        letter-spacing:8px;
        color:#111827;
        margin-bottom:24px;
      ">${otp}</div>

      <p style="color:#6b7280;font-size:14px;margin:0 0 8px">
        Expires in <strong>${expiryMinutes} minutes</strong>.
      </p>
      <p style="color:#6b7280;font-size:14px;margin:0">
        If you did not request this code, contact IT support immediately.
      </p>
      ${this.htmlFooter()}
    `;
  }

  private tempPasswordText(username: string, tempPassword: string): string {
    return [
      `Hello ${username},`,
      '',
      'Your university account has been created.',
      '',
      `Username:          ${username}`,
      `Temporary password: ${tempPassword}`,
      '',
      'You will be required to change this password on first login.',
      'Do not share this email with anyone.',
      '',
      '— University IT Security',
    ].join('\n');
  }

    private tempPasswordHtml(username: string, tempPassword: string): string {
    return `
      ${this.htmlHeader()}
      <h2 style="margin:0 0 8px">Welcome to the university portal</h2>
      <p style="margin:0 0 16px">Hello <strong>${this.esc(username)}</strong>,</p>
      <p style="margin:0 0 20px">Your account has been created. Use the credentials below to sign in.</p>

      <table style="border-collapse:collapse;margin-bottom:20px">
        <tr>
          <td style="padding:8px 16px 8px 0;color:#6b7280;font-size:14px">Username</td>
          <td style="padding:8px 0;font-weight:600">${this.esc(username)}</td>
        </tr>
        <tr>
          <td style="padding:8px 16px 8px 0;color:#6b7280;font-size:14px">Temporary password</td>
          <td style="padding:8px 0;font-weight:600;font-family:monospace;font-size:16px;letter-spacing:1px">${this.esc(tempPassword)}</td>
        </tr>
      </table>

      <div style="background:#fefce8;border-left:4px solid #ca8a04;padding:12px 16px;border-radius:4px;margin-bottom:16px">
        You will be required to <strong>change this password</strong> on your first login.
      </div>
      <p style="margin:0;color:#6b7280;font-size:13px">
        Do not share this email with anyone.
      </p>
      ${this.htmlFooter()}
    `;
  }

  private passwordChangedText(username: string, changedByAdmin: boolean = false): string {
    const changeMessage = changedByAdmin
      ? 'Your password was reset by an administrator. You will be required to set a new password on your next login.'
      : 'Your university account password was just changed.'

    return [
      `Hello ${username},`,
      '',
      changeMessage,
      '',
      'If you did not expect this change, contact IT support immediately.',
      '',
      'University IT Security',
    ].join('\n')
  }

  private passwordChangedHtml(username: string, changedByAdmin: boolean = false): string {
    const changeMessage = changedByAdmin
      ? 'Your password was reset by an administrator. You will be required to set a new password on your next login.'
      : 'Your university account password was just changed.'

    return `
      ${this.htmlHeader()}
      <h2 style="margin:0 0 8px">Password update notice</h2>
      <p style="margin:0 0 16px">Hello <strong>${this.esc(username)}</strong>,</p>
      <p style="margin:0 0 16px">${changeMessage}</p>
      <p style="margin:0;color:#6b7280;font-size:14px">
        If you did not expect this change, contact IT support immediately.
      </p>
      ${this.htmlFooter()}
    `;
  }

  private loginWarningText(username: string, attemptsRemaining: number): string {
    return [
      `Hello ${username},`,
      '',
      'A failed login attempt was detected on your account.',
      `You have ${attemptsRemaining} attempt(s) remaining before your account is locked.`,
      '',
      'If this was not you, contact IT support immediately.',
      '',
      'University IT Security',
    ].join('\n')
  }

  private loginWarningHtml(username: string, attemptsRemaining: number): string {
    return `
      ${this.htmlHeader()}
      <h2 style="margin:0 0 8px">Failed login warning</h2>
      <p style="margin:0 0 16px">Hello <strong>${this.esc(username)}</strong>,</p>
      <p style="margin:0 0 12px">A failed login attempt was detected on your account.</p>
      <div style="background:#fef2f2;border-left:4px solid #dc2626;padding:12px 16px;border-radius:4px;margin-bottom:16px">
        You have <strong>${attemptsRemaining} attempt(s)</strong> remaining before your account is locked.
      </div>
      <p style="margin:0;color:#6b7280;font-size:14px">
        If this was not you, contact IT support immediately.
      </p>
      ${this.htmlFooter()}
    `;
  }

  // ===========================
  // Shared HTML layout
  // ===========================
  private htmlHeader(): string {
    return `
      <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:480px;margin:0 auto;padding:32px 24px">
        <p style="margin:0 0 24px;font-size:13px;font-weight:600;color:#6b7280;text-transform:uppercase;letter-spacing:1px">
          University IT Security
        </p>
    `;
  }

  private htmlFooter(): string {
    return `
        <hr style="border:none;border-top:1px solid #e5e7eb;margin:32px 0 16px">
        <p style="margin:0;color:#9ca3af;font-size:12px">
          This is an automated message. Do not reply to this email.
        </p>
      </div>
    `;
  }

  private esc(str: string): string {
    return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;;');
  }
}