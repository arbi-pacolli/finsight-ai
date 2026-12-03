import { NextRequest } from "next/server";
import { z } from "zod";
import { randomBytes } from "node:crypto";
import nodemailer from "nodemailer";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import {
  authFields,
  checkOrigin,
  createSession,
  getSession,
  hash,
  HttpError,
  jsonBody,
  logout,
  passwordHash,
  publicSession,
  rateLimit,
  requireWrite,
  verifyPassword,
} from "@/lib/auth";
import { createDemo } from "@/lib/seed";
import {
  approveMatch,
  createManualMatch,
  detectAnomalies,
  generateReport,
  getOverview,
  reverseMatch,
  suggestMatches,
} from "@/lib/analysis";
import {
  processUpload,
  readOriginal,
  renderPdfPreview,
  updateInvoice,
} from "@/lib/documents";
import { sendMessage } from "@/lib/assistant";
import { exportRecords } from "@/lib/export";
import { workspaceStorageDir } from "@/lib/storage";
import { ValidationError } from "@/lib/errors";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;
type Context = { params: Promise<{ path: string[] }> };
const ok = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
const currencySchema = z
  .string()
  .regex(/^[A-Z]{3}$/)
  .refine((v) => {
    try {
      return Intl.supportedValuesOf("currency").includes(v);
    } catch {
      return false;
    }
  }, "Choose a valid ISO currency.");
