import path from "node:path";
import { createHash } from "node:crypto";
import { mkdir, realpath } from "node:fs/promises";

/** One canonical private directory used by import, demo, download and deletion. */
export async function workspaceStorageDir(workspaceId: string) {
  const configured = path.resolve(process.env.STORAGE_DIR || ".data/uploads");
  const publicDir = path.resolve("public");
  if (
    configured === publicDir ||
    configured.startsWith(`${publicDir}${path.sep}`)
  )
    throw new Error("Originals must be stored outside the public directory.");
  await mkdir(configured, { recursive: true, mode: 0o700 });
  const root = await realpath(configured);
  if (root === publicDir || root.startsWith(`${publicDir}${path.sep}`))
    throw new Error("Originals must be stored outside the public directory.");
  const workspace = path.join(
    root,
    createHash("sha256").update(workspaceId).digest("hex").slice(0, 24),
  );
  await mkdir(workspace, { recursive: true, mode: 0o700 });
  if ((await realpath(workspace)) !== workspace)
    throw new Error("Unsafe upload storage configuration.");
  return workspace;
}
