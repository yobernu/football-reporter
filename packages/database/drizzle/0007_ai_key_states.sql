CREATE TABLE "ai_key_states" (
	"key_hash" text PRIMARY KEY NOT NULL,
	"provider" text NOT NULL,
	"label" text NOT NULL,
	"fingerprint" text NOT NULL,
	"status" text DEFAULT 'available' NOT NULL,
	"cooldown_until" timestamp with time zone,
	"reason" text,
	"success_count" integer DEFAULT 0 NOT NULL,
	"failure_count" integer DEFAULT 0 NOT NULL,
	"last_used_at" timestamp with time zone,
	"last_error_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "ai_key_states_provider_idx" ON "ai_key_states" USING btree ("provider","status");