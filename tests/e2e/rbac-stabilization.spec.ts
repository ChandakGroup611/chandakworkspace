import { test, expect, CREDENTIALS } from "./fixtures";

test.describe("Batch P0-P4 Security, RBAC & Viewport Stabilization", () => {
  test("Unauthenticated API endpoints fail closed (401/403, never 200/500)", async ({ request }) => {
    const protectedGets = [
      "/api/vehicle/documents",
      "/api/users",
      "/api/perf",
      "/api/proxy-attachment/00000000-0000-0000-0000-000000000000",
    ];
    for (const ep of protectedGets) {
      const res = await request.get(ep);
      expect([401, 403], `Expected 401/403 on unauthenticated GET ${ep}, got ${res.status()}`).toContain(res.status());
    }

    const postMentions = await request.post("/api/mentions", { data: { query: "test" } });
    expect([401, 403], `Expected 401/403 on unauthenticated POST /api/mentions, got ${postMentions.status()}`).toContain(postMentions.status());
  });

  test("Unauthenticated protected routes redirect to /login", async ({ page }) => {
    for (const route of ["/users", "/iam", "/rbac", "/audit/settings/rbac", "/budget/rbac", "/meet/settings/rbac", "/vehicle"]) {
      await page.goto(route, { waitUntil: "domcontentloaded" });
      await expect(page, `Route ${route} should redirect unauthenticated users to /login`).toHaveURL(/\/login/);
    }
  });

  test("/login and /manifest.webmanifest serve cleanly with zero 500s or horizontal overflow", async ({ page, request }) => {
    const serverErrors: string[] = [];
    page.on("response", (res) => {
      if (res.status() >= 500) serverErrors.push(`${res.status()} ${res.url()}`);
    });

    const manifestRes = await request.get("/manifest.webmanifest");
    expect(manifestRes.status()).toBe(200);

    for (const vp of [
      { width: 1440, height: 900 },
      { width: 375, height: 812 },
    ]) {
      await page.setViewportSize(vp);
      await page.goto("/login", { waitUntil: "domcontentloaded" });
      await expect(page.locator('input[type="email"], input[name="email"]').first()).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      expect(overflow, `Horizontal overflow detected on /login at ${vp.width}px`).toBe(false);
    }

    expect(serverErrors, `Unexpected 5xx responses: ${serverErrors.join(", ")}`).toEqual([]);
  });

  test("Non-admin viewer/member blocked from universal RBAC administration routes", async ({ authedPage }) => {
    test.skip(!CREDENTIALS.VIEWER, "No E2E_VIEWER credentials configured in environment.");
    const page = await authedPage("VIEWER");

    for (const adminRoute of ["/rbac", "/audit/settings/rbac", "/budget/rbac", "/meet/settings/rbac"]) {
      await page.goto(adminRoute, { waitUntil: "domcontentloaded" });
      const url = page.url();
      const denied =
        url.includes("/no-access") ||
        url.includes("/select-module") ||
        url.includes("/login") ||
        (await page.locator("text=/Access Denied|Unauthorized|Restricted|Administrator/i").count()) > 0;
      expect(denied, `Non-admin viewer should be denied access to ${adminRoute} (landed on ${url})`).toBe(true);
    }
  });
});
