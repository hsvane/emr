ALTER TABLE `clinical_notes` ADD `specialist_name` varchar(200);--> statement-breakpoint
ALTER TABLE `clinical_notes` ADD `specialty_label` varchar(200);--> statement-breakpoint
ALTER TABLE `round_stations` ADD `chart_section` varchar(64);--> statement-breakpoint
ALTER TABLE `screening_visits` ADD `card_code` varchar(64);--> statement-breakpoint
ALTER TABLE `screening_visits` ADD CONSTRAINT `screening_visits_card_uq` UNIQUE(`round_id`,`card_code`);