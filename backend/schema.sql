-- =============================================================================
-- Database Schema (PostgreSQL)
-- =============================================================================

-- (enumeration) is a data type that allows only a fixed list of values.
CREATE TYPE identity_status AS ENUM (
    'pending',    
    'active',     
    'suspended',  
    'inactive',   
    'archived'    
);

-- top-level identity type (drives ID prefix + sub-tables)
CREATE TYPE identity_type AS ENUM (
    'student',
    'faculty',
    'staff',
    'external'
);

CREATE TYPE student_category AS ENUM (
    'undergraduate',
    'continuing_education',
    'phd',
    'international_exchange'
);

CREATE TYPE faculty_category AS ENUM (
    'tenured',
    'adjunct_part_time',
    'visiting_researcher'
);

CREATE TYPE staff_category AS ENUM (
    'administrative',
    'technical',
    'temporary'
);

CREATE TYPE external_category AS ENUM (
    'contractor_vendor',
    'alumni'
);

-- Gender
CREATE TYPE gender_type AS ENUM (
    'male',
    'female'
);

-- Academic status (used on the student sub-table, separate from lifecycle status)
CREATE TYPE student_academic_status AS ENUM (
    'active',
    'suspended',
    'graduated',
    'expelled'
);

CREATE TYPE hs_diploma_honors AS ENUM (
    'NONE',
    'FAIRLY_GOOD',
    'GOOD',
    'VERY_GOOD',   
    'EXCELLENT'
);

-- Faculty rank
CREATE TYPE faculty_rank AS ENUM (
    'professor',
    'associate_professor',
    'assistant_professor',
    'lecturer',
    'researcher'
);

-- Contract type
CREATE TYPE contract_type AS ENUM (
    'permanent',
    'fixed_term',
    'hourly',
    'visiting'
);

-- =============================================================================
-- ID GENERATION SUPPORT TABLE
-- =============================================================================
-- used to generate unique [TYPE][YEAR][SEQ] ids
-- Puropose: store the last used number for each type/year, so the system can generate the next ID
-- if two users are added at the same time, the database makes sure no two people get the same sequence number
CREATE TABLE id_counters (
    type_prefix  VARCHAR(3)  NOT NULL,  -- STU, FAC, STF, PHD, TMP, EXT, ALM
    year         SMALLINT    NOT NULL,
    last_seq     INT         NOT NULL DEFAULT 0,
    max_value    INT         NOT NULL,

    PRIMARY KEY (type_prefix, year),
    CONSTRAINT uq_id_sequences_prefix_year UNIQUE (type_prefix, year),
    CONSTRAINT chk_seq_within_cap          CHECK (last_seq <= max_value)
);

INSERT INTO id_counters (type_prefix, year, last_seq, max_value) VALUES
    ('STU', EXTRACT(YEAR FROM CURRENT_DATE)::SMALLINT,  0, 15000),
    ('PHD', EXTRACT(YEAR FROM CURRENT_DATE)::SMALLINT,  0,  1000),
    ('FAC', EXTRACT(YEAR FROM CURRENT_DATE)::SMALLINT,  0,  1200),
    ('STF', EXTRACT(YEAR FROM CURRENT_DATE)::SMALLINT,  0,   800),
    ('TMP', EXTRACT(YEAR FROM CURRENT_DATE)::SMALLINT,  0,   500),
    ('EXT', EXTRACT(YEAR FROM CURRENT_DATE)::SMALLINT,  0, 99999),
    ('ALM', EXTRACT(YEAR FROM CURRENT_DATE)::SMALLINT,  0, 99999);

