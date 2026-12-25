/**
 * Hides private values in error text. The reporter runs this in the browser and the worker runs it
 * again, because anyone can post to the intake without using the reporter. Keep it free of imports.
 */
const RULES: [RegExp, string][] = [
  // Sign-in details inside an address: https://user:pass@host
  [/(\w:\/\/)[^\s/@]{1,200}@/g, '$1'],
  // Everything after ? or # in an address or path.
  [/([\w/.\-%])[?#](?=[^\s?#])[^\s"'`<>)]*/g, '$1'],
  // password: x, "token":"x", api_key=x, Authorization: Bearer x
  [
    /(["']?\b[\w-]{0,30}(?:passw(?:or)?d|passcode|pwd|secret|token|api[_-]?key|authorization|cookie|session[_-]?id|otp|pin)["']?\s*(?:[:=]|\bis\b)\s*)(?:"[^"]*"|'[^']*'|(?:bearer|basic)\s+[^\s,;]+|[^\s,;)}]+)/gi,
    '$1[hidden]',
  ],
  [/\b(bearer|basic)\s+[\w.~+/=-]{8,}/gi, '$1 [hidden]'],
  [/[\w.+'-]{1,64}(?:@|%40)[\w-]{1,63}(?:\.[\w-]{1,63})+/gi, '[email]'],
  [/\beyJ[\w-]{5,}(?:\.[\w-]*){0,2}/g, '[token]'],
  // 20 or more letters and digits mixed together: keys, session ids, hashes, uuids.
  [/(?<![\w-])(?=[\w-]{0,200}\d)(?=[\w-]{0,200}[A-Za-z])[\w-]{20,}/g, '[token]'],
  // Long numbers, also with spaces or dashes between them: cards, phones, account numbers.
  [/(?<![\w.])\+?\d(?:[ -]?\d){6,}(?!\w)/g, '[number]'],
];

export function scrub(text: string, limit = 8000): string {
  let out = text.slice(0, limit);
  for (const [pattern, replacement] of RULES) out = out.replace(pattern, replacement);
  return out;
}

/** An address without its query, fragment or sign-in details. */
export const cleanUrl = (url: string): string => scrub(url.split(/[?#]/, 1)[0] ?? '', 500);
