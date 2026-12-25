export const FAILURE_TYPES = ['dns', 'connect', 'tls', 'timeout', 'status', 'content'] as const;
export type FailureType = (typeof FAILURE_TYPES)[number];

/** `unknown` means the checker itself had a problem, so the check says nothing about the site. */
export const OUTCOMES = ['up', 'asleep', 'down', 'unknown'] as const;
export type Outcome = (typeof OUTCOMES)[number];

export const GROUP_STATES = ['open', 'resolved', 'ignored'] as const;
export type GroupState = (typeof GROUP_STATES)[number];

export const ALERT_KINDS = [
  'down',
  'recovered',
  'checker_problem',
  'checker_recovered',
  'new_error',
  'error_back',
  'certificate',
  'summary',
  'test',
] as const;
export type AlertKind = (typeof ALERT_KINDS)[number];

/** One crash, as sent by the reporter. */
export interface ErrorReport {
  type: string;
  message: string;
  stack: string;
  url: string;
  at: string;
}

export type QueueMessage =
  | { id: string; kind: 'alert'; alertId: number }
  | { id: string; kind: 'errors'; siteId: number; reports: ErrorReport[] };
