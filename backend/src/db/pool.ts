// src/db/pool.ts
// single shared pg.pool instance used across the entire app
// importing this file from anywhere always returns the same pool object
import { Pool, types } from "pg";
import 'dotenv/config';

// prevent pg from converting DATE columns to JS Date objects 
// By default pg parses DATE → JS Date → JSON serializes as '2001-02-27T23:00:00.000Z'
// (loses a day for UTC+1 and any other positive-offset timezone).
// Returning the raw string keeps it exactly as stored in PostgreSQL: '2001-02-28'.
types.setTypeParser(types.builtins.DATE, (val: string) => val);          // DATE   → 'YYYY-MM-DD'
types.setTypeParser(types.builtins.TIMESTAMP, (val: string) => val);     // TIMESTAMP  → string
types.setTypeParser(types.builtins.TIMESTAMPTZ, (val: string) => val);   // TIMESTAMPTZ → string

// the pool keeps connections alive and reuses them 
// instead of opening/closing a connection on every request.
export const pool = new Pool ({
  host:   process.env.DB_HOST,
  port:   Number(process.env.DB_PORT),
  database: process.env.DB_NAME,
  user:   process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  // Keep up to 10 idle connections open 
  // so we don't pay reconnect cost on every request
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 2_000,
});

// test the connection on startup
pool.connect()
  .then(client => {
    console.log(`✅ Connected to postgreSQL`);
    client.release() // give the connection back to the pool
  })
  .catch(err => {
    console.log(`❌ Database connection failed  ${err.message}`);
    process.exit(1); // crash early if DB is unreachable;
  });
