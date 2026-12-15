import { sql } from "drizzle-orm";
import { beforeAll, expect, it } from "vitest";
import {
  APP_ROLE,
  appRoleSql,
  checkPassword,
} from "../../../scripts/db-app-role.mjs";
import * as schema from "./schema";
import { migratedDb } from "./test-db";

let db: Awaited<ReturnType<typeof migratedDb>>;
const PASSWORD = "test-only-not-a-secret";
const setUp = () =>
  db.$client.exec(appRoleSql(PASSWORD, "postgres", "postgres"));

beforeAll(async () => {
  db = await migratedDb();
  await setUp();
  await setUp(); // every `docker compose up` runs it again
  await db.$client.exec("CREATE TABLE made_later (i int)");
  await db.$client.exec(`SET ROLE ${APP_ROLE}`);
}, 30_000);

it("reads and writes rows, also in tables a later migration adds", async () => {
  const id = crypto.randomUUID();
  await db.insert(schema.households).values({ id });
  await db.update(schema.households).set({ recordSeq: 5 });
  await db.execute(sql`select * from households for update`);
  const gone = await db.delete(schema.households).returning();
  expect(gone).toMatchObject([{ id, recordSeq: 5 }]);
  await db.execute(sql`insert into made_later values (1)`);
});

it.each([
  "CREATE TABLE evil (i int)",
  "CREATE TEMP TABLE evil (i int)",
  "DROP TABLE records",
  "ALTER TABLE records DISABLE TRIGGER ALL",
  "TRUNCATE records",
  "CREATE ROLE evil SUPERUSER",
  `ALTER ROLE ${APP_ROLE} SUPERUSER`,
  "COPY records TO PROGRAM 'cat'",
])("can't run: %s", async (statement) => {
  await expect(db.$client.exec(statement)).rejects.toThrow(
    /permission denied|must be owner/,
  );
});

it("refuses a password that could break out of the URL or the SQL", () => {
  for (const bad of [
    undefined,
    "",
    "short",
    "0123456789abcde'",
    "a/b+c=0123456789",
  ])
    expect(() => checkPassword(bad)).toThrow(/APP_DB_PASSWORD/);
});
