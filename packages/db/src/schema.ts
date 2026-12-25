import { ALERT_KINDS, FAILURE_TYPES, GROUP_STATES, OUTCOMES } from '@nw/core';
import {
  bigint, boolean, char, date, datetime, index, int, mediumtext, mysqlTable, primaryKey, smallint, text, uniqueIndex, varchar,
} from 'drizzle-orm/mysql-core';

// Only features that MySQL and TiDB share: no triggers, procedures, spatial types or foreign-key tricks.
// Ids may have gaps. Every time is UTC.
const id = () => bigint({ mode: 'number', unsigned: true }).autoincrement().primaryKey();
const ref = () => bigint({ mode: 'number', unsigned: true });
const time = () => datetime({ mode: 'date', fsp: 3 });

export const site = mysqlTable('site', {
  id: id(),
  name: varchar({ length: 80 }).notNull(),
  url: varchar({ length: 500 }).notNull(),
  intervalMinutes: int().notNull().default(5),
  timeoutMs: int().notNull().default(10_000),
  slowMs: int().notNull().default(3000),
  requiredText: varchar({ length: 200 }),
  /** The host stops this site when nobody visits. A slow first answer means "asleep", not "down". */
  sleeps: boolean().notNull().default(false),
  onStatusPage: boolean().notNull().default(true),
  pausedUntil: time(),
  /** Lets the reporter send errors for this site only. It is visible in the page, so it is not a secret. */
  publicKey: varchar({ length: 40 }).notNull(),
  createdAt: time().notNull(),
  // What the incident rules remember between checks.
  claimedSlot: time(),
  failStreak: int().notNull().default(0),
  okStreak: int().notNull().default(0),
  streakSince: time(),
  isDown: boolean().notNull().default(false),
  lastCheckedAt: time(),
  certificateEndsAt: time(),
}, (t) => [uniqueIndex('site_public_key').on(t.publicKey)]);

export const checkResult = mysqlTable('check_result', {
  siteId: ref().notNull(),
  /** The planned time of the check. Unique per site, so one slot can never be recorded twice. */
  slotAt: time().notNull(),
  checkedAt: time().notNull(),
  outcome: varchar({ length: 10, enum: OUTCOMES }).notNull(),
  statusCode: smallint(),
  totalMs: int().notNull(),
  firstByteMs: int(),
  failureType: varchar({ length: 10, enum: FAILURE_TYPES }),
  detail: varchar({ length: 300 }),
  tries: smallint().notNull().default(1),
}, (t) => [
  // Site and time are the primary key, not just an index, so one site's checks are stored side by side.
  // With a separate index, TiDB chose to scan the whole table for "the last 24 hours of every site".
  primaryKey({ columns: [t.siteId, t.slotAt] }),
]);

export const dailySummary = mysqlTable('daily_summary', {
  siteId: ref().notNull(),
  /** An IST calendar day. */
  day: date({ mode: 'string' }).notNull(),
  checks: int().notNull(),
  up: int().notNull(),
  asleep: int().notNull(),
  down: int().notNull(),
  medianMs: int(),
  slowestMs: int(),
}, (t) => [primaryKey({ columns: [t.siteId, t.day] })]);

export const incident = mysqlTable('incident', {
  id: id(),
  /** Empty for a checker problem, which belongs to no single site. */
  siteId: ref(),
  /** Filled only while open. Being unique, it makes a second open incident impossible. */
  openKey: varchar({ length: 40 }),
  startedAt: time().notNull(),
  openedAt: time().notNull(),
  endedAt: time(),
  closedAt: time(),
  failureType: varchar({ length: 10, enum: FAILURE_TYPES }),
  statusCode: smallint(),
  /** What the check saw, in plain words. */
  saw: varchar({ length: 300 }).notNull(),
}, (t) => [uniqueIndex('incident_open').on(t.openKey), index('incident_site').on(t.siteId, t.startedAt), index('incident_time').on(t.startedAt)]);