-- =============================================================================
-- CORE IDENTITY TABLE  (shared fields for ALL types)
-- =============================================================================
CREATE TABLE identities (

  identity_id     VARCHAR(15)     PRIMARY KEY,
  identity_type   identity_type   NOT NULL,
  sub_category    VARCHAR(30)     NOT NULL,
  status          identity_status NOT NULL DEFAULT 'pending',

  first_name      VARCHAR(100)    NOT NULL,
  last_name       VARCHAR(100)    NOT NULL,
  date_of_birth   DATE            NOT NULL, -- ISO format  YYYY-MM-DD
  place_of_birth  VARCHAR(100)    NOT NULL,
  nationality     VARCHAR(60)     NOT NULL,
  gender          gender_type     NOT NULL,
  personal_email  VARCHAR(255)    NOT NULL,
  phone_number    VARCHAR(20)     NOT NULL,

  -- Set on the new row when created via role upgrade (references previous identity_id)
  upgraded_from_id VARCHAR(15)    REFERENCES identities (identity_id),

  -- Audit 
  created_at      TIMESTAMPTZ     NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ     NOT NULL DEFAULT NOW(),

  CONSTRAINT    uq_identities_code      UNIQUE (identity_id),
  CONSTRAINT    chk_first_name_min_len  CHECK (char_length(trim(first_name))  >= 2),
  CONSTRAINT    chk_last_name_min_len   CHECK (char_length(trim(last_name))  >= 2),
  CONSTRAINT    chk_dob_not_future      CHECK (date_of_birth < CURRENT_DATE),
  CONSTRAINT    chk_phone_digits_only   CHECK (phone_number IS NULL OR phone_number ~ '^0\d{9}$'),
  CONSTRAINT    chk_email_format        CHECK (personal_email ~* '^[A-Z0-9._%+\-]+@[A-Z0-9.\-]+\.[A-Z]{2,}$')
);

-- index is a data structure that makes searching rows faster (common search)
CREATE INDEX idx_identities_last_name  ON identities (last_name);
CREATE INDEX idx_identities_email      ON identities (personal_email);
CREATE INDEX idx_identities_type       ON identities (identity_type);
CREATE INDEX idx_identities_created_at ON identities (created_at); 
CREATE INDEX idx_identities_status     ON identities (status);
-- Duplicate detection: same name + same DOB
CREATE INDEX idx_identities_dup_check  ON identities (first_name, last_name, date_of_birth);
CREATE INDEX idx_identities_upgraded_from ON identities (upgraded_from_id) WHERE upgraded_from_id IS NOT NULL;

-- Email unique only for identities still in an active lifecycle (inactive/archived may share address with replacement)
CREATE UNIQUE INDEX uq_identities_email_active
  ON identities (personal_email)
  WHERE status NOT IN ('inactive', 'archived');


-- =============================================================================
-- STUDENT DETAIL TABLE
-- =============================================================================
-- CASCADE = automatic propagation of deletion
-- If the parent row is deleted → all related child rows are deleted automatically.
CREATE TABLE students (
    identity_id         VARCHAR(15)             PRIMARY KEY  REFERENCES identities(identity_id) ON DELETE CASCADE,

    -- Academic information
    national_id_number  VARCHAR(30)             UNIQUE,
    hs_diploma_type     VARCHAR(100),           -- Baccalaureate Sciences, Maths, Tech Maths, Gestion, Lettres et Philo, Langues
    hs_diploma_year     SMALLINT,
    hs_diploma_honors   hs_diploma_honors,      
    program             VARCHAR(150)            NOT NULL,
    entry_year          SMALLINT                NOT NULL,
    academic_status     student_academic_status NOT NULL DEFAULT 'active',
    faculty_name        VARCHAR(150)            NOT NULL,
    department          VARCHAR(150)            NOT NULL,
    group_name          VARCHAR(30),            -- TD/TP group

    -- Financial
    scholarship         BOOLEAN                 NOT NULL DEFAULT FALSE,

    -- PhD-specific (nullable for non-PhD students)
    supervisor_id       VARCHAR(15)             REFERENCES identities(identity_id) ON DELETE SET NULL,
    phd_start_date      DATE,
    phd_expected_end    DATE
);


