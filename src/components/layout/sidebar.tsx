"use client";

import { ReportLink } from "./report-link";
import { usePathname } from "next/navigation";
import { useState, useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { prepareReports } from "@/lib/navigation-data";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  isNavigationTabActive,
  navigationGroups,
} from "@/components/layout/navigation";

export function Sidebar() {
  const pathname = usePathname();
  const activeGroup = navigationGroups.find((group) =>
    group.tabs.some((tab) => isNavigationTabActive(pathname, tab.href))
  );
  const [expandedGroup, setExpandedGroup] = useState<string | null>(null);

  const client = useQueryClient();

  // Start the slow default reads when a section is explicitly opened.
  // One destination at a time. Stop on navigation, collapse or a hidden tab.
  useEffect(() => {
    const group = navigationGroups.find(g => g.label === expandedGroup);
    if (!group || group === activeGroup || !window.matchMedia("(min-width: 1024px)").matches) return;
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (connection?.saveData) return;
    const targets = ["/", "/metrics", "/sales", "/leads", "/pipeline", "/lead-sources", "/meta-ads"];
    let cancelled = false;
    async function prepare() {
      for (const href of targets) {
        if (cancelled || document.hidden || client.isFetching()) return;
        if (href !== pathname && group?.tabs.some(tab => tab.href === href)) {
          await prepareReports(client, href);
        }
      }
    }
    const timer = window.setTimeout(prepare, 150);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [client, expandedGroup, pathname, activeGroup]);

  return (
    <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-[#0d1117] border-r border-[#30363d]">
      {/* Logo */}
      <div className="flex items-center h-16 px-6 border-b border-[#30363d]">
        <h1 className="text-lg font-bold text-[#e6edf3]">
          MAVERICK
          <span className="block text-xs font-normal text-[#8b949e]">
            Command Center
          </span>
        </h1>
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto py-4 px-3">
        <ul className="space-y-1">
          {navigationGroups.map((group) => {
            const isActiveGroup = activeGroup?.label === group.label;
            const isExpanded =
              expandedGroup === group.label ||
              (isActiveGroup &&
                expandedGroup !== `collapsed:${group.label}`);

            return (
              <li key={group.label}>
                <button
                  type="button"
                  aria-expanded={isExpanded}
                  onClick={() =>
                    setExpandedGroup(
                      isExpanded ? `collapsed:${group.label}` : group.label
                    )
                  }
                  className={cn(
                    "flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-sm font-medium transition-colors",
                    isActiveGroup
                      ? "bg-[#21262d] text-[#e6edf3]"
                      : "text-[#8b949e] hover:bg-[#21262d] hover:text-[#e6edf3]"
                  )}
                >
                  <group.icon className="h-4 w-4 shrink-0" />
                  <span className="flex-1">{group.label}</span>
                  <ChevronDown
                    className={cn(
                      "h-3.5 w-3.5 transition-transform",
                      isExpanded && "rotate-180"
                    )}
                  />
                </button>
                {isExpanded && (
                  <ul className="mt-1 space-y-0.5 border-l border-[#30363d] py-1 pl-3 ml-5">
                    {group.tabs.map((tab) => {
                      const isActive = isNavigationTabActive(pathname, tab.href);
                      return (
                        <li key={tab.href}>
                          <ReportLink
                            href={tab.href}
                            className={cn(
                              "block rounded-md px-3 py-1.5 text-xs transition-colors",
                              isActive
                                ? "bg-[#58a6ff]/10 text-[#58a6ff]"
                                : "text-[#8b949e] hover:bg-[#21262d] hover:text-[#e6edf3]"
                            )}
                          >
                            {tab.label}
                          </ReportLink>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      </nav>

      {/* Status bar */}
      <div className="px-4 py-3 border-t border-[#30363d] text-xs text-[#8b949e]">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-green-500" />
          DB: Connected
        </div>
      </div>
    </aside>
  );
}
