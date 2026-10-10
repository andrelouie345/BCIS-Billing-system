CREATE TABLE IF NOT EXISTS "application_settings" (
	"key" varchar(100) PRIMARY KEY NOT NULL,
	"value" text NOT NULL,
	"description" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "number_counters" (
	"series_name" varchar(50) PRIMARY KEY NOT NULL,
	"prefix" varchar(20) DEFAULT '' NOT NULL,
	"current_value" bigint DEFAULT 0 NOT NULL,
	"padding" integer DEFAULT 6 NOT NULL,
	"description" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
