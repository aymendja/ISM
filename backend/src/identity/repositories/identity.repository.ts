// src/repositories/identity.repository.ts
// All direct database queries live here.
// The service layer calls these functions; controllers never touch SQL.

import { PoolClient, Pool } from 'pg';
import {
  Identity,
  IdentityType,
  FullIdentity,
  CreateIdentityBody,
  UpdateIdentityBody,
  SearchQuery,
  IdentityStatus,
} from '../types/identity.types';
import { generateIdentityId } from '../../db/idGenerator';

// create 
/**
 * inserts into `identities` + the correct sub-table inside a single transaction.
 * returns the newly created full profile.
 */
export async function createIdentity(client: PoolClient, body: CreateIdentityBody): Promise<Identity> {
  // 1. generate a unique ID using the DB counter function
  const identity_id = await generateIdentityId(client, body.identity_type, body.sub_category);

  // 2. insert core identity row
  const result = await client.query<Identity>(
    `INSERT INTO identities
      (identity_id, identity_type, sub_category,
        first_name, last_name, date_of_birth, place_of_birth,
        nationality, gender, personal_email, phone_number)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
     RETURNING *`,
    [
      identity_id,
      body.identity_type,
      body.sub_category,
      body.first_name.trim(),
      body.last_name.trim(),
      body.date_of_birth,
      body.place_of_birth.trim(),
      body.nationality.trim(),
      body.gender,
      body.personal_email.toLowerCase().trim(),
      body.phone_number.trim(),
    ]
  );

  // 3. insert into the matching sub-table (if detail data was provided)
  if (body.detail) {
    await insertDetail(client, body.identity_type, identity_id, body.detail);
  }

  return result.rows[0];
}

/**
 * Upgrades an identity inside an existing transaction.
 * IMPORTANT: order is intentional to satisfy the partial unique email index:
 * 1) mark old identity inactive (removes it from uq_identities_email_active)
 * 2) insert new identity (can reuse the same email)
 * 3) set upgraded_from_id on the new identity
 */
