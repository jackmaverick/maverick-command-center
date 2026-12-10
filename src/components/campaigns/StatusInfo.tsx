"use client";

import { useRef, useState } from "react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

/**
 * Small ⓘ button that explains a status. Opens on hover, keyboard focus (Escape closes) and tap.
 * Radix tooltips ignore touch and close on click, so pointer/click are handled here.
 */
export function StatusInfo({ label, description }: { label: string; description: string }) {
  const [open, setOpen] = useState(false);
  const lastPointer = useRef<string>("keyboard");
  return (
    <TooltipProvider delayDuration={100}>
      <Tooltip open={open} onOpenChange={setOpen}>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={`What "${label}" means`}
            onPointerDown={(e) => {
              lastPointer.current = e.pointerType;
              e.preventDefault();
            }}
            onKeyDown={() => {
              lastPointer.current = "keyboard";
            }}
            onClick={(e) => {
              e.preventDefault();
              setOpen((o) => (lastPointer.current === "mouse" ? true : !o));
            }}
            className="inline-flex h-4 w-4 shrink-0 cursor-help items-center justify-center rounded-full text-[11px] font-bold leading-none text-[#6e7681] hover:text-[#e6edf3] focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#58a6ff]"
          >
            ⓘ
          </button>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={4} className="max-w-xs border border-[#30363d] bg-[#21262d] text-left [&_svg]:bg-[#21262d] [&_svg]:fill-[#21262d]">
          <p className="text-xs text-[#e6edf3]">
            <b>{label}:</b> {description}
          </p>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
