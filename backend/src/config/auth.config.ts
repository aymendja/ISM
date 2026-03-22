// =============================================================================
// src/config/auth.config.ts
// central configuration for the authentication system
// =============================================================================

export const AUTH_CONFIG = {

  bcrypt: {
    rounds: 12,
  },

  password: {
    minLength: 8,
    maxLength: 64,
    historyLimit: 5,
    maxFailedAttempts: 5,
    lockDurationMinutes: 30,
    policyRegex: /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,64}$/
  },


  challenge: {
    expiryMinutes: 10,       // user has 10 min to complete all MFA steps
  },

  otp: {
    length: 6,
    expiryMinutes: 10,
    maxAttempts: 3,
  },

  // totp (RFC 6238)
  totp: {
    issuer: "University Auth",
    algorithm: 'SHA1' as const,
    digits: 6,
    period: 30,       // seconds
    window: 1,    
    backupCodesCount: 8,
  },

  encryption: {
    key: process.env.TOTP_ENCRYPTION_KEY ?? 'CHANGE_ME_32_BYTE_KEY_IN_PROD!!', // 32 chars
    algorithm: 'aes-256-gcm' as const,
  },

  // JWT session
  session: {
    accessTokenExpiryMinutes: 60,
    secret: process.env.JWT_SECRET ?? 'CHANGE_ME_IN_PRODUCTION',
    issuer: 'university-auth',
    audience: 'university-services',
  },
  

  // auth level requirements per identity type/sub-category
  authLevelDefaults: {
    // Students
    student_undergraduate:          'L1',
    student_continuing_education:   'L1',
    student_phd:                    'L1',
    student_international_exchange: 'L2',   // international must use L2

    // Faculty
    faculty_tenured:                'L2',
    faculty_adjunct_part_time:      'L2',
    faculty_visiting_researcher:    'L2',
    faculty_department_head:        'L3',   // set explicitly at provisioning

    // Staff
    staff_administrative:           'L2',
    staff_technical:                'L2',
    staff_hr_payroll:               'L3',   // job_title contains HR/Payroll
    staff_it_admin:                 'L4',   // IT admins always L4
    staff_temporary:                'L1',

    // External
    external_contractor_vendor:     'L1',
    external_alumni:                'L1',
  } as const,

} as const;

export type AuthConfigType = typeof AUTH_CONFIG