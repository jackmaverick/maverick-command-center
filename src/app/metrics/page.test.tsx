/** @vitest-environment jsdom */

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import MetricsPage, {
  DEFAULT_METRICS_PERIOD,
  EmptyMetricsState,
  LoadingState,
} from "./page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function renderPage() {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={client}>
      <MetricsPage />
    </QueryClientProvider>
  );
}

const sampleMetrics = {
  period: {
    key: "month",
    label: "This Month",
    start: "2026-12-01T06:00:00.000Z",
    end: "2026-12-08T17:00:00.000Z",
    timeZone: "America/Chicago",
  },
  definitions: {
    approvedAt: "2026-10-07T08:08:00-05:00",
    cleanLead: "Countable lead definition",
    automaticOpeners: "Automatic openers excluded",
    conversation: "Real conversation = 30s",
    appointmentSetBroad: "Broad appointment",
    appointmentSetStrict: "Strict appointment",
    insuranceSold: "Insurance sold definition",
    businessHours: "Business hours definition",
  },
  funnel: {
    leads: 42,
    appointmentSetBroad: { count: 20, sampleSize: 42, percent: 47.6 },
    appointmentSetStrict: { count: 10, sampleSize: 42, percent: 23.8 },
    appointmentToSold: { count: 5, sampleSize: 20, percent: 25 },
    insuranceSold: { count: 3, sampleSize: 12 },
  },
  persistence: {
    neverReachedN: 4,
    averageAttempts: 1.5,
    buckets: [
      { label: "0", count: 1, sampleSize: 4, percent: 25 },
      { label: "1", count: 1, sampleSize: 4, percent: 25 },
      { label: "2", count: 1, sampleSize: 4, percent: 25 },
      { label: "3+", count: 1, sampleSize: 4, percent: 25 },
    ],
  },
  contact: {
    within7Days: { count: 10, sampleSize: 20, percent: 50 },
    within30Days: { count: 15, sampleSize: 20, percent: 75 },
    medianFirstConversationMinutes: 45,
    conversationSampleSize: 15,
  },
  sources: [],
  missedCalls: [],
  appointmentToEstimate: {
    retailRepairs: {
      broad: {
        appointments: 8,
        estimateSentCount: 4,
        estimateSentPercent: 50,
        sampleSize: 8,
        medianDaysToEstimateSent: 3.2,
        timingSampleSize: 4,
      },
      strict: {
        appointments: 5,
        estimateSentCount: 2,
        estimateSentPercent: 40,
        sampleSize: 5,
        medianDaysToEstimateSent: 2.1,
        timingSampleSize: 2,
      },
    },
    insurance: {
      appointmentSetBroadCount: 3,
      appointmentSetStrictCount: 1,
      estimateSentPercent: null,
      insuranceSoldCount: 1,
      insuranceSoldPercent: 33.3,
      insuranceSoldSampleSize: 3,
      note: "Estimate Sent: N/A for Insurance",
    },
    builtNeverSent: {
      builtCount: 6,
      neverSentCount: 2,
      neverSentPercent: 33.3,
      sampleSize: 6,
    },
  },
  coverage: {
    unassigned: { count: 2, sampleSize: 42, percent: 4.8 },
    answerConnect: {
      total: 10,
      businessHoursCount: 6,
      businessHoursPercent: 60,
      businessHoursSampleSize: 10,
      afterHoursCount: 4,
      afterHoursPercent: 40,
      afterHoursSampleSize: 10,
    },
  },
  salesSummary: {
    estimateRate: { count: 12, sampleSize: 42, percent: 28.6 },
    staleEstimates14: 1,
    staleEstimates90: 0,
    soldValue: 120000,
    billedRevenue: 90000,
    dataQuality: { missingRep: 0, missingStatus: 0, sampleSize: 42 },
  },
  caveats: { missedCalls: "Lower bound caveat" },
};

describe("metrics page", () => {
  it("defaults to the current month period", () => {
    expect(DEFAULT_METRICS_PERIOD).toBe("month");
  });

  it("shows an obvious loading state", () => {
    render(<LoadingState />);
    expect(
      screen.getByText("Loading funnel metrics... this can take ~10s")
    ).toBeTruthy();
  });

  it("shows a non-empty fallback when there is no data", () => {
    render(<EmptyMetricsState />);
    expect(
      screen.getByText("No funnel metrics available for this period.")
    ).toBeTruthy();
  });

  it("renders funnel metrics when the API returns data", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => sampleMetrics,
      })
    );

    renderPage();

    await waitFor(() => {
      expect(screen.getByText("Countable clean leads")).toBeTruthy();
    });
    expect(screen.getByText("42")).toBeTruthy();
    expect(screen.getByText("Sales funnel")).toBeTruthy();
  });

  it("shows the HTTP status in the error card", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 503,
        json: async () => ({ error: "unavailable" }),
      })
    );

    renderPage();

    await waitFor(() => {
      expect(
        screen.getByText("Failed to load front-funnel metrics (HTTP 503)")
      ).toBeTruthy();
    });
  });

  it("redirects to login on 401", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        json: async () => ({ error: "Unauthorized" }),
      })
    );

    renderPage();

    await waitFor(() => {
      expect(assign).toHaveBeenCalledWith("/login?next=/metrics");
    });
  });
});
