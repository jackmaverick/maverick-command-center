"use client";

import { usePathname } from "next/navigation";
import { Header } from "./header";
import { Sidebar } from "./sidebar";

export function LayoutShell({ children }: { children: React.ReactNode }) {
  if (usePathname() === "/login") return <>{children}</>;
  return <><Sidebar /><Header /><main className="lg:pl-64 pt-0"><div className="p-4 lg:p-6">{children}</div></main></>;
}
