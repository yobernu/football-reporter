-- Upgrade V1's blanket "review everything" policy defaults to the graded Phase 7 defaults.
--
-- V1 seeded every category with automatic_publish_enabled = false and requires_manual_review =
-- true, which made an automated newsroom that could not publish anything. The seed only inserts
-- (ON CONFLICT DO NOTHING), so an existing install would keep those values forever and see no
-- change from this release.
--
-- Only rows that still hold the exact V1 defaults are touched. An operator who has already tuned
-- a category has made a deliberate editorial decision, and a deploy must not quietly reverse it.

UPDATE editorial_policies SET
  minimum_evidence_level = 'strong',
  minimum_importance_score = 60.00,
  max_publishes_per_hour = 6,
  automatic_publish_enabled = true,
  requires_manual_review = false
WHERE category IN ('breaking-news', 'injuries-and-suspensions')
  AND automatic_publish_enabled = false
  AND requires_manual_review = true
  AND minimum_evidence_level = 'strong';--> statement-breakpoint

UPDATE editorial_policies SET
  minimum_importance_score = 50.00,
  max_publishes_per_hour = 8,
  automatic_publish_enabled = true,
  requires_manual_review = false
WHERE category = 'club-news'
  AND automatic_publish_enabled = false
  AND requires_manual_review = true
  AND minimum_evidence_level = 'strong';--> statement-breakpoint

UPDATE editorial_policies SET
  minimum_importance_score = 55.00,
  max_publishes_per_hour = 6,
  automatic_publish_enabled = true,
  requires_manual_review = false
WHERE category = 'player-news'
  AND automatic_publish_enabled = false
  AND requires_manual_review = true
  AND minimum_evidence_level = 'strong';--> statement-breakpoint

UPDATE editorial_policies SET
  minimum_importance_score = 45.00,
  max_publishes_per_hour = 10,
  automatic_publish_enabled = true,
  requires_manual_review = false
WHERE category IN ('match-reports', 'match-previews')
  AND automatic_publish_enabled = false
  AND requires_manual_review = true
  AND minimum_evidence_level = 'strong';--> statement-breakpoint

-- Transfers may automate, but only on an official announcement. No rumour, however widely
-- repeated, becomes an automatic article (BR-002). V1 seeded this category with
-- minimum_evidence_level = 'official' already, so that is what an untouched row looks like here.
UPDATE editorial_policies SET
  minimum_importance_score = 60.00,
  max_publishes_per_hour = 4,
  automatic_publish_enabled = true,
  requires_manual_review = false
WHERE category = 'transfers'
  AND automatic_publish_enabled = false
  AND requires_manual_review = true
  AND minimum_evidence_level = 'official';
