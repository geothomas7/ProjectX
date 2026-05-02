#!/usr/bin/env node
// Minimal SQL migration runner for ad-hoc data backfills that don't fit the
// `drizzle-kit push` model (e.g. one-shot UPDATEs after a token rename).
//
// Picks up every *.sql file in this directory in sorted order, tracks which
// ones have been applied in `_app_migrations`, and runs each remaining file
// inside a transaction. Re-running is a no-op once everything is recorded.
//
// Wired into `scripts/post-merge.sh`, so it runs automatically after each
// task merge in dev and on every deploy in prod.

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const { Client } = pg;

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("[migrations] DATABASE_URL is not set");
  process.exit(1);
}

const client = new Client({ connectionString: databaseUrl });

async function ensureTracker() {
  await client.query(`
    CREATE TABLE IF NOT EXISTS _app_migrations (
      filename   text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    );
  `);
}

async function appliedSet() {
  const { rows } = await client.query(
    "SELECT filename FROM _app_migrations",
  );
  return new Set(rows.map((r) => r.filename));
}

async function listMigrations() {
  const all = await fs.readdir(__dirname);
  return all
    .filter((f) => f.endsWith(".sql"))
    .sort((a, b) => a.localeCompare(b));
}

async function applyOne(filename) {
  const sql = await fs.readFile(path.join(__dirname, filename), "utf8");
  await client.query("BEGIN");
  try {
    await client.query(sql);
    await client.query(
      "INSERT INTO _app_migrations (filename) VALUES ($1)",
      [filename],
    );
    await client.query("COMMIT");
    console.log(`[migrations] applied ${filename}`);
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  }
}

async function main() {
  await client.connect();
  try {
    await ensureTracker();
    const applied = await appliedSet();
    const all = await listMigrations();
    const pending = all.filter((f) => !applied.has(f));
    if (pending.length === 0) {
      console.log("[migrations] nothing to do");
      return;
    }
    for (const f of pending) {
      await applyOne(f);
    }
    console.log(`[migrations] done (${pending.length} applied)`);
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error("[migrations] failed:", err);
  process.exit(1);
});
