ALTER TABLE "sources" ADD COLUMN "publisher_key" text;--> statement-breakpoint
ALTER TABLE "ai_runs" ADD COLUMN "input_tokens" integer;--> statement-breakpoint
ALTER TABLE "ai_runs" ADD COLUMN "output_tokens" integer;--> statement-breakpoint
ALTER TABLE "ai_runs" ADD COLUMN "estimated_cost_usd" numeric(10, 6);--> statement-breakpoint
ALTER TABLE "ai_runs" ADD COLUMN "latency_ms" integer;--> statement-breakpoint
ALTER TABLE "editorial_policies" ADD COLUMN "minimum_importance_score" numeric(5, 2) DEFAULT '50.00' NOT NULL;--> statement-breakpoint
ALTER TABLE "editorial_policies" ADD COLUMN "max_publishes_per_hour" integer;--> statement-breakpoint
CREATE INDEX "sources_publisher_idx" ON "sources" USING btree ("publisher_key");--> statement-breakpoint
CREATE INDEX "ai_runs_started_idx" ON "ai_runs" USING btree ("started_at");