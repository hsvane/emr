ALTER TABLE "clinical_notes" ADD COLUMN "specialist_name" varchar(200);--> statement-breakpoint
ALTER TABLE "clinical_notes" ADD COLUMN "specialty_label" varchar(200);--> statement-breakpoint
ALTER TABLE "round_stations" ADD COLUMN "chart_section" varchar(64);--> statement-breakpoint
ALTER TABLE "screening_visits" ADD COLUMN "card_code" varchar(64);--> statement-breakpoint
CREATE UNIQUE INDEX "screening_visits_card_uq" ON "screening_visits" USING btree ("round_id","card_code");