import { NextRequest, NextResponse } from "next/server";
import {
  createItemBodySchema,
  listItemsQuerySchema,
  zodErrorMessage,
} from "@/lib/productivity/schema";
import { createItem, listItems } from "@/lib/productivity/queries";
import { UI_WRITE_ACTOR } from "@/lib/productivity/types";
import { requireUiWriteAccess } from "@/lib/productivity/write-auth";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

const noStore = { "Cache-Control": "private, no-store" };

export async function GET(request: NextRequest) {
  try {
    const raw = Object.fromEntries(request.nextUrl.searchParams.entries());
    const parsed = listItemsQuerySchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: zodErrorMessage(parsed.error) },
        { status: 400, headers: noStore },
      );
    }

    const q = parsed.data;
    const { items, meta } = await listItems({
      horizon: q.horizon,
      period_start: q.period_start,
      owner_key: q.owner_key,
      owner_type: q.owner_type,
      status: q.status,
      priority: q.priority,
      section: q.section,
      include_completed: q.include_completed === true,
      from: q.from,
      to: q.to,
    });

    return NextResponse.json({ items, meta }, { headers: noStore });
  } catch (error) {
    console.error("[api/productivity/items] GET", error);
    return NextResponse.json(
      { error: "Failed to list productivity items" },
      { status: 500, headers: noStore },
    );
  }
}

export async function POST(request: NextRequest) {
  const denied = requireUiWriteAccess(request);
  if (denied) {
    denied.headers.set("Cache-Control", "private, no-store");
    return denied;
  }

  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON body" },
        { status: 400, headers: noStore },
      );
    }

    const parsed = createItemBodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: zodErrorMessage(parsed.error) },
        { status: 400, headers: noStore },
      );
    }

    const item = await createItem(parsed.data, UI_WRITE_ACTOR);
    return NextResponse.json({ item }, { status: 201, headers: noStore });
  } catch (error) {
    console.error("[api/productivity/items] POST", error);
    const message = error instanceof Error ? error.message : "";
    if (/unique|duplicate|team_task_items_owner_focus_rank/i.test(message)) {
      return NextResponse.json(
        { error: "Conflict creating item" },
        { status: 409, headers: noStore },
      );
    }
    if (/violates check constraint|owner_key/i.test(message)) {
      return NextResponse.json(
        { error: "Invalid item fields" },
        { status: 400, headers: noStore },
      );
    }
    return NextResponse.json(
      { error: "Failed to create productivity item" },
      { status: 500, headers: noStore },
    );
  }
}
