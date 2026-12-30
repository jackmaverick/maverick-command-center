/**
 * Capture labelled /sales UI screenshots with mocked API fixtures.
 * Does not hit Postgres or include homeowner PII.
 */
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";

process.env.COMMAND_CENTER_PASSWORD = "screenshot-password";
process.env.COMMAND_CENTER_SESSION_SECRET =
  "screenshot-secret-at-least-32-chars!!";

const OUT = "/opt/cursor/artifacts";
mkdirSync(OUT, { recursive: true });

const monthPayload = {
  generatedAt: "2026-12-30T15:00:00.000Z",
  stale: false,
  period: {
    key: "month",
    label: "This Month",
    start: "2026-12-01T06:00:00.000Z",
    end: "2026-12-30T21:00:00.000Z",
    timeZone: "America/Chicago",
    basis: "estimate_signed",
    basisNote: "Rep/period metrics use estimate-signed accrual (fixture).",
  },
  filters: { segment: null, rep: null, trade: "all" },
  summary: {
    totalEstimatesSignedCount: 18,
    totalEstimatesSignedTotal: 245000,
    totalRevenue: 245000,
    monthlyCloseRate: 20.4,
    trueGrossCloseRate: 20.4,
    monthlyCloseRateMonth: "This Month",
    monthlyCloseRateMonthStart: "2026-12-01",
    monthlyCloseSample: { cleanLeads: 54, sameMonthNetSold: 11 },
    protectedCloseRate: 40,
    protectedCloseSample: { heldN: 20, heldSoldN: 8 },
    closeRateWindow: {
      label: "This Month",
      rangeLabel: "Dec 1 – Dec 30, 2026",
      startDate: "2026-12-01",
      endDateExclusive: "2026-12-31",
    },
    lifetimeTrueGrossCloseRate: null,
    lifetimeTrueGrossSample: { cleanLeads: 0, netSold: 0 },
    trueGrossTargetLowPct: 14,
    trueGrossTargetHighPct: 17,
    protectedTargetPct: 40,
    avgCloseRate: 20.4,
    avgCycleTimeDays: 12.5,
    cycleSampleN: 14,
    cycleBasis: "Average days from job created_at to sold_at.",
    activeReps: 2,
    totalJobs: 30,
    totalWon: 12,
    totalLost: 5,
    excludedReps: ["Jose Franco"],
  },
  reps: [
    {
      repId: "r1",
      repName: "Alex Sample",
      totalJobs: 18,
      wonJobs: 8,
      lostJobs: 3,
      closeRate: 44.4,
      avgCycleDays: 11,
      cycleSampleN: 8,
      revenue: 160000,
      estimatesSignedCount: 12,
      estimatesSignedTotal: 160000,
      segmentCloseRates: { retail: 50, insurance: 30, repairs: 20, real_estate: 10 },
    },
    {
      repId: "r2",
      repName: "Jordan Sample",
      totalJobs: 12,
      wonJobs: 4,
      lostJobs: 2,
      closeRate: 33.3,
      avgCycleDays: 14,
      cycleSampleN: 6,
      revenue: 85000,
      estimatesSignedCount: 6,
      estimatesSignedTotal: 85000,
      segmentCloseRates: { retail: 40, insurance: 25, repairs: 15, real_estate: 0 },
    },
  ],
};

const weekPayload = {
  ...monthPayload,
  period: {
    ...monthPayload.period,
    key: "week",
    label: "This Week",
    start: "2026-12-28T06:00:00.000Z",
  },
  summary: {
    ...monthPayload.summary,
    monthlyCloseRate: 18.2,
    trueGrossCloseRate: 18.2,
    monthlyCloseRateMonth: "This Week",
    monthlyCloseSample: { cleanLeads: 11, sameMonthNetSold: 2 },
    protectedCloseRate: 33.3,
    protectedCloseSample: { heldN: 6, heldSoldN: 2 },
    closeRateWindow: {
      label: "This Week",
      rangeLabel: "Dec 28 – Dec 30, 2026",
      startDate: "2026-12-28",
      endDateExclusive: "2026-12-31",
    },
    avgCloseRate: 18.2,
    totalEstimatesSignedCount: 4,
    totalEstimatesSignedTotal: 52000,
    totalRevenue: 52000,
  },
};

function nsliWindow(partial) {
  return {
    windowKey: "matured",
    label: "Jan–Sep 2026 matured",
    startDate: "2026-01-01",
    endDate: "2026-09-30",
    timeZone: "America/Chicago",
    nCleanLeads: 100,
    nGrossSold: 32,
    nCanceledSold: 2,
    nNetSold: 30,
    nEstimatesOut: 55,
    nEstimateStatusSent: 50,
    nNonZeroSold: 28,
    nZeroAmountSold: 2,
    nHeld: 50,
    nHeldSold: 21,
    netSalesAmt: 420000,
    nsli: 4200,
    avgJobSize: 14000,
    trueGrossCloseRatePct: 30,
    grossSoldCloseRatePct: 32,
    protectedCloseRatePct: 42,
    monthCount: 9,
    excludedBackfillMonths: 0,
    ...partial,
  };
}

