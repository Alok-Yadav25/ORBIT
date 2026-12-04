import { test, expect } from "@playwright/test";

test.describe("ORBIT End-to-End Scientific Workflow", () => {
  test("navigates landing -> explorer -> object detail -> analytics -> simulator -> conjunctions -> reports", async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => {
      console.log("[E2E PageError]", page.url(), err.message, err.stack?.slice(0, 400));
      pageErrors.push(`${page.url()}: ${err.message}`);
    });

    // 1. Landing Page with live dataset stats
    const t0 = Date.now();
    await page.goto("/");
    await expect(page.getByRole("heading", { name: /Track Smarter,/i })).toBeVisible();
    await expect(page.getByText(/Cataloged Objects Loaded/i)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/Made by Alok Yadav/i)).toBeVisible();
    const landingLoadMs = Date.now() - t0;
    console.log(`[E2E Metric] Landing load + overview stats ms: ${landingLoadMs}`);

    // 2. Open Explorer & verify Globe / Web Worker propagation
    const tExplore = Date.now();
    await page.getByRole("link", { name: /Launch Orbital Explorer/i }).first().click();
    await expect(page).toHaveURL(/\/explore/, { timeout: 30_000 });
    await expect(page.getByText(/Natural Earth II/i)).toBeVisible({ timeout: 25_000 });

    // 3. Search ISS in Explorer and inspect live propagated telemetry
    const filterInput = page.getByPlaceholder(/Filter globe by name/i);
    await filterInput.fill("25544");
    await expect(page.getByText(/ISS \(ZARYA\)/i).first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/km\/s/).first()).toBeVisible({ timeout: 20_000 });
    console.log(`[E2E Metric] Explorer ready + worker telemetry ms: ${Date.now() - tExplore}`);

    // 4. Toggle Simulation Clock speed & pause/play
    await page.getByRole("button", { name: "10x" }).click();
    await page.getByRole("button", { name: /Pause simulation/i }).click();
    await expect(page.getByRole("button", { name: /Play simulation/i })).toBeVisible();

    // 5. Open Full Object Profile & check Provenance
    await page.goto("/objects/25544");
    await expect(page.getByText(/SGP4 Propagated State/i)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/Scientific Evidence & Provenance/i)).toBeVisible();

    // 6. Open Debris (with Gabbard Plot) & Analytics
    await page.goto("/debris");
    await expect(page.getByRole("heading", { name: /Space Debris Intelligence/i })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/Cataloged Debris/i).first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/Fragmentation Cloud Gabbard Diagram/i)).toBeVisible({ timeout: 20_000 });

    await page.goto("/analytics");
    await expect(page.getByRole("heading", { name: /Orbital Population Analytics/i })).toBeVisible({ timeout: 20_000 });

    // 7. Run Educational Physics Simulator + J2/Drag + Hohmann Maneuver Planner
    await page.goto("/simulator");
    await expect(page.getByRole("heading", { name: /Orbital Mechanics Physics Simulator/i })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/HYPOTHETICAL TWO-BODY SIMULATION/i)).toBeVisible();
    await expect(page.getByText(/Impulsive Hohmann Transfer/i)).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: /Pause/i }).click();
    await page.getByRole("button", { name: /Molniya Highly Elliptical Orbit/i }).click({ force: true });
    await expect(page.getByText("HEO", { exact: true })).toBeVisible({ timeout: 15_000 });

    // 8. Close-Approach Explorer & 3D Encounter View + Sample CDM with Covariance
    await page.goto("/conjunctions");
    await expect(page.getByRole("heading", { name: /Close-Approach Explorer/i })).toBeVisible({ timeout: 20_000 });
    await page.getByRole("button", { name: /Analyze Pair/i }).click();
    await expect(page.getByText(/Not assessable from the available orbital elements/i)).toBeVisible({ timeout: 25_000 });
    await expect(page.getByText(/3D Encounter Geometry/i).first()).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: /Load Sample CDM with Covariance/i }).click();
    await expect(page.getByText(/3σ Covariance Ellipsoid/i)).toBeVisible({ timeout: 20_000 });

    // 9. Ground Tracks (Day/Night Terminator + Past/Forward Track + 7-Day Sunlit Passes)
    await page.goto("/ground-tracks");
    await expect(page.getByRole("heading", { name: /Ground-Track Explorer/i })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/Past 45m Model Track/i)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/Ground-Station Overhead Pass Predictions/i)).toBeVisible({ timeout: 20_000 });

    // 10. Help Guide + All Remaining Workspace & Documentation Routes
    for (const route of ["/help", "/catalog", "/history", "/compare", "/ml-lab", "/watchlist", "/assistant", "/knowledge", "/settings", "/methodology", "/data-sources", "/documentation", "/privacy"]) {
      const res = await page.goto(route);
      expect(res?.status()).toBeLessThan(400);
    }
    await expect(page.getByText(/ORBIT User Guide/i)).toBeHidden(); // on /privacy right now
    await page.goto("/help");
    await expect(page.getByRole("heading", { name: /How to Use ORBIT/i })).toBeVisible();

    // 11. Command Palette Accessibility Check
    await page.getByRole("button", { name: /Open command palette/i }).click();
    await expect(page.getByRole("dialog", { name: /ORBIT Command Palette/i })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: /ORBIT Command Palette/i })).toBeHidden();

    // 12. Mobile Responsive Explorer Tabs Check
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/explore");
    await expect(page.getByRole("button", { name: "inspector" })).toBeVisible({ timeout: 20_000 });
    await page.getByRole("button", { name: "inspector" }).click();
    await expect(page.getByText(/Propagated Display State/i)).toBeVisible({ timeout: 15_000 });
    await page.setViewportSize({ width: 1440, height: 900 });

    // 13. Deep-link URL Parameter Verification & Reports Download
    await page.goto("/catalog?group=stations");
    await expect(page.getByText(/group=stations/i)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("ISS (ZARYA)", { exact: true }).first()).toBeVisible({ timeout: 15_000 });

    await page.goto("/ground-tracks?norad=48274");
    await expect(page.getByText(/CSS \(TIANHE\)|#48274/i).first()).toBeVisible({ timeout: 20_000 });

    await page.goto("/conjunctions?primary=48274");
    const primaryInputs = page.locator('input[type="number"]');
    await expect(primaryInputs.first()).toHaveValue("48274", { timeout: 15_000 });

    await page.goto("/assistant?norad=25544&q=Explain%20SGP4%20frame");
    await expect(page.getByText(/Q: Explain SGP4 frame/i)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/TEME/i).first()).toBeVisible({ timeout: 20_000 });

    await page.goto("/reports");
    await expect(page.getByRole("heading", { name: /Research Report Generator/i })).toBeVisible({ timeout: 20_000 });
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: /Generate & Download Report/i }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toContain("orbit-catalog_overview");

    expect(pageErrors).toEqual([]);
  });

  test("keeps watchlists private across browser workspaces", async ({ browser, baseURL }) => {
    const contextA = await browser.newContext({ baseURL });
    const contextB = await browser.newContext({ baseURL });
    try {
      const a = await contextA.newPage();
      const b = await contextB.newPage();
      await a.goto("/watchlist");
      await a.getByPlaceholder("e.g. 25544").fill("25544");
      await a.getByPlaceholder("e.g. ISS primary orbit monitoring").fill("Private browser A note");
      await a.getByRole("button", { name: "Add Object" }).click();
      await expect(a.getByText("Private browser A note", { exact: true })).toBeVisible();
      await b.goto("/watchlist");
      await expect(b.getByText(/Your watchlist is empty/)).toBeVisible();
      await b.getByPlaceholder("e.g. 25544").fill("25544");
      await b.getByPlaceholder("e.g. ISS primary orbit monitoring").fill("Private browser B note");
      await b.getByRole("button", { name: "Add Object" }).click();
      await expect(b.getByText("Private browser B note", { exact: true })).toBeVisible();
      await a.getByRole("button", { name: "Remove from watchlist" }).click();
      await expect(a.getByText(/Your watchlist is empty/)).toBeVisible();
      await b.reload();
      await expect(b.getByText("Private browser B note", { exact: true })).toBeVisible();
      await b.getByRole("button", { name: "Remove from watchlist" }).click();
      await expect(b.getByText(/Your watchlist is empty/)).toBeVisible();
    } finally {
      await contextA.close();
      await contextB.close();
    }
  });

  test("explores cached objects while the backend returns a cold-start 503", async ({ page }) => {
    await page.goto("/explore");
    await expect(page.getByText(/ISS \(ZARYA\)/i).first()).toBeVisible({ timeout: 20_000 });
    await page.waitForFunction(async () => {
      const request = indexedDB.open("orbit_offline_db");
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      try {
        if (!db.objectStoreNames.contains("catalogObjects")) return false;
        return await new Promise<boolean>((resolve) => {
          const count = db.transaction("catalogObjects").objectStore("catalogObjects").count();
          count.onsuccess = () => resolve(count.result > 0);
          count.onerror = () => resolve(false);
        });
      } finally { db.close(); }
    });
    await page.route("**/api/v1/**", (route) => route.fulfill({ status: 503, body: "Starting" }));
    await page.reload();
    await expect(page.getByText("OFFLINE CACHE", { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/ISS \(ZARYA\)/i).first()).toBeVisible();
  });
});
