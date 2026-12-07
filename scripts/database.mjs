import { readFileSync, writeFileSync, mkdirSync, chmodSync } from "node:fs";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
import nextEnv from "@next/env";
const root = process.cwd();
nextEnv.loadEnvConfig(root);
mkdirSync(resolve(root, ".data"), { recursive: true, mode: 0o700 });
chmodSync(resolve(root, ".data"), 0o700);
mkdirSync(resolve(root, ".generated"), { recursive: true });
const url =
  process.env.DATABASE_URL || `file:${resolve(root, ".data/finsight.db")}`;
if (!/^(file:|postgres(ql)?:\/\/)/.test(url))
  throw new Error("DATABASE_URL must be a PostgreSQL or SQLite URL.");
let schema = readFileSync(
  resolve(root, "prisma/schema.prisma"),
  "utf8",
).replace(
  'provider = "postgresql"',
  `provider = "${url.startsWith("file:") ? "sqlite" : "postgresql"}"`,
);
// Prisma 6's SQLite migration engine emits JSON defaults without SQL quotes.
// Explicit database defaults retain identical runtime semantics on local SQLite.
if (url.startsWith("file:"))
  schema = schema.replace(
    /Json @default\("(\{\}|\[\])"\)/g,
    (_, value) => `Json @default(dbgenerated("'${value}'"))`,
  );
const path = resolve(root, ".generated/schema.prisma");
writeFileSync(path, schema);
const env = { ...process.env, DATABASE_URL: url };
const prisma = resolve(root, "node_modules/prisma/build/index.js");
execFileSync(process.execPath, [prisma, "generate", "--schema", path], {
  env,
  stdio: "inherit",
});
if (!process.argv.includes("--generate-only"))
  execFileSync(
    process.execPath,
    [prisma, "db", "push", "--schema", path, "--skip-generate"],
    { env, stdio: "inherit" },
  );
