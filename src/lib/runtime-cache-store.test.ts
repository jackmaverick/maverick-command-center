import { describe, expect, it } from "vitest";
import { createRuntimeLastGoodStore } from "./runtime-cache-store";

describe("runtime cache store", () => {
  it("round-trips a payload through the Vercel runtime cache client", async () => {
    const store = createRuntimeLastGoodStore();
    const entry = { value: { n: 1, label: "Liz" }, fetchedAt: "2026-12-14T16:23:00.000Z" };
    await store.set("runtime-round-trip", entry, 60);
    expect(await store.get("runtime-round-trip")).toEqual(entry);
    await store.delete("runtime-round-trip");
    expect(await store.get("runtime-round-trip")).toBeUndefined();
  });
});
