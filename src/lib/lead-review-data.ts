import { queryReadOnly } from "./db";
import { addDays, weekStartOf } from "./inbound-sales-weekly";
import { review, type Lead, type Intake } from "./lead-review";

// Return aggregate counts only for historical cohorts. No contact data leaves Postgres.
const cohortSql = `
WITH cohort AS MATERIALIZED (
 SELECT l.job_jnid,l.primary_contact_jnid,l.created_ct,l.created_at,l.sold_now,
 coalesce(nullif(trim(l.source_name),''),'Unrecorded') as source,
 case when l.record_type_name in ('Retail','Insurance','Repairs') then l.record_type_name else 'Other' end as kind,
 a.is_booked, s.intake_at, s.response_at, s.response_min, s.is_estimated,
 s.intake_at at time zone 'America/Chicago' as local_time
 FROM metrics.v_csr_clean_leads l
 left join metrics.v_csr_speed_to_appt a using(job_jnid)
 left join metrics.v_csr_speed_to_lead s using(job_jnid)
 where l.created_ct between $1::date and $2::date
), texts AS MATERIALIZED (
 select contact_jnid,job_jnid,sent_at from sms_messages
 where deleted_at is null and direction='incoming' and sent_at >= (select min(response_at) from cohort)
), replies AS (
 select c.job_jnid from cohort c join texts t on t.job_jnid=c.job_jnid
 where t.sent_at>c.response_at and t.sent_at<=c.response_at+interval '7 days'
 union
 select c.job_jnid from cohort c join texts t on t.job_jnid is null and t.contact_jnid=c.primary_contact_jnid
 where t.sent_at>c.response_at and t.sent_at<=c.response_at+interval '7 days'
)
select created_ct::text as day, source,kind,is_booked as booked,sold_now as sold,
 intake_at is not null as covered,coalesce(is_estimated,false) as estimated,response_min::float8 as minutes,
 (extract(isodow from local_time)<=5 and local_time::time >= time '08:00' and local_time::time < time '18:00') as business,
 response_at is not null and response_at>intake_at as eligible,
 r.job_jnid is not null as replied
from cohort c left join replies r using(job_jnid)`;

const queueSql = `
with active as materialized (
 select j.jnid,j.number,j.status_name,j.record_type_name,j.primary_contact_jnid,j.jn_date_created
 from jobs j where j.is_active and not j.is_archived and j.deleted_at is null
 and j.status_name in ('Lead','New Lead','Contacting','Appt Prep')
), messages as materialized (
 select m.*,right(regexp_replace(case when direction='incoming' then from_number else to_numbers::text end,'[^0-9]','','g'),10) as phone
 from (select job_jnid,contact_jnid,sent_at,direction,from_number,to_numbers from sms_messages
 where deleted_at is null and status in ('received','delivered','sent') and sent_at>now()-interval '14 days') m
)
select j.jnid as id,j.number::text,j.status_name as stage,j.record_type_name as kind,
 (select min((coalesce(t.end_date,t.start_date) at time zone (case when t.all_day then 'UTC' else 'America/Chicago' end))::date)::text from tasks t
 where t.job_jnid=j.jnid and t.is_active and not t.is_completed and not t.is_archived and t.deleted_at is null
 and t.task_type ilike '%task%' and coalesce(t.end_date,t.start_date) < ($1::date+1) at time zone 'America/Chicago') as due,
 exists(select 1 from messages m where m.direction='incoming'
 and (m.job_jnid=j.jnid or (m.job_jnid is null and m.contact_jnid=j.primary_contact_jnid))
 and m.sent_at>=to_timestamp(j.jn_date_created) - interval '7 days'
 and not exists(select 1 from messages o where o.direction='outgoing' and o.phone=m.phone and o.sent_at>m.sent_at)) as text_review,
 s.intake_at is not null and s.response_at is null as waiting,
 floor(extract(epoch from (now()-s.intake_at))/60)::int as age
from active j left join metrics.v_csr_speed_to_lead s on s.job_jnid=j.jnid
order by waiting desc,text_review desc,due nulls last,j.number desc`;

export async function loadReview(today: string) {
  const monday = weekStartOf(today);
  const start = [today.slice(0, 4) + "-01-01", addDays(monday, -84)].sort()[0];
  const [rows, queue] = await Promise.all([
    queryReadOnly<Lead>(cohortSql, [start, today]),
    queryReadOnly<Intake>(queueSql, [today]),
  ]);
  return { ...review(rows, today), queue, speedStart: addDays(monday, -140) };
}
