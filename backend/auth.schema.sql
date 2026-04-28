--######################################################################
--- authentication shecma
--- extend: schema.sql
--######################################################################

--======================================================================
-- ENUMS
--======================================================================

CREATE TYPE auth_level AS ENUM ('L1','L2','L3','L4');
-- L1 = password only
-- L2 = password + email otp
-- L3 = password + email otp + 
-- L4 = password + email otp + totp + security question

CREATE TYPE auth_event_type AS ENUM (
  'login_success',
  'login_failed',
  'login_locked',
  'login_unlocked',
  'password_changed',
  'password_reset_requested',
  'password_policy_violation',
  'mfa_email_otp_sent',
  'mfa_email_otp_verified',
  'mfa_email_otp_failed',
  'mfa_totp_setup',
  'mfa_totp_verified',
  'mfa_totp_failed',
  'mfa_security_question_set',
  'mfa_security_question_failed',
  'mfa_security_question_verified',
  'session_created',
  'session_revoked',
  'session_expired',
  'first_login',
  'account_provisioned',
  'account_locked',
  'account_unlocked'
);


--======================================================================
-- auth accounts: stores credentials state and lock status 
--======================================================================
CREATE TABLE auth_accounts (
  identity_id           VARCHAR(15)     PRIMARY KEY 
                                        REFERENCES identities(identity_id) ON DELETE CASCADE,

  username              VARCHAR(100)    NOT NULL UNIQUE,
  auth_level            auth_level      NOT NULL DEFAULT 'L1',
  
  -- lock management
  is_locked             BOOLEAN         NOT NULL DEFAULT FALSE,
  locked_until          TIMESTAMPTZ,    -- NULL = permanent lock by admin
  locked_reason         TEXT,
  failed_attempts       SMALLINT        NOT NULL DEFAULT 0,

  -- first-login flag: forces password change + MFA setup
  is_first_login        BOOLEAN         NOT NULL DEFAULT TRUE,

  -- Timestamps
  password_changed_at   TIMESTAMPTZ,
  last_login_at         TIMESTAMPTZ,
  last_login_ip         INET,
  created_at            TIMESTAMPTZ     NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ     NOT NULL DEFAULT NOW(),

  CONSTRAINT chk_failed_attempts_non_negative CHECK (failed_attempts >= 0),
  CONSTRAINT chk_username_min_len             CHECK (char_length(trim(username)) >= 3)
);

CREATE INDEX idx_auth_accounts_username ON auth_accounts (username);
CREATE INDEX idx_auth_accounts_locked   ON auth_accounts (is_locked) WHERE is_locked = TRUE;