-- =============================================================================
-- FACULTY DETAIL TABLE
-- =============================================================================
CREATE TABLE faculty  (
  identity_id         VARCHAR(15)             PRIMARY KEY  REFERENCES identities(identity_id) ON DELETE CASCADE,

  -- Professional information
  rank                    faculty_rank    NOT NULL,
  employment_category     faculty_category NOT NULL,
  appointment_start_date  DATE            NOT NULL,
  primary_department      VARCHAR(150)    NOT NULL,
  -- Secondary departments stored as a simple text array
  secondary_departments   TEXT[],
  office_building         VARCHAR(100),
  office_floor            SMALLINT,
  office_room             VARCHAR(20),
  phd_institution         VARCHAR(200),
  research_areas          TEXT[],         -- e.g. ['AI', 'cybersec', 'networks']
  habilitation            BOOLEAN         NOT NULL DEFAULT FALSE,

  -- Contract information
  contract_type           contract_type   NOT NULL,
  contract_start_date     DATE            NOT NULL,
  contract_end_date       DATE,           -- NULL means open-ended
  teaching_hours_per_year NUMERIC(6,2)    -- 6 digits, 2 digits after decimal (180.00)
);


-- =============================================================================
-- STAFF DETAIL TABLE
-- =============================================================================
CREATE TABLE staff (
  identity_id         VARCHAR(15)     PRIMARY KEY  REFERENCES identities(identity_id) ON DELETE CASCADE,

  assigned_department VARCHAR(150)    NOT NULL,
  job_title           VARCHAR(150)    NOT NULL,
  grade               VARCHAR(50),
  entry_date          DATE            NOT NULL
);


-- =============================================================================
-- EXTERNALS DETAIL TABLE
-- =============================================================================
CREATE TABLE externals (
  identity_id         VARCHAR(15)     PRIMARY KEY  REFERENCES identities(identity_id) ON DELETE CASCADE,

  -- Contractor fields
  company_name        VARCHAR(200),
  access_purpose      TEXT,
  access_start_date   DATE,
  access_end_date     DATE,

  -- Alumni fields
  graduation_year     SMALLINT,
  graduated_program   VARCHAR(150),
  alumni_network_opt_in BOOLEAN       DEFAULT FALSE
);


-- =============================================================================
-- MODIFICATION HISTORY TABLE (audit log)  (track ANY field change)
-- =============================================================================
-- every UPDATE to `identities` or any sub-table appends a row here.
-- the application layer or triggers writes these records.
-- 1 to * many relationshipe
CREATE TABLE identity_history (
  history_id      BIGSERIAL       PRIMARY KEY,   -- BIGSERIAL = auto-incrementing 64-bit integer  1, 2, ...
  identity_id     VARCHAR(15)     NOT NULL REFERENCES identities(identity_id) ON DELETE CASCADE,
  field_name      VARCHAR(100)    NOT NULL,
  old_value       TEXT,
  new_value       TEXT,
  changed_at      TIMESTAMPTZ     NOT NULL DEFAULT NOW(),
  changed_by      VARCHAR(100)   -- username / API caller (no auth yet, can be NULL)
);

-- search (Show me all changes for this identity)
CREATE INDEX idx_history_identity ON identity_history (identity_id, changed_at DESC);


-- =============================================================================
-- STATUS TRANSITION LOG TABLE (tracks only status changes)
-- =============================================================================
CREATE TABLE status_transitions (
    transition_id   BIGSERIAL       PRIMARY KEY,
    identity_id     VARCHAR(15)     NOT NULL REFERENCES identities(identity_id) ON DELETE CASCADE,
    old_status      identity_status NOT NULL,
    new_status      identity_status NOT NULL,
    reason          TEXT,
    changed_at      TIMESTAMPTZ     NOT NULL DEFAULT NOW(),
    changed_by      VARCHAR(100)
);

-- search (Show me all status changes for this identity)
CREATE INDEX idx_transitions_identity ON status_transitions (identity_id, changed_at DESC);