export const errorGroup = mysqlTable('error_group', {
  id: id(),
  siteId: ref().notNull(),
  fingerprint: char({ length: 64 }).notNull(),
  type: varchar({ length: 100 }).notNull(),
  message: varchar({ length: 500 }).notNull(),
  state: varchar({ length: 10, enum: GROUP_STATES }).notNull().default('open'),
  cameBack: boolean().notNull().default(false),
  count: bigint({ mode: 'number', unsigned: true }).notNull().default(0),
  firstSeen: time().notNull(),
  lastSeen: time().notNull(),
}, (t) => [
  uniqueIndex('group_fingerprint').on(t.siteId, t.fingerprint),
  index('group_recent').on(t.lastSeen),
  index('group_frequent').on(t.count),
]);

export const errorEvent = mysqlTable('error_event', {
  id: id(),
  groupId: ref().notNull(),
  message: text().notNull(),
  stack: mediumtext().notNull(),
  url: varchar({ length: 500 }).notNull(),
  happenedAt: time().notNull(),
  receivedAt: time().notNull(),
}, (t) => [index('event_group').on(t.groupId), index('event_received').on(t.receivedAt)]);

export const ALERT_STATUSES = ['pending', 'sending', 'sent', 'held', 'summarised', 'failed'] as const;

export const alert = mysqlTable('alert', {
  id: id(),
  kind: varchar({ length: 20, enum: ALERT_KINDS }).notNull(),
  siteId: ref(),
  incidentId: ref(),
  /** One real event, one key, one message. */
  onceKey: varchar({ length: 100 }).notNull(),
  text: text().notNull(),
  status: varchar({ length: 10, enum: ALERT_STATUSES }).notNull().default('pending'),
  tries: int().notNull().default(0),
  nextTryAt: time().notNull(),
  /** While a worker is sending. If it dies, another may take over after this time. */
  leaseUntil: time(),
  channel: varchar({ length: 10 }),
  lastError: varchar({ length: 300 }),
  createdAt: time().notNull(),
  sentAt: time(),
}, (t) => [
  uniqueIndex('alert_once').on(t.onceKey),
  index('alert_waiting').on(t.status, t.nextTryAt),
  index('alert_sent').on(t.sentAt),
  index('alert_incident').on(t.incidentId),
]);

export const handledMessage = mysqlTable('handled_message', {
  id: varchar({ length: 80 }).primaryKey(),
  handledAt: time().notNull(),
}, (t) => [index('handled_time').on(t.handledAt)]);

export const ownerSession = mysqlTable('owner_session', {
  /** SHA-256 of the cookie, so a leaked table cannot be used to sign in. */
  tokenHash: char({ length: 64 }).primaryKey(),
  login: varchar({ length: 80 }).notNull(),
  expiresAt: time().notNull(),
});

/** Always exactly one row, with id 1. */
export const setting = mysqlTable('setting', {
  id: int().primaryKey(),
  quietFrom: char({ length: 5 }),
  quietTo: char({ length: 5 }),
  letDownThrough: boolean().notNull().default(true),
  lastRunAt: time(),
});

/** How many error reports a site has used in a minute or a day, to stop one noisy site. */
export const intakeUsage = mysqlTable('intake_usage', {
  siteId: ref().notNull(),
  period: varchar({ length: 20 }).notNull(),
  used: int().notNull().default(0),
  dropped: int().notNull().default(0),
}, (t) => [primaryKey({ columns: [t.siteId, t.period] })]);

export type Site = typeof site.$inferSelect;
export type CheckResult = typeof checkResult.$inferSelect;
export type DailySummary = typeof dailySummary.$inferSelect;
export type Incident = typeof incident.$inferSelect;
export type ErrorGroup = typeof errorGroup.$inferSelect;
export type Alert = typeof alert.$inferSelect;
export type Setting = typeof setting.$inferSelect;
