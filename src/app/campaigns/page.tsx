"use client";

import { memo, useEffect, useState } from "react";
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
  RefreshCw,
  XCircle,
} from "lucide-react";
import { ApiErrorState } from "@/components/api-error-state";
import { Skeleton } from "@/components/ui/skeleton";
import type { EngineSettingsInfo, CampaignRow as Campaign, WorkerRow as Worker } from "@/app/api/campaigns/route";
import type { CampaignStatus } from "@/lib/campaigns/status";
import { STATUS_DESCRIPTIONS, describePill, whyLine } from "@/lib/campaigns/descriptions";
import { StatusInfo } from "@/components/campaigns/StatusInfo";
import { ownerWhy } from "@/lib/campaigns/why";

interface CampaignsResponse {
  available: true;
  generatedAt: string;
  timezone: string;
  weeks: string[];
  workers: Worker[];
  engine: EngineSettingsInfo;
  summary: Partial<Record<CampaignStatus, number>>;
  campaigns: Campaign[];
}

const REFRESH_MS = 60_000;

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

function StatusPill({ status, label }: { status: CampaignStatus; label?: string }) {
  const s = STATUS_STYLE[status];
  const Icon = s.icon;
  const text = label ?? s.label;
  return (
    <span className="inline-flex items-center gap-1">
      <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-medium ${s.bg} ${s.border} ${s.text}`}>
        <Icon className="h-3.5 w-3.5" />
        {text}
      </span>
      <StatusInfo label={text} description={describePill(status, label)} />
    </span>
  );
}

function WeekBars({ campaign }: { campaign: Campaign }) {
  // Bars show real sends and real problems only. Normal exits, holds and step-off rows are listed in the
  // tooltip and the numbers above, so a campaign that mostly ends rows on purpose does not look broken.
  const max = Math.max(1, ...campaign.weekly.map((w) => (w.real ?? 0) + (w.notSent ?? 0)));
  return (
    <div>
      <div className="flex h-16 items-end gap-1" role="img" aria-label={`12-week real sends and problems for ${campaign.name}`}>
        {campaign.weekly.map((w) => {
          const real = w.real ?? 0;
          const problems = w.notSent ?? 0;
          const quiet = [
            w.normalExit ? `${w.normalExit} normal exit` : "",
            w.hold ? `${w.hold} held` : "",
            w.stepOff ? `${w.stepOff} step off` : "",
          ].filter(Boolean);
          const title = `Week of ${weekLabel(w.week)}: ${campaign.sendsVisible ? `${real} real` : "sends not visible"}, ${problems} problem${quiet.length ? `, ${quiet.join(", ")}` : ""}`;
          return (
            <div key={w.week} title={title} className="flex h-full flex-1 flex-col justify-end">
              {problems > 0 && (
                <div className="w-full rounded-t-sm bg-[#f0883e]/80" style={{ height: `${(problems / max) * 100}%` }} />
              )}
              {real > 0 && (
                <div className={`w-full bg-[#3fb950] ${problems > 0 ? "" : "rounded-t-sm"}`} style={{ height: `${(real / max) * 100}%` }} />
              )}
              {real === 0 && problems === 0 && <div className="h-px w-full bg-[#30363d]" />}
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

function yn(v: boolean | null | undefined) {
  return v === null || v === undefined ? "—" : v ? "yes" : "no";
}

function Chip({ children, tone = "grey" }: { children: React.ReactNode; tone?: "green" | "red" | "amber" | "grey" }) {
  const t = {
    green: "border-[#238636] bg-[#0f2d1c] text-[#3fb950]",
    red: "border-[#da3633] bg-[#2d1515] text-[#f85149]",
    amber: "border-[#9e6a03] bg-[#2d220f] text-[#d29922]",
    grey: "border-[#30363d] bg-[#21262d] text-[#8b949e]",
  }[tone];
  return <span className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-medium ${t}`}>{children}</span>;
}

function stateChips(c: Campaign) {
  const e = c.engine;
  if (!e) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Chip tone={e.effective === "off" ? "red" : e.effective === "live" ? "green" : "amber"}>
        {e.effective === "off" ? "OFF" : e.effective === "live" ? "LIVE" : "SHADOW"}
      </Chip>
      <Chip tone={e.enabled ? "green" : "red"}>enabled: {yn(e.enabled)}</Chip>
      <Chip tone={e.sendLive ? "green" : "amber"}>send_live: {yn(e.sendLive)}</Chip>
      <Chip>live_guard: {e.liveGuard ?? "default"}</Chip>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: React.ReactNode; tone?: string }) {
  return (
    <div>
      <p className="text-[#6e7681]">{label}</p>
      <p className={`font-medium ${tone ?? "text-[#e6edf3]"}`}>{value}</p>
    </div>
  );
}

const dash = (v: number | null | undefined) => (v === null || v === undefined ? "—" : v.toLocaleString());

function nextLabel(c: Campaign) {
  if (!c.nextAt) return "—";
  const day = formatCT(c.nextAt, false);
  const time = new Date(c.nextAt).toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" });
  const count = c.nextDayCount !== null ? ` · ${c.nextDayCount} that day` : "";
  return `${day}, ${time}${count}`;
}

function ReasonList({ title, tone, b }: { title: string; tone: string; b: { total: number; reasons: { reason: string; n: number }[] } }) {
  return (
    <div>
      <p className={`text-[11px] font-medium ${tone}`}>
        {title}: {b.total.toLocaleString()}
      </p>
      {b.reasons.length > 0 && (
        <p className="text-[11px] leading-snug text-[#6e7681]">{b.reasons.map((r) => `${r.reason} ${r.n}`).join(" · ")}</p>
      )}
    </div>
  );
}

function pillLabelFor(c: Campaign): string | undefined {
  if (c.notCampaign) return "Not a campaign";
  if (!c.wired) return "Not wired";
  if (c.engine?.effective === "off") return "Off";
  return undefined;
}

const CampaignCard = memo(function CampaignCard({ campaign }: { campaign: Campaign }) {
  const c = campaign;
  const pillLabel = pillLabelFor(c);
  const why = whyLine(c);
  const note = c.status === "live" ? null : ownerWhy(c.id);
  return (
    <div className="rounded-lg border border-[#30363d] bg-[#161b22] p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold text-[#e6edf3]">{c.name}</h3>
            {c.manual && (
              <span className="rounded-full border border-[#30363d] px-2 py-0.5 text-[10px] uppercase tracking-wide text-[#8b949e]">Manual</span>
            )}
            {!c.wired && (
              <span className="rounded-full border border-[#9e6a03] px-2 py-0.5 text-[10px] uppercase tracking-wide text-[#d29922]">Not wired</span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-[#6e7681]">{c.source}</p>
        </div>
        <StatusPill status={c.status} label={pillLabel} />
      </div>
      {(why || note) && (
        <div className="mt-1.5 space-y-0.5 text-xs">
          {note && (
            <p className="font-medium text-[#c9d1d9]">
              <span className="text-[#6e7681]">Campaigns Manager: </span>
              {note}
            </p>
          )}
          {why && (
            <p className="text-[#8b949e]">
              <span className="text-[#6e7681]">From the data: </span>
              {why}
            </p>
          )}
        </div>
      )}
      {c.engine && <div className="mt-2">{stateChips(c)}</div>}
      <p className="mt-2 text-xs text-[#8b949e]">{c.statusReason}</p>
      {c.engine && (
        <p className="mt-1 text-[11px] text-[#6e7681]">
          Guard: {c.engine.guardLabel} · steps on {c.engine.stepsEnabled}/{c.engine.stepsTotal} · send window{" "}
          {c.engine.windowOpenNow === null ? "unknown" : c.engine.windowOpenNow ? "open now" : "closed now"}
        </p>
      )}

      <div className="mt-3 grid grid-cols-4 gap-2 text-xs">
        <Stat label="Sent today (CT)" value={dash(c.sentToday)} tone="text-[#3fb950]" />
        <Stat label="Last 7 days" value={dash(c.sent7d)} tone="text-[#3fb950]" />
        <Stat label="Due now" value={dash(c.dueNow)} tone={c.dueNow ? "text-[#f0883e]" : undefined} />
        <Stat label="Overdue > 24h" value={dash(c.overdue24h)} tone={c.overdue24h ? "text-[#f85149]" : undefined} />
      </div>
      <div className="mt-2 grid grid-cols-3 gap-2 text-xs">
        <Stat label="Last real send" value={c.sendsVisible ? formatCT(c.lastRealSendAt) : "Not visible"} />
        <Stat label="Real, 12 wk" value={c.real12w === null ? "Not visible" : c.real12w.toLocaleString()} tone="text-[#3fb950]" />
        <Stat
          label="Next scheduled"
          value={`${nextLabel(c)}${c.upcoming ? ` (${c.upcoming} queued)` : ""}`}
        />
      </div>

      {c.breakdown ? (
        <div className="mt-3 space-y-1.5 rounded border border-[#21262d] bg-[#0d1117] p-2.5">
          <ReasonList title="Real problems (12 wk)" tone={c.breakdown.problems.total ? "text-[#f0883e]" : "text-[#8b949e]"} b={c.breakdown.problems} />
          <ReasonList title="Normal exits (12 wk), not a problem" tone="text-[#8b949e]" b={c.breakdown.normalExits} />
          {c.breakdown.holds.total > 0 && <ReasonList title="Held by hand (12 wk, up to now)" tone="text-[#8b949e]" b={c.breakdown.holds} />}
          {c.breakdown.holdsUpcoming.total > 0 && <ReasonList title="Held, upcoming (send time still ahead)" tone="text-[#8b949e]" b={c.breakdown.holdsUpcoming} />}
          {c.breakdown.stepOff.total > 0 && <ReasonList title="Step switched off (12 wk)" tone="text-[#8b949e]" b={c.breakdown.stepOff} />}
        </div>
      ) : (
        c.notSentLabel !== "n/a" &&
        c.notSentLabel !== "not tracked" && (
          <p className="mt-3 text-xs text-[#8b949e]">
            <span className="capitalize">{c.notSentLabel}</span>, 12 wk:{" "}
            {c.shadowDecisions12w !== undefined ? (
              <>
                <span className="font-medium text-[#8b949e]">{c.shadowDecisions12w.toLocaleString()}</span> (distinct homeowner+step per
                week, dry-run only; not problems)
              </>
            ) : (
              <span className="font-medium text-[#d29922]">{c.notSent12w.toLocaleString()}</span>
            )}
          </p>
        )
      )}

      {c.c11 && (
        <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-[#8b949e] sm:grid-cols-4">
          <span>Deferred rows: <b className="text-[#e6edf3]">{c.c11.deferred}</b></span>
          <span>Held (12 wk): <b className="text-[#e6edf3]">{c.c11.held12w}</b> · held, upcoming: <b className="text-[#e6edf3]">{c.c11.heldUpcoming}</b></span>
          <span>
            Reply stops:{" "}
            <b className="text-[#e6edf3]">
              {c.c11.channelStops.length
                ? c.c11.channelStops.map((s) => `${s.channel} ${s.active} active / ${s.total}`).join(", ")
                : "none"}
            </b>
          </span>
          <span>Bridge: <b className="text-[#e6edf3]">{c.c11.bridgeApplies ? "on" : "off"}</b>{c.c11.deferredForBridge ? ` (${c.c11.deferredForBridge} waiting)` : ""}</span>
        </div>
      )}

      <div className="mt-3">
        <WeekBars campaign={c} />
      </div>

      {c.issues.length > 0 && (
        <ul className="mt-3 space-y-1">
          {c.issues.map((issue) => (
            <li key={issue} className="flex gap-1.5 text-xs text-[#f0b72f]">
              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
              <span>{issue}</span>
            </li>
          ))}
        </ul>
      )}
      {c.working.length > 0 && (
        <ul className="mt-2 space-y-1">
          {c.working.map((item) => (
            <li key={item} className="flex gap-1.5 text-xs text-[#7ee2a8]">
              <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0" />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
});

function duration(seconds: number) {
  if (seconds < 90) return `${Math.round(seconds)} s`;
  if (seconds < 5400) return `${Math.round(seconds / 60)} min`;
  return `${(seconds / 3600).toFixed(1)} h`;
}

function WorkerCard({ worker, nowMs }: { worker: Worker; nowMs: number }) {
  const entries = Object.entries(worker.detail).filter(([, v]) => v !== null && v !== undefined);
  const age = worker.lastBeatAt ? Math.max(0, (nowMs - Date.parse(worker.lastBeatAt)) / 1000) : null;
  const bad = worker.stale || (worker.status !== null && worker.status !== "ok");
  return (
    <div className={`rounded-lg border p-4 ${bad ? "border-[#da3633] bg-[#2d1515]" : "border-[#30363d] bg-[#161b22]"}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[#e6edf3]">
          <HeartPulse className={`h-4 w-4 ${bad ? "text-[#f85149]" : "text-[#3fb950]"}`} />
          <span className="font-medium">{worker.label}</span>
        </div>
        <Chip tone={worker.stale ? "red" : "green"}>{worker.stale ? "STALE" : "fresh"}</Chip>
      </div>
      <p className="mt-1 font-mono text-[11px] text-[#6e7681]">{worker.service}</p>
      <p className="mt-2 text-xs text-[#8b949e]">
        Last beat {formatCT(worker.lastBeatAt)} CT{age !== null ? ` (${duration(age)} ago)` : ""} · status{" "}
        <b className={worker.status === "ok" ? "text-[#3fb950]" : "text-[#f85149]"}>{worker.status ?? "unknown"}</b> · version{" "}
        {worker.version ?? "unknown"}
        {worker.mode ? ` · mode ${worker.mode}` : ""}
      </p>
      <p className="mt-1 text-[11px] text-[#6e7681]">
        Expected to beat every {duration(worker.beatEveryS)} ({worker.intervalSource}); stale after {duration(worker.staleAfterS)} with no beat.
      </p>
      {entries.length > 0 && (
        <p className="mt-1 font-mono text-xs text-[#6e7681]">{entries.map(([k, v]) => `${k} ${v}`).join(" · ")}</p>
      )}
    </div>
  );
}

const EngineSettingsPanel = memo(function EngineSettingsPanel({ engine }: { engine: EngineSettingsInfo }) {
  const flag = (v: boolean | null, on = "on", off = "off") => (
    <Chip tone={v === null ? "grey" : v ? "green" : "amber"}>{v === null ? "unknown" : v ? on : off}</Chip>
  );
  return (
    <div className="rounded-lg border border-[#30363d] bg-[#161b22] p-4">
      <h2 className="mb-3 text-sm font-semibold text-[#e6edf3]">Engine settings (seq_settings)</h2>
      <div className="grid gap-x-6 gap-y-2 text-xs text-[#8b949e] sm:grid-cols-2">
        <p className="flex items-center gap-2">Global sending (send_enabled) {flag(engine.sendEnabled)}</p>
        <p className="flex items-center gap-2">Conversation bridge (conversation_bridge_enabled) {flag(engine.conversationBridgeEnabled)}</p>
        <p className="flex items-center gap-2">Daily cap per contact {engine.dailyCap ? Object.entries(engine.dailyCap).map(([k, v]) => `${k} ${v}`).join(", ") : "—"}</p>
        <p className="flex items-center gap-2">JobNimbus notes/tasks (jn_actions_enabled) {flag(engine.jnActionsEnabled)}</p>
        <p className="flex items-center gap-2">JN task runner (jn_task_runner_enabled) {flag(engine.jnTaskRunnerEnabled)}</p>
        <p>Bridge applies to rows deferred for: {engine.conversationBridgeReasons.length ? engine.conversationBridgeReasons.join(", ") : "—"}</p>
      </div>
      <div className="mt-3">
        <p className="mb-1 text-xs text-[#6e7681]">Bridge openers (seq_bridge_openers). The worker uses the one that is approved and active.</p>
        <div className="flex flex-wrap gap-2">
          {engine.bridgeOpeners.map((o) => {
            const isActive = o.key === engine.activeOpener;
            return (
              <span key={o.key} className={`rounded border px-2 py-1 text-[11px] ${isActive ? "border-[#238636] bg-[#0f2d1c] text-[#7ee2a8]" : "border-[#30363d] text-[#8b949e]"}`}>
                <b>{o.key}</b> · {o.channel} · approved {yn(o.approved)} · active {yn(o.active)}
                {o.note ? ` · ${o.note}` : ""}
                {isActive ? " · IN USE" : ""}
              </span>
            );
          })}
          {engine.bridgeOpeners.length === 0 && <span className="text-xs text-[#8b949e]">none</span>}
        </div>
      </div>
    </div>
  );
});

const OverviewTable = memo(function OverviewTable({ campaigns }: { campaigns: Campaign[] }) {
  const rows = campaigns.filter((c) => c.engine || c.sentToday !== null || c.sent7d !== null || !c.wired);
  return (
    <div className="mb-8 overflow-x-auto rounded-lg border border-[#30363d] bg-[#161b22]">
      <table className="w-full min-w-[960px] text-left text-xs">
        <thead className="border-b border-[#30363d] text-[#8b949e]">
          <tr>
            {["Campaign", "State", "Status", "Sent today", "Last 7d", "Due now", "Overdue >24h", "Next scheduled", "Problems 12w", "Normal exits 12w"].map((h) => (
              <th key={h} className="px-3 py-2 font-medium">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((c) => (
            <tr key={c.id} className="border-b border-[#21262d] last:border-0">
              <td className="px-3 py-2 font-medium text-[#e6edf3]">{c.name}{!c.wired ? " (not wired)" : ""}</td>
              <td className="px-3 py-2">
                {c.engine ? (
                  <span className="text-[#8b949e]">
                    <b className={c.engine.effective === "off" ? "text-[#f85149]" : c.engine.effective === "live" ? "text-[#3fb950]" : "text-[#d29922]"}>
                      {c.engine.effective.toUpperCase()}
                    </b>{" "}
                    · en {yn(c.engine.enabled)} · live {yn(c.engine.sendLive)} · {c.engine.liveGuard ?? "default"}
                  </span>
                ) : (
                  <span className="text-[#6e7681]">—</span>
                )}
              </td>
              <td className="px-3 py-2"><StatusPill status={c.status} label={pillLabelFor(c)} /></td>
              <td className="px-3 py-2 text-[#3fb950]">{dash(c.sentToday)}</td>
              <td className="px-3 py-2 text-[#3fb950]">{dash(c.sent7d)}</td>
              <td className={`px-3 py-2 ${c.dueNow ? "text-[#f0883e]" : "text-[#e6edf3]"}`}>{dash(c.dueNow)}</td>
              <td className={`px-3 py-2 ${c.overdue24h ? "text-[#f85149]" : "text-[#e6edf3]"}`}>{dash(c.overdue24h)}</td>
              <td className="px-3 py-2 text-[#e6edf3]">{nextLabel(c)}</td>
              <td className={`px-3 py-2 ${c.notSent12w ? "text-[#f0883e]" : "text-[#8b949e]"}`}>
                {c.shadowDecisions12w !== undefined
                  ? `— (${c.shadowDecisions12w} shadow decisions)`
                  : c.wired && c.sendsVisible
                    ? c.notSent12w
                    : "—"}
              </td>
              <td className="px-3 py-2 text-[#8b949e]">{c.breakdown ? c.breakdown.normalExits.total + c.breakdown.holds.total : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
});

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
  const { data, isLoading, isFetching, error, refetch } = useQuery<CampaignsResponse>({
    queryKey: ["campaigns"],
    queryFn: async () => {
      const response = await fetch("/api/campaigns", { cache: "no-store" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body.available) throw new Error(body.message || "Failed to load campaigns");
      return body;
    },
    // Always live: never serve cached data, re-read every minute and when the tab regains focus.
    // A failed read is expensive. Keep manual retry and the regular refresh instead.
    retry: false,
    staleTime: 0,
    gcTime: 0,
    refetchInterval: REFRESH_MS,
    refetchOnWindowFocus: true,
  });

  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const groups = data
    ? [...new Set(data.campaigns.map((c) => c.group))].sort(
        (a, b) => (GROUP_ORDER.indexOf(a) + 1 || 99) - (GROUP_ORDER.indexOf(b) + 1 || 99),
      )
    : [];
  const asOf = data
    ? new Date(data.generatedAt).toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit", second: "2-digit" })
    : null;
  const ageS = data ? Math.max(0, Math.round((nowMs - Date.parse(data.generatedAt)) / 1000)) : null;

  return (
    <div>
      <div className="mb-8">
        <h1 className="mb-2 text-2xl font-bold text-[#e6edf3]">Campaigns</h1>
        <p className="max-w-3xl text-[#8b949e]">
          Every outbound campaign, running or not, read live from Supabase. Green bars are real sends to homeowners and orange bars
          are real problems (failures and skips we do not recognise). Rows the engine ends on purpose (replies, status changes,
          completed sequences, holds) and rows whose step is switched off are counted in the text, not the bars. Weeks start Monday,
          times are Central.
        </p>
        {data && (
          <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#6e7681]">
            <span>
              Data as of <b className="text-[#8b949e]">{asOf} CT</b>
              {ageS !== null ? ` (${ageS}s ago)` : ""}
            </span>
            <span>· refreshes every {REFRESH_MS / 1000}s · read-only</span>
            <button
              type="button"
              onClick={() => refetch()}
              className="inline-flex items-center gap-1 rounded border border-[#30363d] px-2 py-0.5 text-[#8b949e] hover:text-[#e6edf3]"
            >
              <RefreshCw className={`h-3 w-3 ${isFetching ? "animate-spin" : ""}`} /> Refresh now
            </button>
          </p>
        )}
      </div>

      {isLoading && <Loading />}
      {error && <ApiErrorState title="Campaigns unavailable" message={error.message} onRetry={() => refetch()} />}

      {data && (
        <>
          <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-6">
            {STATUS_ORDER.map((s) => (
              <div key={s} className="rounded-lg border border-[#30363d] bg-[#161b22] p-4">
                <p className="mb-1 flex items-center gap-1 text-xs text-[#8b949e]">
                  {STATUS_STYLE[s].label}
                  <StatusInfo label={STATUS_STYLE[s].label} description={STATUS_DESCRIPTIONS[s]} />
                </p>
                <p className={`text-2xl font-bold ${STATUS_STYLE[s].text}`}>{data.summary[s] ?? 0}</p>
              </div>
            ))}
          </div>

          <div className="-mt-3 mb-6 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-[#6e7681]">
            <span>What the pills mean (hover or tap ⓘ):</span>
            {STATUS_ORDER.map((s) => (
              <StatusPill key={s} status={s} />
            ))}
            <StatusPill status="paused" label="Off" />
            <StatusPill status="unknown" label="Not wired" />
            <StatusPill status="paused" label="Not a campaign" />
          </div>

          <h2 className="mb-3 text-lg font-semibold text-[#e6edf3]">Worker health</h2>
          <div className="mb-6 grid gap-3 lg:grid-cols-2 2xl:grid-cols-4">
            {data.workers.map((w) => (
              <WorkerCard key={w.service} worker={w} nowMs={nowMs} />
            ))}
          </div>

          <div className="mb-8">
            <EngineSettingsPanel engine={data.engine} />
          </div>

          <h2 className="mb-3 text-lg font-semibold text-[#e6edf3]">At a glance</h2>
          <OverviewTable campaigns={data.campaigns} />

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
              <li><b>Off / Paused</b>: its enabled flag is false (checked first, even if send_live is true), all steps off, or (for sources with no on/off flag) no real send in 45+ days.</li>
              <li><b>Broken</b>: its worker heartbeat is stale; or its send flag is live and rows are queued past their send time; or only failures in the last 14 days. Rows skipped because their step is off, and normal exits, never count as broken.</li>
              <li><b>Live, idle</b>: send flag is live but nothing is due and nothing sent recently.</li>
              <li><b>Shadow</b>: switched on in dry-run (send_live / send_enabled off, or the worker is not in live mode).</li>
              <li><b>Live</b>: at least one real send in the last 14 days.</li>
              <li><b>Unknown</b>: sends are not visible to us (unwired sources), or a 14–45 day quiet spell.</li>
            </ul>
            <p className="mt-2">
              <b>Normal exits</b> are rows the engine ended on purpose: exit:* (reply, status changed, completed, live status, claim number filled),
              superseded and restarted rows, customer-replied suppression and stale pre-go-live rows. <b>Real problems</b> are failures and any skip
              reason not on that list. Held rows are held or cancelled by hand. Test jobs are excluded the way the engine excludes them
              (seq_job_exclusions and each campaign&apos;s excluded_job_jnids).
            </p>
            <p className="mt-2">Not shown: manual Jack-approved Estimate Sent batches (logged on the bot box, not in Supabase), direct mail, Google Ads/LSA.</p>
          </section>
        </>
      )}
    </div>
  );
}
