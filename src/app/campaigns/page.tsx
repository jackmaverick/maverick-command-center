"use client";

import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  CircleHelp,
  EyeOff,
  HeartPulse,
  Moon,
  PauseCircle,
  Radio,
  XCircle,
} from "lucide-react";
import { ApiErrorState } from "@/components/api-error-state";
import { Skeleton } from "@/components/ui/skeleton";
import type { CampaignStatus, WeekCount } from "@/lib/campaigns/status";

interface Campaign {
  id: string;
  name: string;
  group: string;
  source: string;
  manual: boolean;
  status: CampaignStatus;
  statusReason: string;
  lastRealSendAt: string | null;
  sendsVisible: boolean;
  real12w: number | null;
  notSent12w: number;
  stepOff12w: number;
  sentAllTime: number | null;
  duePast: number | null;
  upcoming: number | null;
  notSentLabel: string;
  weekly: WeekCount[];
  issues: string[];
  working: string[];
}

interface Worker {
  service: string;
  label: string;
  version: string | null;
  mode: string | null;
  lastBeatAt: string | null;
  stale: boolean;
  detail: Record<string, number | null>;
}

interface CampaignsResponse {
  available: true;
  generatedAt: string;
  timezone: string;
  weeks: string[];
  workers: Worker[];
  summary: Partial<Record<CampaignStatus, number>>;
  campaigns: Campaign[];
}

const TZ = "America/Chicago";

const STATUS_STYLE: Record<
  CampaignStatus,
  { label: string; icon: typeof CheckCircle2; text: string; bg: string; border: string }
> = {
  live: { label: "Live", icon: Radio, text: "text-[#3fb950]", bg: "bg-[#0f2d1c]", border: "border-[#238636]" },
  live_idle: { label: "Live, idle", icon: Moon, text: "text-[#56d4dd]", bg: "bg-[#0c2a2e]", border: "border-[#1b7c83]" },
  shadow: { label: "Shadow", icon: EyeOff, text: "text-[#d29922]", bg: "bg-[#2d220f]", border: "border-[#9e6a03]" },
  paused: { label: "Paused", icon: PauseCircle, text: "text-[#a371f7]", bg: "bg-[#241a35]", border: "border-[#8957e5]" },
  broken: { label: "Broken", icon: XCircle, text: "text-[#f85149]", bg: "bg-[#2d1515]", border: "border-[#da3633]" },
  unknown: { label: "Unknown", icon: CircleHelp, text: "text-[#8b949e]", bg: "bg-[#21262d]", border: "border-[#30363d]" },
};

const STATUS_ORDER: CampaignStatus[] = ["broken", "live", "live_idle", "shadow", "unknown", "paused"];
const GROUP_ORDER = [
  "Estimate Sent",
  "Insurance follow-up",
  "Reviews",
  "Reminders & production",
  "Collections",
  "Lead follow-up (Hatch)",
  "Cold leads",
  "Storm / marketing",
  "Ops messages (crews / subs)",
  "Other seq campaigns",
];

function formatCT(value: string | null, withTime = true) {
  if (!value) return "Never";
  return new Date(value).toLocaleString("en-US", {
    timeZone: TZ,
    month: "short",
    day: "numeric",
    year: new Date(value).getFullYear() === new Date().getFullYear() ? undefined : "numeric",
    ...(withTime ? { hour: "numeric", minute: "2-digit" } : {}),
  });
}

function weekLabel(week: string) {
  const [, m, d] = week.split("-").map(Number);
  return `${m}/${d}`;
}