export async function upgradeIdentity(
  client: PoolClient,
  sourceIdentityId: string,
  body: CreateIdentityBody
): Promise<{ oldProfile: FullIdentity; newProfile: FullIdentity }> {
  const lock = await client.query<Identity>(
    `SELECT * FROM identities WHERE identity_id = $1 FOR UPDATE`,
    [sourceIdentityId]
  );
  if (!lock.rows[0]) {
    throw new Error('SOURCE_NOT_FOUND');
  }

  const newId = await generateIdentityId(client, body.identity_type, body.sub_category);

  const reason = `Upgraded to ${body.identity_type} ${newId}`;
  await client.query(`SELECT set_config('app.changed_by', $1, true)`, ['system']);
  await client.query(`SELECT set_config('app.change_reason', $1, true)`, [reason]);

  await client.query(
    `UPDATE identities SET status = 'inactive'::identity_status WHERE identity_id = $1`,
    [sourceIdentityId]
  );

  await client.query<Identity>(
    `INSERT INTO identities
      (identity_id, identity_type, sub_category,
        first_name, last_name, date_of_birth, place_of_birth,
        nationality, gender, personal_email, phone_number)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [
      newId,
      body.identity_type,
      body.sub_category,
      body.first_name.trim(),
      body.last_name.trim(),
      body.date_of_birth,
      body.place_of_birth.trim(),
      body.nationality.trim(),
      body.gender,
      body.personal_email.toLowerCase().trim(),
      body.phone_number.trim(),
    ]
  );

  if (body.detail) {
    await insertDetail(client, body.identity_type, newId, body.detail);
  }

  await client.query(
    `UPDATE identities SET upgraded_from_id = $1 WHERE identity_id = $2`,
    [sourceIdentityId, newId]
  );

  const oldProfile = await getIdentityById(client, sourceIdentityId);
  const newProfile = await getIdentityById(client, newId);
  if (!oldProfile || !newProfile) {
    throw new Error('Failed to load profiles after upgrade');
  }
  return { oldProfile, newProfile };
}


// read 
/** returns the full joined profile, or null if not found. */
export async function getIdentityById(pool: Pool | PoolClient, identity_id: string): Promise<FullIdentity | null> {

  //  1 — fetch core row
  const coreResult = await pool.query<Identity>(
    'SELECT * FROM identities WHERE identity_id = $1',
    [identity_id]
  );
  if (!coreResult.rows[0]) return null;
  const core = coreResult.rows[0];

  // 2 — fetch the matching sub-table
  const tableMap: Record<IdentityType, string> = {
    student: "students",
    faculty: "faculty",
    staff: "staff",
    external: "externals",
  };
  const table = tableMap[core.identity_type];

  const detailResult = await pool.query(
    `SELECT * FROM ${table} d WHERE d.identity_id = $1`,
    [identity_id]
  );
  const detail = detailResult.rows[0] ?? {};

  // 3 - merge: core fields first, then type-specific detail fields
  return { ...core, ...detail };
}

/** multi-param search with pagination. Returns rows + total count. */
export async function searchIdentities(pool: Pool, query: SearchQuery): Promise<{ rows: Identity[]; total: number }> {
  const conditions: string[] = [];
  const params: unknown[] = [];
  let idx = 1;

  // joins (only added when the filter actually needs the sub-table)
  const joins: string[] = [];

  // department can live in (student.department, faculty.primary_department, staff assigned_department)
  // year live in 
  // we search all three with single filter
  const needsDeptJoin = !!query.department;
  const needsYearJoin = !!query.year;
  const needsSubJoin = needsDeptJoin || needsYearJoin;

  if (needsSubJoin) {
    joins.push('LEFT JOIN students  s  ON i.identity_id = s.identity_id');
    joins.push('LEFT JOIN faculty   f  ON i.identity_id = f.identity_id');
    joins.push('LEFT JOIN staff     st ON i.identity_id = st.identity_id');
  }

  // build WHERE clauses dynamically
  if (query.name) {
    conditions.push(`(first_name ILIKE $${idx} OR last_name ILIKE $${idx})`);
    params.push(`%${query.name}%`);
    idx++;
  }
  if (query.email) {
    conditions.push(`personal_email ILIKE $${idx}`);
    params.push(`%${query.email}%`);
    idx++;
  }
  if (query.type) {
    conditions.push(`identity_type = $${idx}`);
    params.push(query.type);
    idx++;
  }
  if (query.sub_category) {
    conditions.push(`sub_category = $${idx}`);
    params.push(query.sub_category);
    idx++;
  }
  if (query.status) {
    conditions.push(`status = $${idx}`);
    params.push(query.status);
    idx++;
  }

  // where conditions on sub-tables (only when joins are present)
  if (query.department) {
    // match against all three possible department columns
    conditions.push(
      `(s.department       ILIKE $${idx}` +
      ` OR f.primary_department ILIKE $${idx}` +
      ` OR st.assigned_department ILIKE $${idx})`
    );
    params.push(`%${query.department}%`);
    idx++;
  }

  if (query.year) {
    // entry_year for students, EXTRACT(year) from appointment_start_date for faculty
    conditions.push(
      `(s.entry_year = $${idx}` +
      ` OR EXTRACT(YEAR FROM f.appointment_start_date)::INT = $${idx}` +
      ` OR EXTRACT(YEAR FROM st.entry_date)::INT = $${idx})`
    );
    params.push(query.year);
    idx++;
  }

  const joinClause = joins.length ? joins.join(' ') : '';
  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  // Total count (for pagination metadata)
  const countResult = await pool.query<{ count: string }>(
    `SELECT COUNT(DISTINCT i.identity_id) AS count
     FROM identities i ${joinClause} ${whereClause}`,
    params
  );
  const total = parseInt(countResult.rows[0].count, 10);

  // Paginated rows
  const limit = Math.min(query.limit ?? 20, 100);  // cap at 100 per page
  const offset = ((query.page ?? 1) - 1) * limit;

  const rowResult = await pool.query<Identity>(
    `SELECT DISTINCT i.*
     FROM identities i ${joinClause} ${whereClause}
     ORDER BY i.created_at DESC
     LIMIT $${idx} OFFSET $${idx + 1}`,
    [...params, limit, offset]
  );

  return { rows: rowResult.rows, total };
}

/** Duplicate detection: same first_name + last_name + date_of_birth */
export async function findDuplicates(
  pool: Pool,
  firstName: string,
  lastName: string,
  dob: string
): Promise<Identity[]> {
  const result = await pool.query<Identity>(
    `SELECT * FROM identities
     WHERE first_name = $1 AND last_name = $2 AND date_of_birth = $3`,
    [firstName.trim(), lastName.trim(), dob]
  );
  return result.rows;
}


//  update 
/**
 * Updates allowed core fields on `identities`.
 * Also writes one row to `identity_history` per changed field.
 * Returns the updated identity row.
 */
export async function updateIdentity(
  client: PoolClient,
  identity_id: string,
  current: Identity,
  body: UpdateIdentityBody
): Promise<FullIdentity | null> {

  // Map incoming fields to their column names
  const updatable: (keyof UpdateIdentityBody)[] = [
    'first_name', 'last_name', 'date_of_birth', 'place_of_birth',
    'nationality', 'gender', 'personal_email', 'phone_number',
  ];

  const setClauses: string[] = [];
  const values: unknown[] = [];
  const historyRows: { field: string; old: string; neo: string }[] = [];

  updatable.forEach(field => {
    if (body[field] !== undefined) {
      const newVal = String(body[field]).trim();
      const oldVal = String(current[field as keyof Identity] ?? '');
      if (newVal !== oldVal) {
        setClauses.push(`${field} = $${values.length + 1}`);   // eg. ['first_name = $0', 'last_name =$1' ]
        values.push(newVal);                                   // eg. ['myfname', 'mylname' ....]
        historyRows.push({ field, old: oldVal, neo: newVal }); // eg. [{ first_name, 'oldname', 'myfname' }, ...]
      }
    }
  });

  if (setClauses.length > 0) {
    values.push(identity_id);
    const result = await client.query<Identity>(
      `UPDATE identities SET ${setClauses.join(', ')} WHERE identity_id = $${values.length} RETURNING *`,
      values
    );

    // Write audit history
    for (const row of historyRows) {
      await client.query(
        `INSERT INTO identity_history (identity_id, field_name, old_value, new_value)
       VALUES ($1, $2, $3, $4)`,
        [identity_id, row.field, row.old, row.neo]
      );
    }

  }

  // Update sub-table detail if provided
  if (body.detail) {
    await updateDetail(client, current.identity_type, identity_id, body.detail);
  }

  const fresh = await getIdentityById(client, identity_id)

  return fresh;
}


// status change 
/**
 * Changes the lifecycle status.
 * The DB trigger handles the transition validation + status_transitions insert.
 * We pass `changed_by` and `reason` via PostgreSQL session variables so the
 * trigger can read them without extra parameters.
 */
export async function changeStatus(
  client: PoolClient,
  identity_id: string,
  newStatus: IdentityStatus,
  reason: string | undefined,
  changedBy: string | undefined
): Promise<Identity> {
  // Pass context to the trigger via session-local settings
  await client.query(`SELECT set_config('app.changed_by',    $1, true)`, [changedBy ?? '']);
  await client.query(`SELECT set_config('app.change_reason', $1, true)`, [reason ?? '']);

  const result = await client.query<Identity>(
    `UPDATE identities SET status = $1 WHERE identity_id = $2 RETURNING *`,
    [newStatus, identity_id]
  );

  return result.rows[0];
}


//  History 
export async function getHistory(pool: Pool, identity_id: string) {
  const result = await pool.query(
    `SELECT * FROM identity_history WHERE identity_id = $1 ORDER BY changed_at DESC`,
    [identity_id]
  );
  return result.rows;
}

export async function getStatusTransitions(pool: Pool, identity_id: string) {
  const result = await pool.query(
    `SELECT * FROM status_transitions WHERE identity_id = $1 ORDER BY changed_at DESC`,
    [identity_id]
  );
  return result.rows;
}


//  Internal helpers 
/** Routes detail insertion to the correct sub-table. */
async function insertDetail(
  client: PoolClient,
  type: string,
  identity_id: string,
  d: Record<string, unknown>
): Promise<void> {
  switch (type) {
    case 'student':
      await client.query(
        `INSERT INTO students
           (identity_id, national_id_number, hs_diploma_type, hs_diploma_year, hs_diploma_honors,
            program, entry_year, academic_status, faculty_name, department, group_name,
            scholarship, supervisor_id, phd_start_date, phd_expected_end)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [
          identity_id,
          d.national_id_number ?? null,
          d.hs_diploma_type ?? null,
          d.hs_diploma_year ?? null,
          d.hs_diploma_honors ?? null,
          d.program,
          d.entry_year,
          d.academic_status ?? 'active',
          d.faculty_name,
          d.department,
          d.group_name ?? null,
          d.scholarship ?? false,
          d.supervisor_id ?? null,
          d.phd_start_date ?? null,
          d.phd_expected_end ?? null,
        ]
      );
      break;

    case 'faculty':
      await client.query(
        `INSERT INTO faculty
           (identity_id, rank, employment_category, appointment_start_date,
            primary_department, secondary_departments, office_building, office_floor,
            office_room, phd_institution, research_areas, habilitation,
            contract_type, contract_start_date, contract_end_date, teaching_hours_per_year)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
        [
          identity_id,
          d.rank,
          d.employment_category,
          d.appointment_start_date,
          d.primary_department,
          d.secondary_departments ?? null,
          d.office_building ?? null,
          d.office_floor ?? null,
          d.office_room ?? null,
          d.phd_institution ?? null,
          d.research_areas ?? null,
          d.habilitation ?? false,
          d.contract_type,
          d.contract_start_date,
          d.contract_end_date ?? null,
          d.teaching_hours_per_year ?? null,
        ]
      );
      break;

    case 'staff':
      await client.query(
        `INSERT INTO staff (identity_id, assigned_department, job_title, grade, entry_date)
         VALUES ($1,$2,$3,$4,$5)`,
        [identity_id, d.assigned_department, d.job_title, d.grade ?? null, d.entry_date]
      );
      break;

    case 'external':
      await client.query(
        `INSERT INTO externals
           (identity_id, company_name, access_purpose, access_start_date, access_end_date,
            graduation_year, graduated_program, alumni_network_opt_in)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [
          identity_id,
          d.company_name ?? null,
          d.access_purpose ?? null,
          d.access_start_date ?? null,
          d.access_end_date ?? null,
          d.graduation_year ?? null,
          d.graduated_program ?? null,
          d.alumni_network_opt_in ?? false,
        ]
      );
      break;
  }
}

