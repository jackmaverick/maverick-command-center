import { NextRequest, NextResponse } from "next/server";
import {
  patchItemBodySchema,
  uuidSchema,
  zodErrorMessage,
} from "@/lib/productivity/schema";
import { patchItem } from "@/lib/productivity/queries";
import { UI_WRITE_ACTOR } from "@/lib/productivity/types";
import { requireUiWriteAccess } from "@/lib/productivity/write-auth";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

const noStore = { "Cache-Control": "private, no-store" };

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: NextRequest, context: RouteContext) {
  const denied = requireUiWriteAccess(request);
  if (denied) {
    denied.headers.set("Cache-Control", "private, no-store");
    return denied;
  }

  try {
    const { id: rawId } = await context.params;
    const idParsed = uuidSchema.safeParse(rawId);
    if (!idParsed.success) {
      return NextResponse.json(
        { error: "Invalid item id" },
        { status: 400, headers: noStore },
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON body" },
        { status: 400, headers: noStore },
      );
    }

    const parsed = patchItemBodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: zodErrorMessage(parsed.error) },
        { status: 400, headers: noStore },
      );
    }

    const result = await patchItem(idParsed.data, parsed.data, UI_WRITE_ACTOR);

    if ("notFound" in result && result.notFound) {
      return NextResponse.json(
        { error: "Item not found" },
        { status: 404, headers: noStore },
      );
    }

    if ("conflict" in result && result.conflict) {
      return NextResponse.json(
        {
          error: "Version conflict",
          item: result.current,
        },
        { status: 409, headers: noStore },
      );
    }

    if (result.ok) {
      return NextResponse.json({ item: result.item }, { headers: noStore });
    }

    return NextResponse.json(
      { error: "Failed to update productivity item" },
      { status: 500, headers: noStore },
    );
  } catch (error) {
    console.error("[api/productivity/items/:id] PATCH", error);
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      (error as { code?: string }).code === "VALIDATION"
    ) {
      return NextResponse.json(
        { error: error instanceof Error ? error.message : "Invalid item fields" },
        { status: 400, headers: noStore },
      );
    }
    const message = error instanceof Error ? error.message : "";
    if (/unique|duplicate|team_task_items_owner_focus_rank/i.test(message)) {
      return NextResponse.json(
        { error: "Conflict updating item" },
        { status: 409, headers: noStore },
      );
    }
    if (/violates check constraint/i.test(message)) {
      return NextResponse.json(
        { error: "Invalid item fields" },
        { status: 400, headers: noStore },
      );
    }
    return NextResponse.json(
      { error: "Failed to update productivity item" },
      { status: 500, headers: noStore },
    );
  }
}
