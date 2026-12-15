// The app's own database login (#341, ADR-0127). It can read and write rows in `public`, and
// nothing else: no tables created or dropped, no other roles, no migrations. The `migrate`
// service runs this as the owner after every migration, so it also repairs a restored database.
//   DATABASE_URL=<owner> APP_DB_PASSWORD=... node scripts/db-app-role.mjs
import { pathToFileURL } from "node:url";
import postgres from "postgres";

export const APP_ROLE = "networth_app";

/** It is used inside a connection URL and inside SQL, so only characters safe in both. */
export function checkPassword(password) {
  if (!/^[A-Za-z0-9_-]{16,}$/.test(password ?? ""))
    throw new Error(
      "APP_DB_PASSWORD must be at least 16 letters, digits, - or _ (DEPLOYMENT.md H1)",
    );
  return password;
}

/** `owner` and `database` are quoted identifiers: `format('%I')`, see `main`. */
export function appRoleSql(password, owner, database) {
  const rows = "SELECT, INSERT, UPDATE, DELETE";
  return `
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '${APP_ROLE}') THEN
    CREATE ROLE ${APP_ROLE};
  END IF;
END $$;
ALTER ROLE ${APP_ROLE} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS
  PASSWORD '${checkPassword(password)}';
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE TEMPORARY ON DATABASE ${database} FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO ${APP_ROLE};
GRANT ${rows} ON ALL TABLES IN SCHEMA public TO ${APP_ROLE};
ALTER DEFAULT PRIVILEGES FOR ROLE ${owner} GRANT ${rows} ON TABLES TO ${APP_ROLE};`;
}

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  const password = checkPassword(process.env.APP_DB_PASSWORD);
  const sql = postgres(process.env.DATABASE_URL, {
    max: 1,
    onnotice: () => {},
  });
  try {
    const [{ owner, database }] = await sql`
      select format('%I', current_user) as owner, format('%I', current_database()) as database`;
    await sql.unsafe(`BEGIN; ${appRoleSql(password, owner, database)} COMMIT;`);
    console.log(`database role ${APP_ROLE} is ready`);
  } finally {
    await sql.end();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    // Only the code: a database message could quote the statement, password included.
    console.error(e.code ? `db-app-role failed: ${e.code}` : e.message);
    process.exit(1);
  });
}