function StatusPill({ status }: { status: CampaignStatus }) {
  const s = STATUS_STYLE[status];
  const Icon = s.icon;
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${s.bg} ${s.border} ${s.text}`}>
      <Icon className="h-3.5 w-3.5" />
      {s.label}
    </span>
  );
}

function WeekBars({ campaign }: { campaign: Campaign }) {
  const max = Math.max(1, ...campaign.weekly.map((w) => (w.real ?? 0) + (w.notSent ?? 0) + (w.stepOff ?? 0)));
  return (
    <div>
      <div className="flex h-20 items-end gap-1" role="img" aria-label={`12-week real sends for ${campaign.name}`}>
        {campaign.weekly.map((w) => {
          const real = w.real ?? 0;
          const notSent = w.notSent ?? 0;
          const stepOff = w.stepOff ?? 0;
          const title = `Week of ${weekLabel(w.week)}: ${campaign.sendsVisible ? `${real} real` : "sends not visible"}, ${notSent} ${campaign.notSentLabel}${stepOff ? `, ${stepOff} skipped: step off` : ""}`;
          return (
            <div key={w.week} title={title} className="flex h-full flex-1 flex-col justify-end">
              {stepOff > 0 && (
                <div className="w-full rounded-t-sm bg-[#6e7681]/60" style={{ height: `${(stepOff / max) * 100}%` }} />
              )}
              {notSent > 0 && (
                <div className={`w-full rounded-t-sm ${campaign.sendsVisible ? "bg-[#9e6a03]/70" : "bg-[#1f6feb]/70"}`} style={{ height: `${(notSent / max) * 100}%` }} />
              )}
              {real > 0 && (
                <div
                  className={`w-full bg-[#3fb950] ${notSent > 0 ? "" : "rounded-t-sm"}`}
                  style={{ height: `${(real / max) * 100}%` }}
                />
              )}
              {real === 0 && notSent === 0 && stepOff === 0 && <div className="h-px w-full bg-[#30363d]" />}
            </div>
          );
        })}
      </div>
      <div className="mt-1 flex gap-1 text-[10px] text-[#6e7681]">
        {campaign.weekly.map((w, i) => (
          <span key={w.week} className="flex-1 text-center">
            {i % 3 === 0 || i === campaign.weekly.length - 1 ? weekLabel(w.week) : ""}
          </span>
        ))}
      </div>
    </div>
  );
}

