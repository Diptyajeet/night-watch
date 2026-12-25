import ipaddr from 'ipaddr.js';

/**
 * True only for ordinary public addresses. Everything else is refused: loopback, private ranges,
 * link-local (which holds the cloud metadata address), shared and reserved ranges, and IPv6 forms
 * that carry an IPv4 address inside them.
 */
export function isPublicAddress(address: string): boolean {
  if (!ipaddr.isValid(address)) return false;
  return ipaddr.process(address).range() === 'unicast';
}

/** The IP address in a URL's host, if it is one. The URL parser has already turned `0x7f.1` into `127.0.0.1`. */
export function hostAddress(url: URL): string | null {
  const host = url.hostname.replace(/^\[|\]$/g, '');
  return ipaddr.isValid(host) ? host : null;
}

/** An early, friendly refusal when the owner adds a site. The checker repeats the real test after DNS. */
export function whyNotCheckable(raw: string): string | null {
  if (!URL.canParse(raw)) return 'This is not a full address. Start it with https://';
  const url = new URL(raw);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return 'Only http and https addresses can be checked';
  if (url.username || url.password) return 'Leave sign-in details out of the address';
  const ip = hostAddress(url);
  if (ip ? !isPublicAddress(ip) : /(^|\.)(localhost|local|internal)\.?$/i.test(url.hostname))
    return 'Private and internal addresses are not allowed';
  return null;
}
