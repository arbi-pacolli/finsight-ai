import test from "node:test";
import assert from "node:assert/strict";

const base = process.env.TEST_BASE_URL;
test(
  "HTTP auth, isolation, imports, report export, reconciliation and audit workflow",
  { skip: !base },
  async () => {
    async function client() {
      let cookie = "";
      return async (path: string, method = "GET", body?: unknown) => {
        const multipart = body instanceof FormData;
        const response = await fetch(`${base}${path}`, {
          method,
          headers: {
            ...(cookie ? { cookie } : {}),
            origin: base!,
            ...(!multipart && body
              ? { "content-type": "application/json" }
              : {}),
          },
          body: body
            ? multipart
              ? (body as FormData)
              : JSON.stringify(body)
            : undefined,
        });
        const set = response.headers.get("set-cookie");
        if (set) cookie = set.split(";")[0];
        return response;
      };
    }
    const first = await client();
    const second = await client();
    assert.equal((await first("/api/data")).status, 401);
    const email = `test-${Date.now()}@finsight.invalid`;
    const password = "Integration-pass-12345";
    const reg = await first("/api/auth/register", "POST", {
      email,
      password,
      name: "Integration Tester",
      workspaceName: "Isolated integration workspace",
    });
    assert.equal(reg.status, 201, await reg.text());
    const reg2 = await second("/api/auth/register", "POST", {
      email: `other-${email}`,
      password,
      name: "Other Tester",
      workspaceName: "Other isolated workspace",
    });
    assert.equal(reg2.status, 201, await reg2.text());
    let state = await (await first("/api/data")).json();
    assert.equal(state.transactions.length, 0);
    const form = new FormData();
    form.set("kind", "statement");
    form.set(
      "file",
      new File(
        [
          "date,sender,recipient,amount,currency,direction,description,reference,category,opening_balance,closing_balance\n2026-01-03,Acme,Studio,1000.00,EUR,incoming,Project payment,REF-001,Revenue,0,1000\n",
        ],
        "integration.csv",
        { type: "text/csv" },
      ),
    );
    const uploaded = await first("/api/documents", "POST", form);
    assert.equal(uploaded.status, 201, await uploaded.clone().text());
    const document = await uploaded.json();
    assert.equal(document.status, "Completed");
    state = await (await first("/api/data")).json();
    assert.equal(state.transactions.length, 1);
    assert.equal(state.overview.incoming, 100000);
    assert.equal(state.overview.outgoing, 0);
    assert.equal((await second(`/api/documents/${document.id}`)).status, 404);
    assert.ok(
      [400, 404].includes(
        (await second(`/api/documents/${document.id}/file`)).status,
      ),
    );
    assert.equal(
      (await second(`/api/transactions/${state.transactions[0].id}`)).status,
      404,
    );
    const invalid = new FormData();
    invalid.set("kind", "document");
    invalid.set(
      "file",
      new File(["<html>bad</html>"], "fake.pdf", { type: "application/pdf" }),
    );
    assert.ok((await first("/api/documents", "POST", invalid)).status >= 400);
    const conversation = await (
      await first("/api/conversations", "POST", {
        title: "Integration analysis",
      })
    ).json();
    const messageResponse = await first(
      `/api/conversations/${conversation.id}/messages`,
      "POST",
      {
        prompt:
          "Compare incoming and outgoing payments in EUR for 2026-01-01 to 2026-01-31",
      },
    );
    assert.equal(
      messageResponse.status,
      200,
      await messageResponse.clone().text(),
    );
    const message = await messageResponse.json();
    assert.ok(message.sources.length > 0);
    assert.match(message.content, /1,000|1000/);
    assert.equal(
      (
        await second(`/api/conversations/${conversation.id}/messages`, "POST", {
          prompt: "Show records",
        })
      ).status,
      404,
    );
    const reportResponse = await first("/api/reports", "POST", {
      type: "Monthly financial",
      start: "2026-01-01",
      end: "2026-01-31",
      currency: "EUR",
    });
    assert.equal(
      reportResponse.status,
      201,
      await reportResponse.clone().text(),
    );
    const report = await reportResponse.json();
    for (const format of ["csv", "xlsx", "pdf"]) {
      const result = await first(
        `/api/export?type=report&id=${report.id}&format=${format}`,
      );
      assert.equal(result.status, 200);
      assert.ok((await result.arrayBuffer()).byteLength > 50);
    }
    assert.equal(
      (await second(`/api/export?type=report&id=${report.id}&format=csv`))
        .status,
      404,
    );
    const noOrigin = await fetch(`${base}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    assert.equal(noOrigin.status, 403);
    const settings = await first("/api/settings", "PATCH", {
      settings: { largeAmount: 10000, duplicateDays: 2, frequencyThreshold: 3 },
    });
    assert.equal(settings.status, 200);
    const scan = await first("/api/findings/scan", "POST", {});
    assert.equal(scan.status, 200);
    state = await (await first("/api/data")).json();
    assert.ok(state.findings.length);
    assert.ok(state.audit.length);
    const finding = state.findings[0];
    assert.equal(
      (
        await first(`/api/findings/${finding.id}`, "PATCH", {
          status: "Under Review",
        })
      ).status,
      200,
    );
    await first("/api/auth/logout", "POST", {});
    assert.equal((await first("/api/data")).status, 401);
    assert.equal(
      (await first("/api/auth/login", "POST", { email, password })).status,
      200,
    );
    assert.equal(
      (
        await first("/api/data", "DELETE", {
          confirmation: "DELETE MY WORKSPACE DATA",
        })
      ).status,
      200,
    );
    assert.equal(
      (await (await first("/api/data")).json()).transactions.length,
      0,
    );
    // Synthetic users are retained only in this test database; no external messages are sent.
  },
);
