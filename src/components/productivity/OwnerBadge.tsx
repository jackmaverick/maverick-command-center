"use client";

import { Bot, User } from "lucide-react";
import { cn } from "@/lib/utils";
import type { OwnerType } from "@/lib/productivity/types";

export function OwnerBadge({
  ownerType,
  ownerKey,
  className,
}: {
  ownerType: OwnerType;
  ownerKey: string;
  className?: string;
}) {
  const isBot = ownerType === "bot";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide",
        isBot
          ? "border-[#a371f7]/40 bg-[#a371f7]/10 text-[#a371f7]"
          : "border-[#58a6ff]/40 bg-[#58a6ff]/10 text-[#58a6ff]",
        className,
      )}
      title={isBot ? `Bot · ${ownerKey}` : `Human · ${ownerKey}`}
    >
      {isBot ? <Bot className="size-3" /> : <User className="size-3" />}
      {ownerKey}
    </span>
  );
}
