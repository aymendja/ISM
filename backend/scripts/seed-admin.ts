// scripts/seed-admin.ts
// Run once to insert the first IT Admin into the database.
//
// Usage:
//   npx ts-node scripts/seed-admin.ts
//
// The script will:
//   1. Hash the password with bcrypt cost=12
//   2. INSERT into identities, auth_accounts, and auth_passwords
//   3. Print the login credentials to the console

import bcrypt from 'bcrypt';
import { Pool } from 'pg';
import dotenv from 'dotenv';

dotenv.config();

// ─── Seed values — change before running ────────────────────────────────────
const SEED = {
  // Identity fields (must match your identities table columns)
  identity_id:    'ADM202600001',
  first_name:     'Super',
  last_name:      'Admin',
  date_of_birth:  '1990-01-01',
  place_of_birth: 'batna',
  gender: 'male',
  phone_number: '0231231234',
  personal_email: process.env.ADMIN_SEED_EMAIL ?? 'admin@gmail.com',
  identity_type:  'staff',
  sub_category:   'it_admin',
  nationality:    'DZ',
  status:         'active',

  // Auth fields
  username:       process.env.ADMIN_SEED_USERNAME ?? 'it.admin',
  password:       process.env.ADMIN_SEED_PASSWORD ?? 'Admin@Seed1234!',
  auth_level:     'L4' as const,
};
// ─────────────────────────────────────────────────────────────────────────────

async function seed() {
  const pool = new Pool({
    host:     process.env.DB_HOST     ?? 'localhost',
    port:     parseInt(process.env.DB_PORT ?? '5432'),
    database: process.env.DB_NAME     ?? 'mydb',
    user:     process.env.DB_USER     ?? 'admin',
    password: process.env.DB_PASSWORD ?? 'secret',
  });

  const client = await pool.connect();

  try {
    console.log('⏳ Hashing password (bcrypt cost=12, takes ~1s)...');
    const passwordHash = await bcrypt.hash(SEED.password, 12);

    await client.query('BEGIN');

    // ── 1. Insert identity (skip if already exists) ──────────────────────────
    await client.query(`
      INSERT INTO identities (
        identity_id, first_name, last_name, date_of_birth, place_of_birth,
        gender, phone_number, personal_email, identity_type, sub_category,
        nationality, status
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
      ON CONFLICT (identity_id) DO UPDATE SET
        first_name     = EXCLUDED.first_name,
        last_name      = EXCLUDED.last_name,
        date_of_birth  = EXCLUDED.date_of_birth,
        place_of_birth = EXCLUDED.place_of_birth,
        gender         = EXCLUDED.gender,
        phone_number   = EXCLUDED.phone_number,
        personal_email = EXCLUDED.personal_email,
        identity_type  = EXCLUDED.identity_type,
        sub_category   = EXCLUDED.sub_category,
        nationality    = EXCLUDED.nationality,
        status         = EXCLUDED.status
    `, [
      SEED.identity_id, SEED.first_name, SEED.last_name, SEED.date_of_birth,
      SEED.place_of_birth, SEED.gender, SEED.phone_number, SEED.personal_email,
      SEED.identity_type, SEED.sub_category, SEED.nationality, SEED.status,
    ]);

    // ── 2. Insert auth account ────────────────────────────────────────────────
    await client.query(`
      INSERT INTO auth_accounts (
        identity_id, username, auth_level, is_first_login
      ) VALUES ($1, $2, $3, FALSE)
      ON CONFLICT (identity_id) DO UPDATE
        SET username   = EXCLUDED.username,
            auth_level = EXCLUDED.auth_level,
            updated_at = NOW()
    `, [SEED.identity_id, SEED.username, SEED.auth_level]);

    // ── 3. Deactivate any old password and insert new one ────────────────────
    await client.query(`
      UPDATE auth_passwords SET is_current = FALSE WHERE identity_id = $1
    `, [SEED.identity_id]);

    await client.query(`
      INSERT INTO auth_passwords (identity_id, password_hash, is_current)
      VALUES ($1, $2, TRUE)
    `, [SEED.identity_id, passwordHash]);

    await client.query('COMMIT');

    console.log('\n✅ Seed complete!\n');
    console.log('─'.repeat(40));
    console.log(`  identity_id : ${SEED.identity_id}`);
    console.log(`  username    : ${SEED.username}`);
    console.log(`  password    : ${SEED.password}`);
    console.log(`  auth_level  : ${SEED.auth_level}`);
    console.log(`  email       : ${SEED.personal_email}`);
    console.log('─'.repeat(40));


  } catch (err: any) {
    await client.query('ROLLBACK');
    console.error('❌ Seed failed:', err.message);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

seed();