/** Applique les migrations : pnpm db:migrate */
import { migrateDatabase } from "../src/lib/db/migrate";

const url = process.env.DATABASE_URL ?? "file:.data/cms.db";
migrateDatabase(url)
  .then(() => console.info(`✓ Base de données à jour (${url})`))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
