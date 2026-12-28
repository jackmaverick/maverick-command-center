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
  expect(callPeriod(days,today,true,false)).toMatchObject({inbound:6, outbound:10, rate:40, daysWorked: 2});
  expect(callPeriod(days,today,true,true)).toMatchObject({inbound:21, outbound:70, rate:40, daysWorked: 5});
  expect(callPeriod(days.slice(1),today,true,true)).toBeNull();
});
it("excludes weekends and office closures from daysWorked and sums new vs existing calls", () => {
  const dec21Week = [
    { day: "2026-12-21", inbound_answered: 5, outbound: 21, answered: 8, outbound_conversations: 6, calls: 26, unique_customers: 23, new_lead_calls: 21, existing_customer_calls: 5, is_weekend: false, is_closed: false, is_workday: true },
    { day: "2026-12-22", inbound_answered: 6, outbound: 9, answered: 4, outbound_conversations: 7, calls: 15, unique_customers: 12, new_lead_calls: 11, existing_customer_calls: 4, is_weekend: false, is_closed: false, is_workday: true },
    { day: "2026-12-23", inbound_answered: 4, outbound: 46, answered: 10, outbound_conversations: 7, calls: 50, unique_customers: 47, new_lead_calls: 47, existing_customer_calls: 3, is_weekend: false, is_closed: true, closure_label: "Christmas Office Closure", is_workday: false },
    { day: "2026-12-24", inbound_answered: 0, outbound: 0, answered: 0, outbound_conversations: 0, calls: 0, unique_customers: 0, new_lead_calls: 0, existing_customer_calls: 0, is_weekend: false, is_closed: true, closure_label: "Christmas Eve Closure", is_workday: false },
    { day: "2026-12-25", inbound_answered: 0, outbound: 0, answered: 0, outbound_conversations: 0, calls: 0, unique_customers: 0, new_lead_calls: 0, existing_customer_calls: 0, is_weekend: false, is_closed: true, closure_label: "Christmas Day", is_workday: false },
    { day: "2026-12-26", inbound_answered: 0, outbound: 0, answered: 0, outbound_conversations: 0, calls: 0, unique_customers: 0, new_lead_calls: 0, existing_customer_calls: 0, is_weekend: true, is_closed: true, closure_label: "Christmas Closure", is_workday: false },
    { day: "2026-12-27", inbound_answered: 0, outbound: 0, answered: 0, outbound_conversations: 0, calls: 0, unique_customers: 0, new_lead_calls: 0, existing_customer_calls: 0, is_weekend: true, is_closed: true, closure_label: "Christmas Closure", is_workday: false },
    { day: "2026-12-28", inbound_answered: 8, outbound: 5, answered: 3, outbound_conversations: 3, calls: 13, unique_customers: 11, new_lead_calls: 9, existing_customer_calls: 4, is_weekend: false, is_closed: false, is_workday: true },
  ];
  const lastWeek = callPeriod(dec21Week, "2026-12-28", true, true);
  expect(lastWeek).toMatchObject({
    daysWorked: 2,
    outbound: 76,
    outboundPerWorkday: 38,
    newLeadCalls: 79,
    existingCustomerCalls: 12,
  });
  const thisWeek = callPeriod(dec21Week, "2026-12-28", true, false);
  expect(thisWeek).toMatchObject({
    daysWorked: 1,
    outbound: 5,
    outboundPerWorkday: 5,
    newLeadCalls: 9,
    existingCustomerCalls: 4,
  });
});