function CampaignCard({ campaign }: { campaign: Campaign }) {
  return (
    <div className="rounded-lg border border-[#30363d] bg-[#161b22] p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold text-[#e6edf3]">{campaign.name}</h3>
            {campaign.manual && (
              <span className="rounded-full border border-[#30363d] px-2 py-0.5 text-[10px] uppercase tracking-wide text-[#8b949e]">Manual</span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-[#6e7681]">{campaign.source}</p>
        </div>
        <StatusPill status={campaign.status} />
      </div>
      <p className="mt-2 text-xs text-[#8b949e]">{campaign.statusReason}</p>

      <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
        <div>
          <p className="text-[#6e7681]">Last real send</p>
          <p className="font-medium text-[#e6edf3]">{campaign.sendsVisible ? formatCT(campaign.lastRealSendAt) : "Not visible"}</p>
        </div>
        <div>
          <p className="text-[#6e7681]">Real, 12 wk</p>
          <p className="font-medium text-[#3fb950]">{campaign.real12w === null ? "Not visible" : campaign.real12w.toLocaleString()}</p>
        </div>
        <div>
          <p className="text-[#6e7681] capitalize">{campaign.notSentLabel}, 12 wk</p>
          <p className="font-medium text-[#d29922]">{campaign.notSentLabel === "n/a" || campaign.notSentLabel === "not tracked" ? "—" : campaign.notSent12w.toLocaleString()}</p>
        </div>
      </div>

      {(campaign.duePast !== null || campaign.upcoming !== null || campaign.stepOff12w > 0) && (
        <div className="mt-2 grid grid-cols-3 gap-2 text-xs">
          <div>
            <p className="text-[#6e7681]">Due, past send time</p>
            <p className={`font-medium ${campaign.duePast ? "text-[#f0883e]" : "text-[#e6edf3]"}`}>{campaign.duePast ?? "—"}</p>
          </div>
          <div>
            <p className="text-[#6e7681]">Upcoming</p>
            <p className="font-medium text-[#e6edf3]">{campaign.upcoming ?? "—"}</p>
          </div>
          <div>
            <p className="text-[#6e7681]">Skipped: step off, 12 wk</p>
            <p className="font-medium text-[#8b949e]">{campaign.stepOff12w}</p>
          </div>
        </div>
      )}

      <div className="mt-3">
        <WeekBars campaign={campaign} />
      </div>

      {campaign.issues.length > 0 && (
        <ul className="mt-3 space-y-1">
          {campaign.issues.map((issue) => (
            <li key={issue} className="flex gap-1.5 text-xs text-[#f0b72f]">
              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
              <span>{issue}</span>
            </li>
          ))}
        </ul>
      )}
      {campaign.working.length > 0 && (
        <ul className="mt-2 space-y-1">
          {campaign.working.map((item) => (
            <li key={item} className="flex gap-1.5 text-xs text-[#7ee2a8]">
              <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0" />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function WorkerCard({ worker }: { worker: Worker }) {
  const entries = Object.entries(worker.detail).filter(([, v]) => v !== null);
  return (
    <div className={`rounded-lg border p-4 ${worker.stale ? "border-[#da3633] bg-[#2d1515]" : "border-[#30363d] bg-[#161b22]"}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[#e6edf3]">
          <HeartPulse className={`h-4 w-4 ${worker.stale ? "text-[#f85149]" : "text-[#3fb950]"}`} />
          <span className="font-medium">{worker.label}</span>
        </div>
        <span className="rounded-full border border-[#30363d] px-2 py-0.5 text-xs text-[#8b949e]">mode: {worker.mode ?? "unknown"}</span>
      </div>
      <p className="mt-2 text-xs text-[#8b949e]">
        Last beat {formatCT(worker.lastBeatAt)} CT{worker.stale ? " — STALE" : ""} · version {worker.version ?? "unknown"}
      </p>
      {entries.length > 0 && (
        <p className="mt-1 font-mono text-xs text-[#6e7681]">{entries.map(([k, v]) => `${k} ${v}`).join(" · ")}</p>
      )}
    </div>
  );
}

function Loading() {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {Array.from({ length: 4 }).map((_, i) => (
        <Skeleton key={i} className="h-64 bg-[#21262d]" />
      ))}
    </div>
  );
}

export default function CampaignsPage() {
  const { data, isLoading, error, refetch } = useQuery<CampaignsResponse>({
    queryKey: ["campaigns"],
    queryFn: async () => {
      const response = await fetch("/api/campaigns");
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body.available) throw new Error(body.message || "Failed to load campaigns");
      return body;
    },
    staleTime: 60 * 1000,
    refetchInterval: 5 * 60 * 1000,
  });

  const groups = data
    ? [...new Set(data.campaigns.map((c) => c.group))].sort(
        (a, b) => (GROUP_ORDER.indexOf(a) + 1 || 99) - (GROUP_ORDER.indexOf(b) + 1 || 99),
      )
    : [];

  return (
    <div>
      <div className="mb-8">
        <h1 className="mb-2 text-2xl font-bold text-[#e6edf3]">Campaigns</h1>
        <p className="max-w-3xl text-[#8b949e]">
          Every outbound campaign, running or not, read live from Supabase. Green bars are real sends to homeowners; amber bars are
          rows that came due but were not delivered (shadow, skipped, failed); grey bars are rows skipped because their step is switched off. Blue bars are Hatch enrollments, whose sends we cannot see. Weeks start Monday, times are Central.
        </p>
        {data && <p className="mt-2 text-xs text-[#6e7681]">Updated {formatCT(data.generatedAt)} CT · read-only</p>}
      </div>

      {isLoading && <Loading />}
      {error && <ApiErrorState title="Campaigns unavailable" message={error.message} onRetry={() => refetch()} />}

      {data && (
        <>
          <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-6">
            {STATUS_ORDER.map((s) => (
              <div key={s} className="rounded-lg border border-[#30363d] bg-[#161b22] p-4">
                <p className="mb-1 text-xs text-[#8b949e]">{STATUS_STYLE[s].label}</p>
                <p className={`text-2xl font-bold ${STATUS_STYLE[s].text}`}>{data.summary[s] ?? 0}</p>
              </div>
            ))}
          </div>

          <div className="mb-8 grid gap-3 lg:grid-cols-2">
            {data.workers.map((w) => (
              <WorkerCard key={w.service} worker={w} />
            ))}
          </div>

          {groups.map((group) => (
            <section key={group} className="mb-8">
              <h2 className="mb-3 text-lg font-semibold text-[#e6edf3]">{group}</h2>
              <div className="grid gap-4 lg:grid-cols-2">
                {data.campaigns
                  .filter((c) => c.group === group)
                  .sort((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status))
                  .map((c) => (
                    <CampaignCard key={c.id} campaign={c} />
                  ))}
              </div>
            </section>
          ))}

          <section className="rounded-lg border border-[#30363d] bg-[#161b22] p-5 text-xs text-[#8b949e]">
            <h2 className="mb-2 text-sm font-semibold text-[#e6edf3]">How status is decided</h2>
            <ul className="list-disc space-y-1 pl-4">
              <li><b>Paused</b>: its enabled flag is false (checked first, even if send_live is true), all steps off, or (for sources with no on/off flag) no real send in 45+ days.</li>
              <li><b>Broken</b>: its worker heartbeat is stale; or its send flag is live and rows are queued past their send time; or only failures in the last 14 days. Rows skipped because their step is off never count as broken.</li>
              <li><b>Live, idle</b>: send flag is live but nothing is due and nothing sent recently.</li>
              <li><b>Shadow</b>: switched on in dry-run (send_live / send_enabled off, or the worker is not in live mode).</li>
              <li><b>Live</b>: at least one real send in the last 14 days.</li>
              <li><b>Unknown</b>: sends are not visible to us (Hatch, unwired sources), or a 14–45 day quiet spell.</li>
            </ul>
            <p className="mt-2">Not shown: manual Jack-approved Estimate Sent batches (logged on the bot box, not in Supabase), direct mail, Google Ads/LSA.</p>
          </section>
        </>
      )}
    </div>
  );
}