async function handle(request: NextRequest, context: Context) {
  try {
    const parts = (await context.params).path;
    const [resource, id, action] = parts;
    const method = request.method === "HEAD" ? "GET" : request.method;
    if (method !== "GET") checkOrigin(request);
    if (resource === "auth" && method === "POST") {
      if (id === "logout") {
        await logout();
        return ok({ success: true });
      }
      if (id === "demo") {
        if (process.env.DEMO_ENABLED === "false")
          throw new HttpError(403, "Demo mode is disabled.");
        await rateLimit("demo-global", 20, 60);
        const { user, workspace } = await createDemo();
        await detectAnomalies(workspace.id);
        await suggestMatches(workspace.id);
        await createSession(user.id, workspace.id);
        return ok(publicSession(await getSession()));
      }
      const body = await jsonBody(request);
      if (id === "register") {
        const data = authFields
          .extend({
            name: z.string().trim().min(2).max(100),
            workspaceName: z.string().trim().min(2).max(100),
          })
          .parse(body);
        await rateLimit(`register:${hash(data.email)}`, 5, 60);
        const user = await db.user.create({
          data: {
            email: data.email,
            name: data.name,
            passwordHash: await passwordHash(data.password),
            memberships: {
              create: {
                role: "ADMIN",
                workspace: { create: { name: data.workspaceName } },
              },
            },
          },
          include: { memberships: true },
        });
        await createSession(user.id, user.memberships[0].workspaceId);
        return ok(publicSession(await getSession()), 201);
      }
      if (id === "login") {
        const data = z
          .object({
            email: z.email().transform((v) => v.trim().toLowerCase()),
            password: z.string().min(1).max(128),
          })
          .parse(body);
        await rateLimit(`login:${hash(data.email)}`, 10, 15);
        const user = await db.user.findUnique({
          where: { email: data.email },
          include: { memberships: true },
        });
        // Run scrypt even on unknown accounts to reduce timing differences.
        const valid = await verifyPassword(
          data.password,
          user?.passwordHash ||
            "00000000000000000000000000000000:" + "00".repeat(64),
        );
        if (!user || user.isDemo || !valid || !user.memberships[0])
          throw new HttpError(401, "Email or password is incorrect.");
        await createSession(user.id, user.memberships[0].workspaceId);
        return ok(publicSession(await getSession()));
      }
      if (id === "forgot") {
        const { email } = z
          .object({ email: z.email().transform((v) => v.trim().toLowerCase()) })
          .parse(body);
        await rateLimit(`reset:${hash(email)}`, 3, 60);
        if (!process.env.SMTP_HOST || !process.env.SMTP_FROM)
          throw new HttpError(
            503,
            "Password reset email is not configured. Ask your administrator to configure SMTP_HOST and SMTP_FROM. Demo mode remains available.",
          );
        const user = await db.user.findUnique({ where: { email } });
        if (user && !user.isDemo) {
          const token = randomBytes(32).toString("hex");
          await db.passwordReset.deleteMany({ where: { userId: user.id } });
          await db.passwordReset.create({
            data: {
              userId: user.id,
              tokenHash: hash(token),
              expiresAt: new Date(Date.now() + 30 * 60000),
            },
          });
          const url = new URL(process.env.APP_URL || request.url);
          url.pathname = "/";
          url.search = `reset=${token}`;
          const transport = nodemailer.createTransport({
            host: process.env.SMTP_HOST,
            port: Number(process.env.SMTP_PORT || 587),
            secure: process.env.SMTP_PORT === "465",
            auth: process.env.SMTP_USER
              ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
              : undefined,
          });
          await transport.sendMail({
            from: process.env.SMTP_FROM,
            to: email,
            subject: "Reset your FinSight AI password",
            text: `Reset your password using this link, valid for 30 minutes: ${url.toString()}\nIf you did not request this, ignore this email.`,
          });
        }
        return ok({
          message: "If this account exists, a reset link has been sent.",
        });
      }
      if (id === "reset") {
        const data = z
          .object({
            token: z.string().regex(/^[a-f0-9]{64}$/),
            password: z.string().min(12).max(128),
          })
          .parse(body);
        const encoded = await passwordHash(data.password);
        await db.$transaction(async (tx) => {
          const reset = await tx.passwordReset.findUnique({
            where: { tokenHash: hash(data.token) },
          });
          if (!reset || reset.expiresAt < new Date())
            throw new HttpError(400, "This reset link is invalid or expired.");
          await tx.passwordReset.delete({ where: { id: reset.id } });
          await tx.user.update({
            where: { id: reset.userId },
            data: { passwordHash: encoded },
          });
          await tx.loginSession.deleteMany({ where: { userId: reset.userId } });
        });
        return ok({ message: "Password changed. You can now sign in." });
      }
      throw new HttpError(404, "Authentication action not found.");
    }
    const session = await getSession();
    const wid = session.workspace.id;
    const uid = session.user.id;
    await rateLimit(`user:${uid}`, 200, 1);
    if (resource === "session" && method === "GET")
      return ok(publicSession(session));
    if (resource === "data" && method === "GET") {
      const currency = currencySchema.parse(
        request.nextUrl.searchParams.get("currency") ||
          session.workspace.currency,
      );
      const [
        overview,
        transactions,
        invoices,
        statements,
        documents,
        matches,
        findings,
        conversations,
        reports,
        audit,
        usage,
      ] = await Promise.all([
        getOverview(wid, currency),
        db.transaction.findMany({
          where: { workspaceId: wid },
          include: { matches: true, findings: true },
          orderBy: { date: "desc" },
        }),
        db.invoice.findMany({
          where: { workspaceId: wid },
          include: { items: true, matches: true },
          orderBy: { createdAt: "desc" },
        }),
        db.bankStatement.findMany({
          where: { workspaceId: wid },
          include: { transactions: true },
          orderBy: { createdAt: "desc" },
        }),
        db.document.findMany({
          where: { workspaceId: wid },
          select: {
            id: true,
            name: true,
            mimeType: true,
            size: true,
            kind: true,
            status: true,
            folder: true,
            createdAt: true,
            error: true,
            extraction: true,
          },
          orderBy: { createdAt: "desc" },
        }),
        db.reconciliationMatch.findMany({
          where: { workspaceId: wid },
          include: { transaction: true, invoice: true },
          orderBy: { createdAt: "desc" },
        }),
        db.anomalyFinding.findMany({
          where: { workspaceId: wid },
          include: { transaction: true, invoice: true },
          orderBy: { createdAt: "desc" },
        }),
        db.conversation.findMany({
          where: { workspaceId: wid },
          include: { messages: { orderBy: { createdAt: "asc" } } },
          orderBy: { updatedAt: "desc" },
        }),
        db.financialReport.findMany({
          where: { workspaceId: wid },
          orderBy: { createdAt: "desc" },
        }),
        db.auditLog.findMany({
          where: { workspaceId: wid },
          orderBy: { createdAt: "desc" },
          take: 100,
        }),
        db.aIUsageLog.findMany({
          where: { workspaceId: wid },
          orderBy: { createdAt: "desc" },
          take: 100,
        }),
      ]);
      return ok({
        overview,
        transactions,
        invoices,
        statements,
        documents,
        matches,
        findings,
        conversations,
        reports,
        audit,
        usage,
      });
    }
    if (resource === "export" && method === "GET")
      return await exportRecords(wid, request.nextUrl.searchParams);
    if (resource === "search" && method === "GET") {
      const q = (request.nextUrl.searchParams.get("q") || "")
        .trim()
        .slice(0, 200);
      if (!q) return ok({ transactions: [], invoices: [], documents: [] });
      const [transactions, invoices, documents] = await Promise.all([
        db.transaction.findMany({
          where: {
            workspaceId: wid,
            OR: [
              { externalId: { contains: q } },
              { description: { contains: q } },
              { sender: { contains: q } },
              { recipient: { contains: q } },
              { reference: { contains: q } },
            ],
          },
          take: 8,
        }),
        db.invoice.findMany({
          where: {
            workspaceId: wid,
            OR: [{ number: { contains: q } }, { supplier: { contains: q } }],
          },
          take: 8,
        }),
        db.document.findMany({
          where: {
            workspaceId: wid,
            OR: [{ name: { contains: q } }, { extractedText: { contains: q } }],
          },
          select: { id: true, name: true, status: true, kind: true },
          take: 8,
        }),
      ]);
      return ok({ transactions, invoices, documents });
    }
    if (resource === "documents" && method === "GET") {
      if (action === "preview") {
        await rateLimit(`previews:${wid}`, 10, 1);
        const bytes = await renderPdfPreview(wid, id);
        return new Response(new Uint8Array(bytes), {
          headers: {
            "Content-Type": "image/png",
            "Cache-Control": "private, no-store",
          },
        });
      }
      if (action === "file") {
        const file = await readOriginal(wid, id);
        return new Response(new Uint8Array(file.bytes), {
          headers: {
            "Content-Type": file.mimeType,
            "Content-Disposition": `${request.nextUrl.searchParams.has("download") ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(file.name)}`,
            "Cache-Control": "private, no-store",
            "X-Frame-Options": "SAMEORIGIN",
            "Content-Security-Policy":
              "default-src 'none'; frame-ancestors 'self'",
          },
        });
      }
      const doc = await db.document.findFirst({
        where: { workspaceId: wid, id },
        include: { chunks: true },
      });
      if (!doc) throw new HttpError(404, "Document not found.");
      const { storagePath: _, ...safe } = doc;
      return ok(safe);
    }
    if (resource === "transactions" && method === "GET") {
      const transaction = await db.transaction.findFirst({
        where: { workspaceId: wid, id },
        include: {
          matches: { include: { invoice: { include: { items: true } } } },
          findings: true,
          document: { select: { id: true, name: true } },
        },
      });
      if (!transaction) throw new HttpError(404, "Transaction not found.");
      const related = await db.transaction.findMany({
        where: {
          workspaceId: wid,
          id: { not: id },
          currency: transaction.currency,
          OR: [
            { recipient: transaction.recipient },
            { reference: transaction.reference || "__none__" },
          ],
        },
        take: 10,
      });
      const audit = await db.auditLog.findMany({
        where: { workspaceId: wid, entityId: id },
        orderBy: { createdAt: "desc" },
      });
      return ok({ ...transaction, related, audit });
    }
    if (resource === "conversations") {
      if (method === "POST" && !id) {
        const body = await jsonBody(request);
        return ok(
          await db.conversation.create({
            data: {
              workspaceId: wid,
              title: z
                .string()
                .max(120)
                .parse(body.title || "New analysis"),
            },
          }),
          201,
        );
      }
      const conversation = await db.conversation.findFirst({
        where: { id, workspaceId: wid },
      });
      if (!conversation) throw new HttpError(404, "Conversation not found.");
      if (method === "POST" && action === "messages") {
        await rateLimit(`ai:${wid}`, 20, 1);
        const { prompt } = z
          .object({ prompt: z.string().trim().min(1).max(12000) })
          .parse(await jsonBody(request));
        return ok(await sendMessage(wid, id, prompt));
      }
      if (method === "POST" && action === "regenerate") {
        await rateLimit(`ai:${wid}`, 20, 1);
        const last = await db.message.findFirst({
          where: { conversationId: id, role: "user" },
          orderBy: { createdAt: "desc" },
        });
        if (!last)
          throw new HttpError(400, "There is no prompt to regenerate.");
        return ok(
          await sendMessage(wid, id, last.content, { regenerate: true }),
        );
      }
      if (method === "DELETE") {
        await db.conversation.delete({ where: { id } });
        return ok({ success: true });
      }
    }
    requireWrite(session.role, resource === "settings" || resource === "data");
    if (resource === "documents" && method === "POST") {
      await rateLimit(`uploads:${wid}`, 15, 5);
      const max = 16 * 1024 * 1024;
      if (Number(request.headers.get("content-length") || 0) > max)
        throw new HttpError(413, "Maximum file size is 15 MB.");
      // Bound the multipart body even for chunked clients without Content-Length.
      const reader = request.body?.getReader();
      if (!reader) throw new HttpError(400, "Attach a file.");
      let total = 0;
      const chunks: Uint8Array[] = [];
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > max) {
          await reader.cancel();
          throw new HttpError(413, "Maximum file size is 15 MB.");
        }
        chunks.push(value);
      }
      const form = await new Response(Buffer.concat(chunks), {
        headers: { "Content-Type": request.headers.get("content-type") || "" },
      }).formData();
      const file = form.get("file");
      if (!(file instanceof File)) throw new HttpError(400, "Attach a file.");
      const kind = z
        .enum(["invoice", "statement", "document"])
        .parse(form.get("kind") || "document");
      const result = await processUpload(wid, uid, file, kind);
      const { storagePath: _, ...safe } = result;
      return ok(safe, 201);
    }
    if (resource === "documents" && method === "PATCH") {
      const doc = await db.document.findFirst({
        where: { id, workspaceId: wid },
      });
      if (!doc) throw new HttpError(404, "Document not found.");
      const data = z
        .object({
          folder: z.string().trim().min(1).max(80).optional(),
          transactionId: z.string().optional(),
          invoiceId: z.string().optional(),
        })
        .parse(await jsonBody(request));
      await db.$transaction(async (tx) => {
        if (data.transactionId) {
          const result = await tx.transaction.updateMany({
            where: { id: data.transactionId, workspaceId: wid },
            data: { documentId: id },
          });
          if (!result.count) throw new HttpError(404, "Transaction not found.");
        }
        if (data.invoiceId) {
          const result = await tx.invoice.updateMany({
            where: { id: data.invoiceId, workspaceId: wid },
            data: { documentId: id },
          });
          if (!result.count) throw new HttpError(404, "Invoice not found.");
        }
        if (data.folder)
          await tx.document.update({
            where: { id },
            data: { folder: data.folder },
          });
        await tx.auditLog.create({
          data: {
            workspaceId: wid,
            userId: uid,
            action: "Document updated",
            entityType: "Document",
            entityId: id,
            after: data,
          },
        });
      });
      return ok({ success: true });
    }
    if (resource === "invoices" && method === "PATCH")
      return ok(await updateInvoice(wid, uid, id, await jsonBody(request)));
    if (resource === "transactions" && method === "PATCH") {
      const data = z
        .object({ category: z.string().trim().min(1).max(80) })
        .parse(await jsonBody(request));
      const before = await db.transaction.findFirst({
        where: { id, workspaceId: wid },
      });
      if (!before) throw new HttpError(404, "Transaction not found.");
      const updated = await db.$transaction(async (tx) => {
        const result = await tx.transaction.update({ where: { id }, data });
        await tx.auditLog.create({
          data: {
            workspaceId: wid,
            userId: uid,
            action: "Transaction category changed",
            entityType: "Transaction",
            entityId: id,
            before: { category: before.category },
            after: data,
          },
        });
        return result;
      });
      return ok(updated);
    }
    if (resource === "reconciliation" && method === "POST") {
      if (id === "scan") return ok(await suggestMatches(wid));
      const allocation = z.object({
        amount: z.number().int().positive().max(2e9).optional(),
        invoiceAmount: z.number().int().positive().max(2e9).optional(),
        fee: z.number().int().min(0).max(2e9).optional(),
        exchangeRate: z.number().positive().max(1e6).optional(),
      });
      if (id === "manual") {
        const data = allocation
          .extend({
            transactionId: z.string().min(1),
            invoiceId: z.string().min(1),
            amount: z.number().int().positive(),
            invoiceAmount: z.number().int().positive(),
          })
          .parse(await jsonBody(request));
        return ok(await createManualMatch(wid, uid, data));
      }
      if (action === "approve")
        return ok(
          await approveMatch(
            wid,
            uid,
            id,
            allocation.parse(await jsonBody(request)),
          ),
        );
      if (action === "reverse") return ok(await reverseMatch(wid, uid, id));
    }
    if (resource === "findings") {
      if (method === "POST" && id === "scan")
        return ok(await detectAnomalies(wid));
      if (method === "PATCH") {
        const data = z
          .object({
            status: z.enum(["New", "Under Review", "Confirmed", "Dismissed"]),
          })
          .parse(await jsonBody(request));
        const finding = await db.anomalyFinding.findFirst({
          where: { id, workspaceId: wid },
        });
        if (!finding) throw new HttpError(404, "Finding not found.");
        const updated = await db.$transaction(async (tx) => {
          const result = await tx.anomalyFinding.update({
            where: { id },
            data,
          });
          await tx.auditLog.create({
            data: {
              workspaceId: wid,
              userId: uid,
              action: "Finding review status changed",
              entityType: "AnomalyFinding",
              entityId: id,
              before: { status: finding.status },
              after: data,
            },
          });
          return result;
        });
        return ok(updated);
      }
    }
    if (resource === "reports" && method === "POST") {
      const data = z
        .object({
          type: z.enum([
            "Monthly financial",
            "Transactions",
            "Expenses",
            "Revenue",
            "Invoices",
            "Outstanding payments",
            "Reconciliation",
            "Anomalies",
            "Custom",
          ]),
          start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          currency: currencySchema,
        })
        .parse(await jsonBody(request));
      return ok(await generateReport(wid, data), 201);
    }
    if (resource === "settings" && method === "PATCH") {
      const data = z
        .object({
          name: z.string().trim().min(2).max(100).optional(),
          workspaceName: z.string().trim().min(2).max(100).optional(),
          currency: currencySchema.optional(),
          settings: z
            .object({
              largeAmount: z.number().int().min(1).max(2e9).optional(),
              duplicateDays: z.number().int().min(0).max(90).optional(),
              frequencyThreshold: z.number().int().min(2).max(1000).optional(),
              notifications: z.boolean().optional(),
            })
            .optional(),
        })
        .parse(await jsonBody(request));
      await db.$transaction(async (tx) => {
        if (data.name)
          await tx.user.update({
            where: { id: uid },
            data: { name: data.name },
          });
        await tx.workspace.update({
          where: { id: wid },
          data: {
            name: data.workspaceName,
            currency: data.currency,
            settings: data.settings
              ? { ...(session.workspace.settings as object), ...data.settings }
              : undefined,
          },
        });
        await tx.auditLog.create({
          data: {
            workspaceId: wid,
            userId: uid,
            action: "Settings updated",
            entityType: "Workspace",
            entityId: wid,
            after: data,
          },
        });
      });
      return ok(publicSession(await getSession()));
    }
    if (resource === "data" && method === "DELETE") {
      const data = z
        .object({ confirmation: z.literal("DELETE MY WORKSPACE DATA") })
        .parse(await jsonBody(request));
      await db.$transaction(async (tx) => {
        for (const model of [
          tx.reconciliationMatch,
          tx.anomalyFinding,
          tx.transaction,
          tx.invoice,
          tx.bankStatement,
          tx.document,
          tx.conversation,
          tx.financialReport,
          tx.aIUsageLog,
        ] as unknown as {
          deleteMany: (args: {
            where: { workspaceId: string };
          }) => Promise<unknown>;
        }[])
          await model.deleteMany({ where: { workspaceId: wid } });
        await tx.auditLog.create({
          data: {
            workspaceId: wid,
            userId: uid,
            action: "Workspace financial data deleted",
            entityType: "Workspace",
            entityId: wid,
            after: data,
          },
        });
      });
      // Delete only the authenticated workspace's private originals.
      const { rm } = await import("node:fs/promises");
      await rm(await workspaceStorageDir(wid), {
        recursive: true,
        force: true,
      });
      return ok({ success: true });
    }
    throw new HttpError(404, "This action was not found.");
  } catch (error) {
    if (error instanceof HttpError)
      return ok({ error: error.message }, error.status);
    if (error instanceof ValidationError)
      return ok(
        { error: error.message },
        /already.*upload/i.test(error.message)
          ? 409
          : /not found/i.test(error.message)
            ? 404
            : 400,
      );
    if (error instanceof z.ZodError)
      return ok(
        {
          error: error.issues
            .map((i) => `${i.path.join(".")}: ${i.message}`)
            .join("; "),
        },
        400,
      );
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002")
        return ok(
          {
            error:
              "This record already exists. Sign in if you already have an account.",
          },
          409,
        );
      if (error.code === "P2025")
        return ok({ error: "Record not found." }, 404);
    }
    // Service errors are sanitized: never send SQL, paths, provider bodies or financial data in logs.
    if (
      error instanceof Error &&
      /^(Invalid|Cannot|Missing|No |Not |Unsupported|Maximum|File |Document |Invoice |Transaction |Match |Allocation |Payment |Currency |Amount |Date |Report |Opening|Closing|Upload |Only |Please |The |This |Too |Failed to|Unable to|Selected|Exchange|Fee |Already|Workspace |Conversation )/i.test(
        error.message,
      ) &&
      error.message.length < 500 &&
      !/prisma|\.data\/|node_modules|SELECT|INSERT/i.test(error.message)
    )
      return ok(
        { error: error.message },
        /already.*upload/i.test(error.message) ? 409 : 400,
      );
    return ok(
      {
        error:
          "The operation could not be completed. Check your configuration and try again.",
      },
      500,
    );
  }
}
export { handle as GET, handle as POST, handle as PATCH, handle as DELETE };
