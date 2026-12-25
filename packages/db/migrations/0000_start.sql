CREATE TABLE `alert` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`kind` varchar(20) NOT NULL,
	`site_id` bigint unsigned,
	`incident_id` bigint unsigned,
	`once_key` varchar(100) NOT NULL,
	`text` text NOT NULL,
	`status` varchar(10) NOT NULL DEFAULT 'pending',
	`tries` int NOT NULL DEFAULT 0,
	`next_try_at` datetime(3) NOT NULL,
	`lease_until` datetime(3),
	`channel` varchar(10),
	`last_error` varchar(300),
	`created_at` datetime(3) NOT NULL,
	`sent_at` datetime(3),
	CONSTRAINT `alert_id` PRIMARY KEY(`id`),
	CONSTRAINT `alert_once` UNIQUE(`once_key`)
);
--> statement-breakpoint
CREATE TABLE `check_result` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`site_id` bigint unsigned NOT NULL,
	`slot_at` datetime(3) NOT NULL,
	`checked_at` datetime(3) NOT NULL,
	`outcome` varchar(10) NOT NULL,
	`status_code` smallint,
	`total_ms` int NOT NULL,
	`first_byte_ms` int,
	`failure_type` varchar(10),
	`detail` varchar(300),
	`tries` smallint NOT NULL DEFAULT 1,
	CONSTRAINT `check_result_id` PRIMARY KEY(`id`),
	CONSTRAINT `check_site_time` UNIQUE(`site_id`,`slot_at`)
);
--> statement-breakpoint
CREATE TABLE `daily_summary` (
	`site_id` bigint unsigned NOT NULL,
	`day` date NOT NULL,
	`checks` int NOT NULL,
	`up` int NOT NULL,
	`asleep` int NOT NULL,
	`down` int NOT NULL,
	`median_ms` int,
	`slowest_ms` int,
	CONSTRAINT `daily_summary_site_id_day_pk` PRIMARY KEY(`site_id`,`day`)
);
--> statement-breakpoint
CREATE TABLE `error_event` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`group_id` bigint unsigned NOT NULL,
	`message` text NOT NULL,
	`stack` mediumtext NOT NULL,
	`url` varchar(500) NOT NULL,
	`happened_at` datetime(3) NOT NULL,
	`received_at` datetime(3) NOT NULL,
	CONSTRAINT `error_event_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `error_group` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`site_id` bigint unsigned NOT NULL,
	`fingerprint` char(64) NOT NULL,
	`type` varchar(100) NOT NULL,
	`message` varchar(500) NOT NULL,
	`state` varchar(10) NOT NULL DEFAULT 'open',
	`came_back` boolean NOT NULL DEFAULT false,
	`count` bigint unsigned NOT NULL DEFAULT 0,
	`first_seen` datetime(3) NOT NULL,
	`last_seen` datetime(3) NOT NULL,
	CONSTRAINT `error_group_id` PRIMARY KEY(`id`),
	CONSTRAINT `group_fingerprint` UNIQUE(`site_id`,`fingerprint`)
);
--> statement-breakpoint
CREATE TABLE `handled_message` (
	`id` varchar(80) NOT NULL,
	`handled_at` datetime(3) NOT NULL,
	CONSTRAINT `handled_message_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `incident` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`site_id` bigint unsigned,
	`open_key` varchar(40),
	`started_at` datetime(3) NOT NULL,
	`opened_at` datetime(3) NOT NULL,
	`ended_at` datetime(3),
	`closed_at` datetime(3),
	`failure_type` varchar(10),
	`status_code` smallint,
	`saw` varchar(300) NOT NULL,
	CONSTRAINT `incident_id` PRIMARY KEY(`id`),
	CONSTRAINT `incident_open` UNIQUE(`open_key`)
);
--> statement-breakpoint
CREATE TABLE `intake_usage` (
	`site_id` bigint unsigned NOT NULL,
	`period` varchar(20) NOT NULL,
	`used` int NOT NULL DEFAULT 0,
	`dropped` int NOT NULL DEFAULT 0,
	CONSTRAINT `intake_usage_site_id_period_pk` PRIMARY KEY(`site_id`,`period`)
);
--> statement-breakpoint
CREATE TABLE `owner_session` (
	`token_hash` char(64) NOT NULL,
	`login` varchar(80) NOT NULL,
	`expires_at` datetime(3) NOT NULL,
	CONSTRAINT `owner_session_token_hash` PRIMARY KEY(`token_hash`)
);
--> statement-breakpoint
CREATE TABLE `setting` (
	`id` int NOT NULL,
	`quiet_from` char(5),
	`quiet_to` char(5),
	`let_down_through` boolean NOT NULL DEFAULT true,
	`last_run_at` datetime(3),
	CONSTRAINT `setting_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `site` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`name` varchar(80) NOT NULL,
	`url` varchar(500) NOT NULL,
	`interval_minutes` int NOT NULL DEFAULT 5,
	`timeout_ms` int NOT NULL DEFAULT 10000,
	`slow_ms` int NOT NULL DEFAULT 3000,
	`required_text` varchar(200),
	`sleeps` boolean NOT NULL DEFAULT false,
	`on_status_page` boolean NOT NULL DEFAULT true,
	`paused_until` datetime(3),
	`public_key` varchar(40) NOT NULL,
	`created_at` datetime(3) NOT NULL,
	`claimed_slot` datetime(3),
	`fail_streak` int NOT NULL DEFAULT 0,
	`ok_streak` int NOT NULL DEFAULT 0,
	`streak_since` datetime(3),
	`is_down` boolean NOT NULL DEFAULT false,
	`last_checked_at` datetime(3),
	`certificate_ends_at` datetime(3),
	CONSTRAINT `site_id` PRIMARY KEY(`id`),
	CONSTRAINT `site_public_key` UNIQUE(`public_key`)
);
--> statement-breakpoint
CREATE INDEX `alert_waiting` ON `alert` (`status`,`next_try_at`);--> statement-breakpoint
CREATE INDEX `alert_sent` ON `alert` (`sent_at`);--> statement-breakpoint
CREATE INDEX `alert_incident` ON `alert` (`incident_id`);--> statement-breakpoint
CREATE INDEX `event_group` ON `error_event` (`group_id`);--> statement-breakpoint
CREATE INDEX `event_received` ON `error_event` (`received_at`);--> statement-breakpoint
CREATE INDEX `group_recent` ON `error_group` (`last_seen`);--> statement-breakpoint
CREATE INDEX `group_frequent` ON `error_group` (`count`);--> statement-breakpoint
CREATE INDEX `handled_time` ON `handled_message` (`handled_at`);--> statement-breakpoint
CREATE INDEX `incident_site` ON `incident` (`site_id`,`started_at`);--> statement-breakpoint
CREATE INDEX `incident_time` ON `incident` (`started_at`);--> statement-breakpoint
INSERT INTO `setting` (`id`) VALUES (1);
