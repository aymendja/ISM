// src/db/idGenerator.ts

// map an identity type + sub-category to the correct 3-letter prefix
// then calls the PostgreSQL next_identity_id() function to get the next ID.

import { PoolClient } from "pg";
import { IdentityType } from '../identity/types/identity.types';

// --- prefix mapping
// keep this in sync with the id_counters seed in scheme.sql
export function getPrefix(type: IdentityType, subCategory: string): string {
  if (type === 'student') return subCategory === 'phd' ? 'PHD' : 'STU';
  if (type === 'faculty') return 'FAC';
  if (type === 'staff')   return subCategory === 'temporary' ? 'TMP' : 'STF';
  if (type === 'external') return subCategory === 'alumni' ? 'ALM' : 'EXT';

  throw new Error(`Unkown identity`);
}


// --- call the DB function
export async function generateIdentityId(client: PoolClient, type: IdentityType, subCategory: string): Promise<string> {
  const prefix = getPrefix(type, subCategory);
  const year = new Date().getFullYear();

  const results = await client.query<{ next_identity_id: string}> (
    `SELECT next_identity_id($1, $2) AS next_identity_id`,
    [prefix, year]
  );

  return results.rows[0].next_identity_id;
}


// ========= TEST =============
// import pool from './pool';

// async function test() {
//   const client = await pool.connect();

//   try {
//     const nextId = await generateIdentityId(client, 'student', 'php');
//     console.log("Next identity ID:", nextId);
//   } catch (err) {
//     console.error(err);
//   } finally {
//     client.release();
//   }
// }

// test();