--======================================================================
-- auth password: store current + historical hash for reuse prevention 
--======================================================================
CREATE TABLE auth_passwords (
  password_id     BIGSERIAL       PRIMARY KEY,
  identity_id     VARCHAR(15)     NOT NULL
                                  REFERENCES auth_accounts(identity_id) ON DELETE CASCADE,
  password_hash   VARCHAR(255)    NOT NULL,   -- bcrypt hash, cost=12
  is_current      BOOLEAN         NOT NULL DEFAULT TRUE,
  created_at      TIMESTAMPTZ     NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_auth_passwords_identity  ON auth_passwords (identity_id, created_at DESC);
CREATE INDEX idx_auth_passwords_current   ON auth_passwords (identity_id) WHERE is_current = TRUE;
-- ensure only one current password per identity
CREATE UNIQUE INDEX uq_auth_password_one_current ON auth_passwords (identity_id) WHERE is_current = TRUE;


--======================================================================
-- auth challenges:
  -- track progress through mfa flows.
  -- destoryed when session is created or expires
--======================================================================
CREATE TABLE auth_challenges (
  challenge_id        UUID            PRIMARY KEY DEFAULT gen_random_uuid(),
  identity_id         VARCHAR(15)     NOT NULL
                                      REFERENCES auth_accounts(identity_id) ON DELETE CASCADE,
  completed_steps     TEXT[]          NOT NULL DEFAULT '{}',
  -- steps: 'password', 'email_otp', 'totp', 'security_question', 'password_change'
  requires_password_change  BOOLEAN   NOT NULL DEFAULT FALSE,
  ip_address          INET,
  user_agent          TEXT,
  expires_at          TIMESTAMPTZ     NOT NULL DEFAULT (NOW() + INTERVAL '10 minutes'),
  created_at          TIMESTAMPTZ     NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_auth_challenges_identity ON auth_challenges (identity_id);
CREATE INDEX idx_auth_challenges_expires  ON auth_challenges (expires_at); -- for cleanup


--======================================================================
-- auth email otp: short lived one-time passwords for L2/L3/L4 email step
--======================================================================
CREATE TABLE auth_email_otp (
  otp_id          BIGSERIAL       PRIMARY KEY,
  identity_id     VARCHAR(15)     NOT NULL
                                  REFERENCES auth_accounts(identity_id) ON DELETE CASCADE,
  otp_hash        VARCHAR(255)    NOT NULL,
  purpose         VARCHAR(30)     NOT NULL, -- 'login' | 'password_reset'
  challenge_id    UUID            REFERENCES auth_challenges(challenge_id) ON DELETE CASCADE,
  is_used         BOOLEAN         NOT NULL DEFAULT FALSE,
  expires_at      TIMESTAMPTZ     NOT NULL,
  created_at      TIMESTAMPTZ     NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_auth_email_otp_identity  ON auth_email_otp (identity_id, created_at DESC);
CREATE INDEX idx_auth_email_otp_challenge ON auth_email_otp (challenge_id) WHERE is_used = FALSE;


--======================================================================
-- auth totp: per identity totp secret for L3/L4
--======================================================================
CREATE TABLE auth_totp (
  identity_id     VARCHAR(15)     PRIMARY KEY
                                  REFERENCES auth_accounts(identity_id) ON DELETE CASCADE,
  secret_encrypted TEXT           NOT NULL,
  is_verified     BOOLEAN         NOT NULL DEFAULT FALSE, -- confirmed with first use
  backup_codes    TEXT[],         -- hashed one-time backup codes (8 codes) 
  created_at      TIMESTAMPTZ     NOT NULL DEFAULT NOW(),
  verified_at     TIMESTAMPTZ
);


--======================================================================
-- auth security questions: one active question per identity for L4
--======================================================================
CREATE TABLE auth_security_questions (
    question_id     BIGSERIAL       PRIMARY KEY,
    identity_id     VARCHAR(15)     NOT NULL
                                    REFERENCES auth_accounts(identity_id) ON DELETE CASCADE,
    question        TEXT            NOT NULL,
    answer_hash     VARCHAR(255)    NOT NULL,       -- bcrypt hash (lowercase, trimmed)
    is_active       BOOLEAN         NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ     NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_auth_security_q_identity ON auth_security_questions (identity_id) WHERE is_active = TRUE;
-- only one active question per identity
CREATE UNIQUE INDEX uq_auth_security_question_active ON auth_security_questions (identity_id) WHERE is_active = TRUE;


--======================================================================
-- auth session: track valid jwt session - enables server-side revocation
--======================================================================
CREATE TABLE auth_sessions (
  session_id      UUID            PRIMARY KEY DEFAULT gen_random_uuid(),
  identity_id     VARCHAR(15)     NOT NULL
                                  REFERENCES auth_accounts(identity_id) ON DELETE CASCADE,
  jti             VARCHAR(255)    NOT NULL UNIQUE, -- JWT ID claim (nanoid)
  auth_level_used auth_level      NOT NULL,
  ip_address      INET,
  user_agent      TEXT,
  is_revoked      BOOLEAN         NOT NULL DEFAULT FALSE,
  revoked_reason  VARCHAR(100),
  expires_at      TIMESTAMPTZ     NOT NULL,
  created_at      TIMESTAMPTZ     NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_auth_sessions_identity   ON auth_sessions (identity_id, created_at DESC);
CREATE INDEX idx_auth_sessions_jti        ON auth_sessions (jti);
CREATE INDEX idx_auth_sessions_active     ON auth_sessions (identity_id) WHERE is_revoked = FALSE;


--======================================================================
-- auth audit log: log of every authentication event
--======================================================================
CREATE TABLE auth_audit_log (
  log_id          BIGSERIAL           PRIMARY KEY,
  identity_id     VARCHAR(15)         REFERENCES auth_accounts(identity_id) ON DELETE SET NULL,
  username        VARCHAR(100),       -- captured at event time (survives account deletion)
  event_type      auth_event_type     NOT NULL,
  event_detail    JSONB,              -- flexible structured payload
  ip_address      INET,
  user_agent      TEXT,
  success         BOOLEAN             NOT NULL,
  created_at      TIMESTAMPTZ         NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_auth_audit_identity  ON auth_audit_log (identity_id, created_at DESC);
CREATE INDEX idx_auth_audit_event     ON auth_audit_log (event_type, created_at DESC);
CREATE INDEX idx_auth_audit_created   ON auth_audit_log (created_at DESC);
CREATE INDEX idx_auth_audit_username  ON auth_audit_log (username);


--^^^^^^^^^^^^^^^^^^^
-- FUNCTIONS:
--^^^^^^^^^^^^^^^^^^^

--======================================================================
-- FUNCTION + TRIGGER: auto update updated_at on auth_accounts 
--======================================================================
CREATE OR REPLACE FUNCTION trg_auth_accounts_updated_at()
RETURNS TRIGGER 
LANGUAGE plpgsql 
AS $$
BEGIN
  NEW.updated_at := NOW(); -- set the current time
  RETURN NEW;             -- NEW = new row being updated
END;
$$;

CREATE TRIGGER auth_accounts_updated_at
      BEFORE UPDATE ON auth_accounts
      FOR EACH ROW
      EXECUTE FUNCTION trg_auth_accounts_updated_at();

--======================================================================
-- FUNCTION: clearnup expired auth_challenges (call periodically) 
--======================================================================
CREATE OR REPLACE FUNCTION cleanup_expired_challenges()
RETURNS INTEGER 
LANGUAGE plpgsql 
AS $$
DECLARE
  deleted_count INTEGER;
BEGIN
  DELETE FROM auth_challenges WHERE expires_at < NOW();
  GET DIAGNOSTICS deleted_count = ROW_COUNT; -- ROW_COUNT = number of rows deleted
  RETURN deleted_count;
END;
$$;

--======================================================================
-- FUNCTION: clearnup expired email OTPs or is_used
--======================================================================
CREATE OR REPLACE FUNCTION cleanup_expired_otps_or_used()
RETURNS INTEGER
LANGUAGE plpgsql 
AS $$
DECLARE
    deleted_count INTEGER;
BEGIN
    DELETE FROM auth_email_otp WHERE expires_at < NOW() OR is_used = TRUE;
    GET DIAGNOSTICS deleted_count = ROW_COUNT;
    RETURN deleted_count;
END;
$$;

--======================================================================
-- FUNCTION: auto-unlock accounts when lockout period expires
--======================================================================
CREATE OR REPLACE FUNCTION unlock_expired_lockouts()
RETURNS INTEGER 
LANGUAGE plpgsql 
AS $$
DECLARE
  unlocked_count INTEGER;
BEGIN
  UPDATE auth_accounts
  SET
      is_locked       = FALSE,
      locked_until    = NULL,
      locked_reason   = NULL,
      failed_attempts = 0
  WHERE is_locked = TRUE 
    AND locked_until IS NOT NULL 
    AND locked_until <= NOW();

  GET DIAGNOSTICS unlocked_count = ROW_COUNT;
  RETURN unlocked_count;
END;
$$;