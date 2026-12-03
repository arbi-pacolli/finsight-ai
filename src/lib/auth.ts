import {
  randomBytes,
  createHash,
  scrypt as scryptCallback,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import { cookies } from "next/headers";
import { db } from "./db";
import { z } from "zod";
const scrypt = promisify(scryptCallback);
export const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export const authFields = z.object({
  email: z
    .email()
    .max(254)
    .transform((v) => v.trim().toLowerCase()),
  password: z.string().min(12, "Use at least 12 characters.").max(128),
});
export async function passwordHash(password: string) {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${((await scrypt(password, salt, 64)) as Buffer).toString("hex")}`;
}
export async function verifyPassword(password: string, value: string) {
  const [salt, digest] = value.split(":");
  if (!salt || !digest) return false;
  const expected = Buffer.from(digest, "hex");
  const actual = (await scrypt(password, salt, 64)) as Buffer;
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
export async function createSession(userId: string, workspaceId: string) {
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + 8 * 60 * 60 * 1000);
  await db.loginSession.create({
    data: { tokenHash: hash(token), userId, workspaceId, expiresAt },
  });
  (await cookies()).set("finsight_session", token, {
    httpOnly: true,
    secure: process.env.APP_URL?.startsWith("https://") ?? false,
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}
export async function getSession() {
  const token = (await cookies()).get("finsight_session")?.value;
  if (!token || token.length !== 64)
    throw new HttpError(401, "Please sign in to continue.");
  const session = await db.loginSession.findUnique({
    where: { tokenHash: hash(token) },
    include: { user: true },
  });
  if (!session || session.expiresAt < new Date())
    throw new HttpError(401, "Your session expired. Please sign in again.");
  const membership = await db.membership.findUnique({
    where: {
      userId_workspaceId: {
        userId: session.userId,
        workspaceId: session.workspaceId,
      },
    },
    include: { workspace: true },
  });
  if (!membership)
    throw new HttpError(403, "You no longer have access to this workspace.");
  return {
    user: session.user,
    workspace: membership.workspace,
    role: membership.role,
  };
}
export async function logout() {
  const jar = await cookies();
  const token = jar.get("finsight_session")?.value;
  if (token)
    await db.loginSession.deleteMany({ where: { tokenHash: hash(token) } });
  jar.delete("finsight_session");
}
export function requireWrite(role: string, admin = false) {
  if (admin ? role !== "ADMIN" : !["ADMIN", "ANALYST"].includes(role))
    throw new HttpError(
      403,
      admin
        ? "Workspace administrator access is required."
        : "Your role cannot change financial records.",
    );
}
export function checkOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const url = new URL(request.url);
  const expected =
    process.env.APP_URL ||
    `${url.protocol}//${request.headers.get("host") || url.host}`;
  if (!origin || new URL(origin).origin !== new URL(expected).origin)
    throw new HttpError(403, "This request must come from the application.");
}
export async function rateLimit(key: string, limit = 120, minutes = 1) {
  const now = new Date();
  await db.rateLimit.deleteMany({ where: { key, resetAt: { lte: now } } });
  const bucket = await db.rateLimit.upsert({
    where: { key },
    create: { key, count: 1, resetAt: new Date(Date.now() + minutes * 60000) },
    update: { count: { increment: 1 } },
  });
  if (bucket.count > limit)
    throw new HttpError(
      429,
      "Too many requests. Please wait a moment and try again.",
    );
}
export async function jsonBody(request: Request) {
  if (Number(request.headers.get("content-length") || 0) > 65536)
    throw new HttpError(413, "Request is too large.");
  const reader = request.body?.getReader();
  if (!reader) return {};
  let total = 0;
  const chunks: Uint8Array[] = [];
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > 65536) {
      await reader.cancel();
      throw new HttpError(413, "Request is too large.");
    }
    chunks.push(value);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "Send valid JSON.");
  }
}
export const publicSession = (s: Awaited<ReturnType<typeof getSession>>) => ({
  user: {
    id: s.user.id,
    name: s.user.name,
    email: s.user.email,
    isDemo: s.user.isDemo,
  },
  workspace: s.workspace,
  role: s.role,
  capabilities: {
    openai: Boolean(process.env.OPENAI_API_KEY),
    email: Boolean(process.env.SMTP_HOST && process.env.SMTP_FROM),
    model: process.env.OPENAI_MODEL || "gpt-4.1-mini",
  },
});