-- ######################################@##########
-- ############   FUNCTIONS & TRIGGERS  ############
-- #################################################

-- =============================================================================
-- FUNCTION: next_identity_id(prefix, year)
-- atomically increments the counter and returns the next formatted ID.
-- this function is used when inserting a new row into the identities table.
-- example: next_identity_id('STU', 2024) → 'STU202400042'
-- =============================================================================

CREATE OR REPLACE FUNCTION next_identity_id(
  p_prefix    VARCHAR(3),
  p_year      SMALLINT
) RETURNS VARCHAR(15)
LANGUAGE plpgsql
AS $$
DECLARE
  v_seq     INT;
  v_max     INT;
  v_id      VARCHAR(15);
BEGIN
  SELECT last_seq, max_value
    INTO v_seq, v_max
    FROM id_counters
    WHERE type_prefix = p_prefix
    AND   year = p_year
    FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION
        'No id_counter row for prefix=% year=%. seed the table first.',
        p_prefix, p_year;
  END IF;

  IF v_seq >= v_max THEN
    RAISE EXCEPTION
        'identifier capacity exhausted for prefix=% year=% (max=%).',
        p_prefix, p_year, v_max;
  END IF;

  UPDATE id_counters 
    SET last_seq  = last_seq + 1
    WHERE type_prefix = p_prefix
    AND year = p_year
    RETURNING last_seq INTO v_seq;

  -- v_id = PREFIX + 4-digit year + 5-digit zero-padded sequence
  v_id := p_prefix || p_year::TEXT || LPAD(v_seq::TEXT, 5, '0');

  RETURN v_id;
END;
$$;


-- =============================================================================
-- FUNCTION: validate_status_transition(old, new)
-- enforces the allowed lifecycle transitions.
-- =============================================================================
CREATE OR REPLACE FUNCTION validate_status_transition(
    p_old   identity_status,
    p_new   identity_status
)
RETURNS BOOLEAN
LANGUAGE plpgsql
AS $$
BEGIN
    RETURN CASE
        WHEN p_old = 'pending'   AND p_new = 'active'     THEN TRUE   -- verified
        WHEN p_old = 'pending'   AND p_new = 'inactive'   THEN TRUE   -- role upgrade
        WHEN p_old = 'active'    AND p_new = 'suspended'  THEN TRUE   -- admin decision
        WHEN p_old = 'suspended' AND p_new = 'active'     THEN TRUE   -- resolved
        WHEN p_old = 'active'    AND p_new = 'inactive'   THEN TRUE   -- end of affiliation
        WHEN p_old = 'inactive'  AND p_new = 'archived'   THEN TRUE   -- after 5 years
        ELSE FALSE
    END;
END;
$$;


-- =============================================================================
-- TRIGGER: enforce status transition rules on identities.status
-- =============================================================================
CREATE OR REPLACE FUNCTION trg_enforce_status_transition()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_changed_by  VARCHAR(100);
  v_reason      TEXT;
BEGIN
  -- Triggers only see the row being updated (OLD and NEW), they don’t take parameters like a normal function.
  -- In UPDATE triggers, PostgreSQL gives you two virtual rows:
  -- OLD = row before update
  -- NEW = row after update 
  -- IS DISTINCT FROM  ->   !==
  -- if we don't update status then NEW.status it just holds the same value as OLD.status
  -- meaning `IS DISTINCT FROM` returns false 
  -- and the status block is skipped entirely.
  -- The trigger just stamps `updated_at` and returns.
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NOT validate_status_transition(OLD.status, NEW.status) THEN
      RAISE EXCEPTION
        'Invalid status transition from % to %',
        OLD.status, NEW.status;
    END IF;

    -- Read session variables set by the caller
    v_changed_by := current_setting('app.changed_by', true); -- 'true' = don't error if missing
    v_reason     := current_setting('app.change_reason', true);

    INSERT INTO status_transitions (identity_id, old_status, new_status, changed_by, reason) 
      VALUES (NEW.identity_id, OLD.status, NEW.status, v_changed_by, v_reason);
  END IF;

  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

