import "server-only";
import { createClient, type Client } from "@libsql/client";
import { drizzle, type LibSQLDatabase } from "drizzle-orm/libsql";
import { schema } from "./schema";

/**
 * Client Drizzle. En local : fichier SQLite (.data/cms.db). En production :
 * Turso/libsql, ou Cloudflare D1 via drizzle-orm/d1 (même schéma).
 */

export type Database = LibSQLDatabase<typeof schema>;

const globalForDb = globalThis as unknown as { __triainaDb?: { url: string; db: Database; client: Client } };

export function databaseUrl() {
  return process.env.DATABASE_URL ?? "file:.data/cms.db";
}

export function getDb(): Database {
  const url = databaseUrl();
  if (globalForDb.__triainaDb?.url !== url) {
    const client = createClient({ url, authToken: process.env.DATABASE_AUTH_TOKEN });
    // Clés étrangères et écriture concurrente plus sûre en SQLite.
    void client.execute("PRAGMA foreign_keys = ON").catch(() => undefined);
    void client.execute("PRAGMA journal_mode = WAL").catch(() => undefined);
    globalForDb.__triainaDb = { url, client, db: drizzle(client, { schema }) };
  }
  return globalForDb.__triainaDb.db;
}

/** Raccourci : `db.select()…` */
export const db = new Proxy({} as Database, {
  get: (_target, prop) => {
    const real = getDb();
    const value = Reflect.get(real, prop, real);
    return typeof value === "function" ? value.bind(real) : value;
  },
});
