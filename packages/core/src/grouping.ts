import { cleanUrl, scrub } from './scrub.ts';
import type { ErrorReport } from './types.ts';

/**
 * The server's own scrub. The API runs it before the queue and the worker before the database,
 * because a report may not have come from our script at all.
 */
export const cleanReport = (report: ErrorReport): ErrorReport => ({
  type: scrub(report.type, 100).slice(0, 100) || 'Error',
  message: scrub(report.message, 2000),
  stack: scrub(report.stack),
  url: cleanUrl(report.url),
  at: report.at,
});

export interface Frame {
  fn: string;
  file: string;
}

/** Reads Chrome and Node ("at fn (file:1:2)") and Firefox and Safari ("fn@file:1:2") traces. */
export function parseStack(stack: string): Frame[] {
  const frames: Frame[] = [];
  for (const raw of stack.split('\n').slice(0, 60)) {
    const line = raw.trim().slice(0, 1000);
    const chrome = line.startsWith('at ') ? line.slice(3) : null;
    if (chrome !== null) {
      const open = chrome.lastIndexOf('(');
      const named = open >= 0 && chrome.endsWith(')');
      frames.push({
        fn: named ? chrome.slice(0, open).replace(/^async /, '').trim() : '',
        file: stripPosition(named ? chrome.slice(open + 1, -1) : chrome.replace(/^async /, '')),
      });
    } else if (/@.*:\d+/.test(line)) {
      const at = line.indexOf('@');
      frames.push({ fn: line.slice(0, at), file: stripPosition(line.slice(at + 1)) });
    }
  }
  return frames;
}

const stripPosition = (file: string) => file.replace(/(?::\d+){1,2}$/, '');

/** Code the site's owner wrote, as opposed to libraries, browser extensions and other hosts. */
function isOwn(frame: Frame, origins: string[]): boolean {
  const { file } = frame;
  if (!file || /node_modules|^node:|-extension:|^native|^<anonymous>|^\[native/.test(file)) return false;
  return /^https?:/.test(file) ? origins.some((origin) => file.startsWith(`${origin}/`)) : true;
}

/** Takes out what changes between two copies of one error: ids, numbers and the hash in a built file's name. */
export const steady = (text: string): string =>
  text
    .replace(/\b[0-9a-f]{8}-[0-9a-f-]{27}\b/gi, '*')
    .replace(/[.-](?=[\w-]*\d)[\w-]{6,}(?=\.\w+$)/g, '-*')
    .replace(/\b(?=[0-9a-f]*\d)[0-9a-f]{6,}\b/gi, '*')
    .replace(/\d+/g, '*');

/**
 * The text that decides which group an error belongs to: its type and the top three frames of the
 * site's own code. Without such frames, the message is all there is to go on.
 */
export function groupingKey(error: { type: string; message: string; stack: string }, origins: string[]): string {
  const own = parseStack(error.stack)
    .filter((f) => isOwn(f, origins))
    .slice(0, 3)
    .map((f) => `${f.fn}@${steady(f.file.replace(/^https?:\/\/[^/]+/, ''))}`);
  return [error.type, ...(own.length ? own : [steady(error.message)])].join('\n');
}