const nsliPayload = {
  generatedAt: "2026-12-30T15:00:00.000Z",
  stale: false,
  timeZone: "America/Chicago",
  asOfDate: "2026-12-30",
  recordType: "ALL",
  recordTypes: ["ALL", "Retail", "Insurance", "Repairs"],
  benchmarks: {
    nsliLow: 4000,
    nsliHigh: 4500,
    trueGrossLowPct: 14,
    trueGrossHighPct: 17,
    protectedTargetPct: 40,
  },
  definitions: {
    cohort: "fixture",
    period: "fixture",
    matured: "fixture",
    trueGross: "fixture",
    protected: "fixture",
    avgJobSize: "fixture",
    estimatesOut: "fixture",
    periodBackfill: "fixture",
  },
  matured: nsliWindow({ windowKey: "matured" }),
  ytd: nsliWindow({
    windowKey: "ytd",
    label: "YTD 2026",
    endDate: "2026-12-30",
    nCleanLeads: 120,
    nNetSold: 35,
    netSalesAmt: 492000,
    nsli: 4100,
    trueGrossCloseRatePct: 29,
    protectedCloseRatePct: 40,
    nHeld: 60,
    nHeldSold: 24,
    avgJobSize: 14100,
    nNonZeroSold: 33,
  }),
  trailing90Period: {
    basis: "period",
    label: "Sep 30 – Dec 29, 2026",
    startDate: "2026-09-30",
    endDate: "2026-12-29",
    timeZone: "America/Chicago",
    nsli: 3900,
    nCleanLeads: 40,
    nNetSold: 12,
    netSalesAmt: 156000,
    daySpan: 90,
  },
  cohortMonthly: [],
  periodMonthly: [],
  closeRateMonthly: [],
};

const conversionsPayload = {
  generatedAt: "2026-12-30T15:00:00.000Z",
  stale: false,
  conversions: [],
  recordTypeChanges: [],
  note: "fixture",
};

async function waitForServer(url, attempts = 60) {
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url);
      if (res.status < 500) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("server did not start");
}

const port = 3017;
const origin = `http://localhost:${port}`;
const child = spawn(
  "npx",
  ["next", "dev", "-H", "localhost", "-p", String(port)],
  {
    cwd: new URL("..", import.meta.url).pathname,
    env: {
      ...process.env,
      COMMAND_CENTER_PASSWORD: "screenshot-password",
      COMMAND_CENTER_SESSION_SECRET:
        "screenshot-secret-at-least-32-chars!!",
      DATABASE_URL: "postgresql://invalid:invalid@127.0.0.1:1/none",
    },
    stdio: "pipe",
  },
);

try {
  await waitForServer(`${origin}/login`);

  const browser = await chromium.launch({
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1100 },
    baseURL: origin,
  });
  // Log in through the browser so the session cookie is same-origin.
  {
    const loginPage = await context.newPage();
    await loginPage.goto(`${origin}/login`);
    await loginPage.fill('input[type="password"]', "screenshot-password");
    await loginPage.click('button[type="submit"]');
    await loginPage.waitForURL((url) => !url.pathname.includes("/login"), {
      timeout: 15000,
    });
    await loginPage.close();
  }

  async function shot(name, period, { failSales = false } = {}) {
    const page = await context.newPage();
    // Playwright matches newest route first — register the catch-all before specifics.
    await page.route("**/api/**", async (route) => {
      const url = route.request().url();
      if (url.includes("/api/sales/nsli-analytics")) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(nsliPayload),
        });
      }
      if (url.includes("/api/sales")) {
        if (failSales) {
          return route.fulfill({
            status: 500,
            contentType: "application/json",
            body: JSON.stringify({ error: "Query read timeout (mocked)" }),
          });
        }
        const body = url.includes("period=week") ? weekPayload : monthPayload;
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(body),
        });
      }
      if (url.includes("/api/conversions")) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(conversionsPayload),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: "{}",
      });
    });

    page.on("pageerror", (err) => console.log("pageerror:", err.message));
    await page.goto(`${origin}/sales`, {
      waitUntil: "domcontentloaded",
      timeout: 60000,
    });
    if (period === "week" && !failSales) {
      await page.getByRole("button", { name: "This Week" }).click();
      await page.waitForTimeout(500);
    }
    if (failSales) {
      await page.getByText("Sales data could not be loaded").waitFor({
        timeout: 20000,
      });
      await page.getByText("Net sales per lead (NSLI)", { exact: false }).first().waitFor({
        timeout: 20000,
      });
    } else {
      // Wait for KPI values, not just the always-visible card labels.
      await page.getByText("Updated", { exact: false }).first().waitFor({
        timeout: 20000,
      });
      await page.locator("text=/\\d+(\\.\\d+)?%/").first().waitFor({
        timeout: 20000,
      });
    }
    // Label overlay for mocked fixtures
    await page.evaluate((label) => {
      const el = document.createElement("div");
      el.textContent = label;
      el.style.cssText =
        "position:fixed;top:8px;right:8px;z-index:99999;background:#f85149;color:#fff;padding:6px 10px;font:12px/1.2 ui-sans-serif,system-ui;border-radius:6px;";
      document.body.appendChild(el);
    }, failSales ? "MOCKED ERROR STATE (fixture API)" : `MOCKED FIXTURE · ${period === "week" ? "This Week" : "This Month"}`);

    const path = `${OUT}/sales-${name}.png`;
    await page.screenshot({ path, fullPage: false });
    console.log("wrote", path);
    await page.close();
  }

  await shot("this-month", "month");
  await shot("this-week", "week");
  await shot("error-state", "month", { failSales: true });

  await browser.close();
} finally {
  child.kill("SIGTERM");
}