/** Routes detail update to the correct sub-table using dynamic SET clauses. */
async function updateDetail(
  client: PoolClient,
  type: string,
  identity_id: string,
  d: Record<string, unknown>
): Promise<void> {

  // Build a dynamic UPDATE for only the fields that were provided
  // entries is the detail obj that we pass
  const entries = Object.entries(d).filter(([, v]) => v !== undefined);
  if (entries.length === 0) return;

  const tableMap: Record<string, string> = {
    student: 'students',
    faculty: 'faculty',
    staff: 'staff',
    external: 'externals',
  };

  const table = tableMap[type];
  if (!table) return;

  // 1 — fetch the current sub-table row so we can diff old vs new
  const cols = entries.map(([col]) => col).join(', ');
  const currentResult = await client.query<Record<string, unknown>>(
    `SELECT ${cols} FROM ${table} WHERE identity_id = $1`,
    [identity_id]
  );
  const currentRow = currentResult.rows[0] ?? {};

  // 2 — collect only the fields that actually changed
  const changed = entries.filter(([col, newVal]) => {
    const oldVal = currentRow[col];
    // Normalise to string for comparison (handles numbers, booleans, null)
    return String(oldVal ?? '') !== String(newVal ?? '');
  });

  if (changed.length === 0) return;  // nothing really changed,skip both UPDATE and history

  // 3 — run the UPDATE with only the changed fields
  const sets = entries.map(([col], i) => `${col} = $${i + 2}`);
  const values = entries.map(([, v]) => v);

  await client.query(
    `UPDATE ${table} SET ${sets.join(', ')} WHERE identity_id = $1`,
    [identity_id, ...values]
  );

  // 4 — write one history row per changed field
  for (const [col, newVal] of changed) {
    await client.query(
      `INSERT INTO identity_history (identity_id, field_name, old_value, new_value)
       VALUES ($1, $2, $3, $4)`,
      [identity_id, col, String(currentRow[col] ?? ''), String(newVal ?? '')]
    );
  }
}


//  delete

/**
 * Hard-deletes and identity row.
 * CASCADE on all sub-tables (student, faculty, staff, externals, identity_history, status_transitions)
 * allow cleanup automatically.
 * return true if rows was deleted, false if no ID found
 */
export async function deleteIdentity(
  pool: Pool,
  identity_id: string
): Promise<boolean> {
  const result = await pool.query(
    'DELETE FROM identities WHERE identity_id = $1',
    [identity_id]
  );
  return (result.rowCount ?? 0) > 0;
}