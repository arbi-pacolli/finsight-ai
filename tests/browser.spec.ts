import { test, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";
const base = process.env.TEST_BASE_URL;
test("demo navigation, invoice review, sourced chat, downloads and mobile", async ({
  page,
}) => {
  test.skip(!base, "Set TEST_BASE_URL to the running application.");
  test.setTimeout(180000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(base!);
  await page.getByRole("button", { name: /explore.*demo/i }).click();
  await expect(
    page.getByRole("heading", { name: "Financial overview" }),
  ).toBeVisible({ timeout: 60000 });
  const records = await (await page.request.get(`${base}/api/data`)).json();
  expect(records.transactions.length).toBeGreaterThanOrEqual(100);
  expect(records.invoices.length).toBeGreaterThanOrEqual(20);
  expect(records.statements.length).toBeGreaterThanOrEqual(3);
  const original = await page.request.get(
    `${base}/api/documents/${records.documents[0].id}/file`,
  );
  expect(original.status()).toBe(200);
  expect(original.headers()["x-frame-options"]).toBe("SAMEORIGIN");
  expect(original.headers()["content-security-policy"]).toContain(
    "frame-ancestors 'self'",
  );
  expect((await original.body()).length).toBeGreaterThan(100);
  await mkdir(".tp-view", { recursive: true });
  for (const [section, title] of [
    ["transactions", "Transactions"],
    ["invoices", "Invoices"],
    ["statements", "Bank statements"],
    ["reconciliation", "Reconciliation"],
    ["risk", "Risk & anomalies"],
    ["reports", "Reports"],
    ["documents", "Document library"],
    ["settings", "Settings"],
  ]) {
    await page.goto(`${base}/?section=${section}`);
    await expect(
      page.getByRole("heading", { name: title, exact: true }),
    ).toBeVisible();
  }
  const pdf = records.documents.find(
    (doc: { mimeType: string }) => doc.mimeType === "application/pdf",
  );
  expect(pdf).toBeTruthy();
  await page.goto(`${base}/?section=documents&record=${pdf.id}`);
  await expect(page.getByRole("dialog")).toBeVisible();
  const previewResponse = page.waitForResponse((response) =>
    response.url().includes(`/api/documents/${pdf.id}/preview`),
  );
  await page.getByRole("button", { name: "Original preview" }).click();
  expect((await previewResponse).status()).toBe(200);
  const preview = page.locator("img.document-image");
  await expect(preview).toBeVisible();
  await expect
    .poll(() =>
      preview.evaluate((image) => (image as HTMLImageElement).naturalWidth),
    )
    .toBeGreaterThan(0);
  await page.screenshot({
    path: ".tp-view/document-preview.png",
    fullPage: true,
  });
  await page.goto(`${base}/?section=invoices`);
  await page
    .getByRole("button", { name: /review invoice/i })
    .first()
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: /save/i }).last().click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await page.goto(`${base}/?section=assistant`);
  await page
    .getByRole("textbox", { name: "Ask your financial assistant" })
    .fill("Compare incoming and outgoing payments in EUR.");
  await page
    .getByRole("textbox", { name: "Ask your financial assistant" })
    .press("Enter");
  await expect(page.locator(".message-content").last()).toContainText(
    /calculated|calculations/i,
    { timeout: 30000 },
  );
  await page.screenshot({ path: ".tp-view/assistant.png", fullPage: true });
  const chat = await (await page.request.get(`${base}/api/data`)).json();
  const conversation = chat.conversations.find(
    (c: { messages: { role: string; content: string }[] }) =>
      c.messages.some(
        (m) =>
          m.role === "user" &&
          m.content === "Compare incoming and outgoing payments in EUR.",
      ),
  );
  expect(conversation.messages.at(-1).sources.length).toBeGreaterThan(0);
  await expect(page.locator(".message-content").last()).not.toContainText(
    /\[(?:transaction|invoice|document):/,
  );
  const csv = await page.request.get(
    `${base}/api/export?type=transactions&format=csv&currency=EUR`,
  );
  expect(csv.status()).toBe(200);
  expect(await csv.text()).toContain("TXN-");
  await page.goto(`${base}/?section=overview`);
  await expect(
    page.getByRole("heading", { name: "Financial overview" }),
  ).toBeVisible();
  await page.screenshot({
    path: ".tp-view/overview.png",
    fullPage: true,
    animations: "disabled",
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(
    page.getByRole("heading", { name: "Financial overview" }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await page.screenshot({
    path: ".tp-view/mobile.png",
    fullPage: true,
    animations: "disabled",
  });
  expect(errors).toEqual([]);
});
