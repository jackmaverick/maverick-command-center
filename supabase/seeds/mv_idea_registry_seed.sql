-- Idempotent seed: Marketing Manager MV### idea registry (Owners Meeting Day 1).
-- Safe to re-run: INSERT ... ON CONFLICT (idea_id) DO NOTHING.
--
-- Intentionally left open for registration once approved:
--   MV005 — ReferPro Holiday
--   MV006 — Lettr Labs Christmas Cards (#641168)
-- Do not invent those IDs here; Marketing Manager registers them after approval.

BEGIN;

INSERT INTO marketing.idea_registry (
  idea_id,
  idea_name,
  owner,
  channels,
  status,
  target_urls,
  notes
)
VALUES
  (
    'MV001',
    'Gingerbread Holiday Social',
    'marketing-manager',
    ARRAY['instagram', 'facebook']::text[],
    'draft',
    '{}'::text[],
    '3 gingerbread slides. Postiz social channels pending link as of 2026-12-23.'
  ),
  (
    'MV002',
    'KC Property Manager & Commercial Outbound',
    'marketing-manager',
    ARRAY['outbound_phone', 'direct_mail']::text[],
    'draft',
    '{}'::text[],
    'Pre-CRM sheet segment: 477 KC Property Managers / Commercial / HOA rows.'
  ),
  (
    'MV003',
    'KC Insurance Agent Outbound',
    'marketing-manager',
    ARRAY['outbound_phone', 'direct_mail']::text[],
    'draft',
    '{}'::text[],
    'Pre-CRM sheet segment: 851 KC Insurance Agent rows.'
  ),
  (
    'MV004',
    'GSC Page-2 Quick Wins',
    'marketing-manager',
    ARRAY['seo', 'gbp']::text[],
    'draft',
    ARRAY['/locations/kansas-city-mo/roof-inspections']::text[],
    'See gsc-page2-quick-wins-2026-12-23.md. Lead target: roof inspection.'
  )
ON CONFLICT (idea_id) DO NOTHING;

COMMIT;
