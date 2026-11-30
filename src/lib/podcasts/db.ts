import { PGlite } from "@electric-sql/pglite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { Pool, type PoolClient } from "pg";
import sponsorSeed from "./sponsor-seed.json";

type Values = (string | number | boolean | null)[];
export type Sql = {
  query: <T>(sql: string, values?: Values) => Promise<T[]>;
};
type Database = Sql & { transaction: <T>(fn: (db: Sql) => Promise<T>) => Promise<T> };

const schema = `
CREATE TABLE IF NOT EXISTS etchd_accounts (
  email text PRIMARY KEY, stripe_account text UNIQUE, stripe_customer text UNIQUE, stripe_subscription text,
  pro boolean NOT NULL DEFAULT false, charges_enabled boolean NOT NULL DEFAULT false
);
ALTER TABLE etchd_accounts ADD COLUMN IF NOT EXISTS stripe_account_v2 boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS etchd_shows (
  slug text PRIMARY KEY, rss_url text UNIQUE NOT NULL, feed jsonb NOT NULL, feed_email text NOT NULL,
  settings jsonb NOT NULL, owner_email text REFERENCES etchd_accounts(email), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS etchd_bookings (
  id text PRIMARY KEY, slug text NOT NULL REFERENCES etchd_shows(slug), package_id text NOT NULL,
  package_title text NOT NULL, dates jsonb NOT NULL, brand text NOT NULL, email text NOT NULL, script text NOT NULL,
  cta text NOT NULL, notes text NOT NULL, total integer NOT NULL, fee integer NOT NULL, processing integer NOT NULL,
  owner_email text NOT NULL, stripe_account text NOT NULL, stripe_session text UNIQUE, stripe_intent text UNIQUE,
  status text NOT NULL DEFAULT 'held', expires_at timestamptz NOT NULL, proof text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS etchd_articles (
  slug text NOT NULL REFERENCES etchd_shows(slug) ON DELETE CASCADE, path text NOT NULL, episode_id text NOT NULL,
  copy jsonb NOT NULL, source jsonb NOT NULL, notes text NOT NULL, published date,
  PRIMARY KEY (slug, path), UNIQUE (slug, episode_id)
);
ALTER TABLE etchd_articles ENABLE ROW LEVEL SECURITY;
ALTER TABLE etchd_articles ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1;
CREATE INDEX IF NOT EXISTS etchd_bookings_slug_idx ON etchd_bookings(slug, status);
CREATE TABLE IF NOT EXISTS etchd_payment_state (
  stripe_account text NOT NULL, stripe_intent text NOT NULL, refunded boolean NOT NULL,
  PRIMARY KEY (stripe_account, stripe_intent)
);
CREATE TABLE IF NOT EXISTS etchd_login (
  hash text PRIMARY KEY, email text NOT NULL, slug text, expiry timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS etchd_login_email_idx ON etchd_login(email, expiry);
CREATE TABLE IF NOT EXISTS etchd_sessions (
  hash text PRIMARY KEY, email text NOT NULL REFERENCES etchd_accounts(email), expiry timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS etchd_mail (
  id text PRIMARY KEY, recipient text NOT NULL, subject text NOT NULL, body text NOT NULL,
  due timestamptz NOT NULL, sent timestamptz, leased_until timestamptz
);
CREATE INDEX IF NOT EXISTS etchd_mail_due_idx ON etchd_mail(due) WHERE sent IS NULL;
CREATE TABLE IF NOT EXISTS etchd_sponsor_brands (
  id text PRIMARY KEY, name text NOT NULL, category text NOT NULL, description text NOT NULL,
  checked date NOT NULL, placements jsonb NOT NULL, contact jsonb
);
ALTER TABLE etchd_sponsor_brands ENABLE ROW LEVEL SECURITY;
ALTER TABLE etchd_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE etchd_shows ENABLE ROW LEVEL SECURITY;
ALTER TABLE etchd_bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE etchd_payment_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE etchd_login ENABLE ROW LEVEL SECURITY;
ALTER TABLE etchd_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE etchd_mail ENABLE ROW LEVEL SECURITY;
`;

function pgQuery(client: Pool | PoolClient): Sql {
  return { query: async <T>(command: string, values: Values = []) => (await client.query(command, values)).rows as T[] };
}

// The dated catalog ships with the app. Preserve any newer, independently reviewed record.
async function seedSponsors(sql: Sql) {
  await sql.query(`INSERT INTO etchd_sponsor_brands AS current (id,name,category,description,checked,placements,contact)
    SELECT id,name,category,description,checked,placements,contact FROM jsonb_to_recordset($1::jsonb)
      AS seed(id text,name text,category text,description text,checked date,placements jsonb,contact jsonb)
    ON CONFLICT (id) DO UPDATE SET (name,category,description,checked,placements,contact) =
      (excluded.name,excluded.category,excluded.description,excluded.checked,excluded.placements,excluded.contact)
    WHERE current.checked <= excluded.checked AND current IS DISTINCT FROM excluded`, [JSON.stringify(sponsorSeed)]);
}

async function open(): Promise<Database> {
  if (process.env.ETCHD_DATABASE_URL) {
    const pool = new Pool({ connectionString: process.env.ETCHD_DATABASE_URL, max: 5 });
    pool.on("error", (error) => {
      console.error("Etchd PostgreSQL idle connection failed", error.name);
    });
    try {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SELECT pg_advisory_xact_lock(209487120)");
        await client.query(schema);
        await seedSponsors(pgQuery(client));
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally { client.release(); }
    } catch (error) {
      await pool.end();
      throw error;
    }
    return {
      ...pgQuery(pool),
      transaction: async (fn) => {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          const result = await fn(pgQuery(client));
          await client.query("COMMIT");
          return result;
        } catch (error) {
          await client.query("ROLLBACK");
          throw error;
        } finally { client.release(); }
      },
    };
  }
  const directory = localDirectory();
  if (!directory) throw new Error("EtchdPodcasts database is unconfigured.");
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const local = new PGlite(join(directory, "postgres"));
  await local.transaction(async (tx) => {
    await tx.exec(schema);
    await seedSponsors({ query: async <T>(command: string, values: Values = []) => (await tx.query<T>(command, values)).rows });
  });
  return {
    query: async <T>(command: string, values: Values = []) => (await local.query<T>(command, values)).rows,
    transaction: (fn) => local.transaction((tx) => fn({
      query: async <T>(command: string, values: Values = []) => (await tx.query<T>(command, values)).rows,
    })),
  };
}

const runtime = globalThis as typeof globalThis & { etchdDb?: Promise<Database> };
export function db() {
  runtime.etchdDb ??= open().catch((error) => { delete runtime.etchdDb; throw error; });
  return runtime.etchdDb;
}
const localDirectory = () => process.env.ETCHD_LOCAL_DATA_DIR || (process.env.NODE_ENV === "development" ? ".data" : "");
export const hasDatabase = () => Boolean(process.env.ETCHD_DATABASE_URL || localDirectory());
