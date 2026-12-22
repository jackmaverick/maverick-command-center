import { it, expect } from "vitest";
import { callPeriod } from "./call-activity";
import { addDays } from "@/lib/inbound-sales-weekly";

const today = "2026-12-22";
const days = Array.from({length: 9}, (_, i) => ({
  day: addDays(today, i - 8), inbound_answered: 3, outbound: i === 8 ? 0 : 10,
  answered: i === 8 ? 0 : 4, outbound_conversations: 1, calls: i === 8 ? 3 : 13, unique_customers: 3,
}));
it("keeps inbound-only days and distinguishes answers from conversations", () => {
  expect(callPeriod(days,today,false,false)).toMatchObject({inbound:3, outbound:0, rate:null});
  expect(callPeriod(days,today,false,true)).toMatchObject({answers:4, conversations:1, rate:40});
});
it("pools attempts and compares Monday through today to a complete prior week", () => {
  expect(callPeriod(days,today,true,false)).toMatchObject({inbound:6, outbound:10, rate:40});
  expect(callPeriod(days,today,true,true)).toMatchObject({inbound:21, outbound:70, rate:40});
  expect(callPeriod(days.slice(1),today,true,true)).toBeNull();
});
