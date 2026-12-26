ALTER TABLE "news_items" ADD COLUMN "lead_image_url" text;--> statement-breakpoint
ALTER TABLE "sources" ADD COLUMN "image_use_allowed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "reports" ADD COLUMN "lead_image_url" text;--> statement-breakpoint
ALTER TABLE "reports" ADD COLUMN "lead_image_credit" text;--> statement-breakpoint
ALTER TABLE "reports" ADD COLUMN "lead_image_source_url" text;