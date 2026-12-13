// Test fixture: rows shaped like metrics.v_csr_weekly_kpis / v_csr_calls_weekly / csr_weekly_coaching.
// Last week and this week use the verified numbers in CSR_VIEWS_CONTRACT.md (queried Dec 13, 2026); older weeks are synthetic.
import { addDays } from "./inbound-sales-weekly";

const LAST = "2026-11-30";
const THIS = "2026-12-07";

const base = (week: string, current: boolean) => ({ week_start: week, week_end: addDays(week, 6), is_current_week: current });

const older = (i: number) => ({
  ...base(addDays("2026-08-17", i * 7), false),
  inbound_leads: 20, bookings_total: 0, bookings_inspections: 0, bookings_sales_appts: 0, bookings_all_creators: 8, bookings_all_inspections: 7,
  bookings_all_sales_appts: 1, cohort_leads_booked_by_csr: 0, csr_booked_rate_pct: "0.0", cohort_leads_booked: 9, booked_rate_pct: "45.0", appts_due: 10,
  appts_held: 8, appt_held_rate_pct: "80.0", held_jobs_first_time: 6, held_cohort_sold: 2, close_ratio_pct: "33.3", sold_jobs: 5, avg_signed_sale_ticket: "10000",
  sold_jobs_with_amount: 5, canceled_sold_jobs: 0, canceled_sold_rate_pct: "0.0", speed_to_lead_median_min: "10.0", speed_to_lead_covered_leads: 10,
  speed_to_lead_responded_leads: 9, speed_to_lead_coverage_pct: "50.0", speed_to_lead_within_15_pct: "60.0",
});

// 15 older weeks (Aug 17 – Nov 23) + last week + this week = 17 rows, newest first like "order by week_start desc" would not matter: the parser sorts.
export const kpiRows = [
  ...Array.from({ length: 15 }, (_, i) => older(i)),
  {
    ...base(LAST, false),
    inbound_leads: 18, bookings_total: 9, bookings_inspections: 9, bookings_sales_appts: 0, bookings_all_creators: 11, bookings_all_inspections: 11,
    bookings_all_sales_appts: 0, cohort_leads_booked_by_csr: 10, csr_booked_rate_pct: "55.6", cohort_leads_booked: 12, booked_rate_pct: "66.7",
    appts_due: 14, appts_held: 11, appt_held_rate_pct: "78.6", held_jobs_first_time: 9, held_cohort_sold: 2, close_ratio_pct: "22.2", sold_jobs: 6,
    avg_signed_sale_ticket: "9847", sold_jobs_with_amount: 6, canceled_sold_jobs: 0, canceled_sold_rate_pct: "0.0", speed_to_lead_median_min: "59.0",
    speed_to_lead_covered_leads: 12, speed_to_lead_responded_leads: 11, speed_to_lead_coverage_pct: "66.7", speed_to_lead_within_15_pct: "45.5",
  },
  {
    ...base(THIS, true),
    inbound_leads: 15, bookings_total: 6, bookings_inspections: 6, bookings_sales_appts: 0, bookings_all_creators: 9, bookings_all_inspections: 9,
    bookings_all_sales_appts: 0, cohort_leads_booked_by_csr: 4, csr_booked_rate_pct: "26.7", cohort_leads_booked: 7, booked_rate_pct: "46.7",
    appts_due: 8, appts_held: 6, appt_held_rate_pct: "75.0", held_jobs_first_time: 6, held_cohort_sold: 2, close_ratio_pct: "33.3", sold_jobs: 6,
    avg_signed_sale_ticket: "4870", sold_jobs_with_amount: 5, canceled_sold_jobs: 0, canceled_sold_rate_pct: "0.0", speed_to_lead_median_min: "0.0",
    speed_to_lead_covered_leads: 10, speed_to_lead_responded_leads: 9, speed_to_lead_coverage_pct: "66.7", speed_to_lead_within_15_pct: "66.7",
  },
];

export const callRows = [
  { week_start: "2026-11-16", is_current_week: false, total_calls: 1, outbound_calls_made: 1, outbound_calls_connected: 0, outbound_calls_with_conversation: 0, inbound_calls_answered: 0, unique_customers: 1, excluded_internal_or_vendor_calls: 0 },
  { week_start: "2026-11-23", is_current_week: false, total_calls: 0, outbound_calls_made: 0, outbound_calls_connected: 0, outbound_calls_with_conversation: 0, inbound_calls_answered: 0, unique_customers: 0, excluded_internal_or_vendor_calls: 0 },
  { week_start: LAST, is_current_week: false, total_calls: 128, outbound_calls_made: 103, outbound_calls_connected: 29, outbound_calls_with_conversation: 27, inbound_calls_answered: 25, unique_customers: 110, excluded_internal_or_vendor_calls: 46 },
  { week_start: THIS, is_current_week: true, total_calls: 72, outbound_calls_made: 45, outbound_calls_connected: 24, outbound_calls_with_conversation: 21, inbound_calls_answered: 27, unique_customers: 48, excluded_internal_or_vendor_calls: 43 },
];

export const coachingRow = {
  week_start: THIS, csr_name: "Liz Zick", calls_reviewed: 20,
  went_well: ["Clear intro and reason for call on estimate follow-ups", "Warm tone with Dana at 123 Oak St"],
  to_improve: ["Ask for the appointment before ending connected calls", "Call 913-555-0100 or dana@example.com back sooner"],
  summary: "A strong week on tone. Next: close the loop on every connected call.", updated_by: "Sales Metrics Manager", updated_at_ct: "2026-12-13T09:15:00",
};