-- TRIGGER the database calles it automatically
-- it attached to the identities table means whenever we run "UPDATE identities SET .... " -> 
-- postgreSQL automatically stop. run "trg_enforce_status_transition()". then continues or block the update.
CREATE TRIGGER enforce_status_transition
  BEFORE UPDATE ON identities
  FOR EACH ROW  -- The trigger runs once for every row that is being updated.
  EXECUTE FUNCTION trg_enforce_status_transition();



-- -- ######################################@##########
-- -- ############  VIEW                   ############
-- -- #################################################

-- -- =============================================================================
-- -- VIEW: v_identities_full
-- -- flat view joining the core table with every sub-table.
-- -- useful for the "detailed profile" API endpoint.
-- -- =============================================================================
-- -- VIEW It doesn’t store data itself.
-- -- it just a saved SQL query that you can treat like a table. (shortcut to a complex query)
-- -- LEFT JOIN ensures all identities appear even if they are not students, faculty, staff, or externals. not like INNER JOIN.
-- CREATE OR REPLACE VIEW v_identities_full AS
-- SELECT
--   -- Core fields
--   i.identity_id,
--   i.identity_type,
--   i.sub_category,
--   i.status,
--   i.first_name,
--   i.last_name,
--   i.date_of_birth,
--   i.place_of_birth,
--   i.nationality,
--   i.gender,
--   i.personal_email,
--   i.phone_number,
--   i.created_at,
--   i.updated_at,

--   -- Student fields
--   s.national_id_number,
--   s.hs_diploma_type,
--   s.hs_diploma_year,
--   s.hs_diploma_honors,
--   s.program,
--   s.entry_year,
--   s.academic_status,
--   s.faculty_name,
--   s.department,
--   s.group_name,
--   s.scholarship,
--   s.supervisor_id,
--   s.phd_start_date,
--   s.phd_expected_end,

--   -- Faculty fields
--   f.rank,
--   f.employment_category,
--   f.appointment_start_date,
--   f.primary_department,
--   f.secondary_departments,
--   f.office_building,
--   f.office_floor,
--   f.office_room,
--   f.phd_institution,
--   f.research_areas,
--   f.habilitation,
--   f.contract_type,
--   f.contract_start_date,
--   f.contract_end_date,
--   f.teaching_hours_per_year,

--   -- Staff fields
--   st.assigned_department,
--   st.job_title,
--   st.grade,
--   st.entry_date,

--   -- External fields
--   e.company_name,
--   e.access_purpose,
--   e.access_start_date,
--   e.access_end_date,
--   e.graduation_year,
--   e.graduated_program,
--   e.alumni_network_opt_in

-- FROM identities i
-- LEFT JOIN students  s  ON i.identity_id = s.identity_id
-- LEFT JOIN faculty   f  ON i.identity_id = f.identity_id
-- LEFT JOIN staff     st ON i.identity_id = st.identity_id
-- LEFT JOIN externals e  ON i.identity_id = e.identity_id;


--############
--# comments
--############

COMMENT ON TABLE  identities         IS 'Core identity record — one row per person per role';
COMMENT ON TABLE  students           IS 'Student-specific fields; 1-to-1 with identities';
COMMENT ON TABLE  faculty            IS 'Faculty-specific fields; 1-to-1 with identities';
COMMENT ON TABLE  staff              IS 'Staff-specific fields; 1-to-1 with identities';
COMMENT ON TABLE  externals          IS 'External-specific fields (contractors + alumni)';
COMMENT ON TABLE  identity_history   IS 'Field-level audit for every identity update';
COMMENT ON TABLE  status_transitions IS 'Dedicated log of lifecycle status changes';
COMMENT ON TABLE  id_counters        IS 'Atomic counters used to generate unique IDs per type/year';