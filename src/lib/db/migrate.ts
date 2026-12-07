import { mkdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";

/** Applique les migrations SQL du dossier /drizzle à une base libsql / SQLite. */
export async function migrateDatabase(url: string) {
  if (url.startsWith("file:")) await mkdir(dirname(resolve(url.slice(5))), { recursive: true });
  const client = createClient({ url, authToken: process.env.DATABASE_AUTH_TOKEN });
  try {
    await migrate(drizzle(client), { migrationsFolder: join(process.cwd(), "drizzle") });
  } finally {
    client.close();
  }
}
