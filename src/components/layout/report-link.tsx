"use client";

import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, type ComponentProps } from "react";
import { prepareReports } from "@/lib/navigation-data";

export function ReportLink({ href, ...props }: ComponentProps<typeof Link> & { href: string }) {
  const client = useQueryClient();
  const timer = useRef<number | undefined>(undefined);
  const cancel = () => window.clearTimeout(timer.current);
  useEffect(() => cancel, []);
  function prepare() {
    cancel();
    if (location.pathname !== href) prepareReports(client, href);
  }
  return <Link {...props} href={href} prefetch={true}
    onMouseEnter={() => { cancel(); timer.current = window.setTimeout(prepare, 65); }}
    onMouseLeave={cancel} onFocus={prepare} onPointerDown={prepare} />;
}
