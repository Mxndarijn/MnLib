/**
 * Sends a site's contact form to MnWebManager, which mails the site's owner with the visitor as
 * Reply-To (so the owner answers with Beantwoorden) and keeps the message under the site's
 * Berichten. The visitor gets no email: the site shows its own confirmation.
 *
 * The endpoint is the site's `settings.contactForm.endpoint` in mn-config.json5
 * (`https://mnwebmanager.mn-platform.nl/api/forms/<site>`). The manager accepts a form only from
 * the site's own addresses.
 *
 *   const shownAt = Date.now();                       // when the form appeared
 *   const result = await sendMnContactForm(endpoint, { name, email, message, service }, shownAt);
 *   if (result.ok) showThanks(); else showFallback(result.reason);
 */

/** What a contact form sends. `extra` holds a site's own fields, label → value. */
export type MnContactFormData = {
  name: string;
  email: string;
  message: string;
  phone?: string;
  place?: string;
  /** What the message is about, from the form's own choices ("Behangen"). */
  service?: string;
  /** The page the form is on; defaults to the current path. */
  page?: string;
  extra?: Record<string, string | number>;
  /**
   * The hidden field bots fill in. Bind it to an input people don't see (name it `website`,
   * `tabindex="-1"`, `autocomplete="off"`, visually hidden), and pass its value here.
   */
  website?: string;
};

/**
 * Why a form wasn't sent:
 * - `unreachable`: no answer (offline, the manager down); worth offering email instead;
 * - `limit`: too many messages in a short time; try later;
 * - `invalid`: a field the manager refused (an email address it can't use, a message too long);
 * - `unavailable`: the form is switched off for this site, or this address may not use it.
 */
export type MnContactFormFailure = 'unreachable' | 'limit' | 'invalid' | 'unavailable';

export type MnContactFormResult = { ok: true } | { ok: false; reason: MnContactFormFailure };

/** How long to wait for the manager before calling it unreachable. */
const TIMEOUT_MS = 15_000;

/**
 * Posts the form to the manager.
 * @param endpoint The site's form address (`settings.contactForm.endpoint`).
 * @param data What the visitor filled in.
 * @param shownAt When the form appeared (`Date.now()`); a form sent within seconds is a bot's.
 * @returns `{ ok: true }` once the manager has the message, else why not. Never throws.
 */
export async function sendMnContactForm(
  endpoint: string,
  data: MnContactFormData,
  shownAt?: number,
): Promise<MnContactFormResult> {
  if (typeof fetch === 'undefined' || !endpoint) return { ok: false, reason: 'unavailable' };
  const page = data.page ?? (typeof location !== 'undefined' ? location.pathname : undefined);
  const extra = data.extra
    ? Object.fromEntries(Object.entries(data.extra).map(([k, v]) => [k, String(v)]))
    : undefined;
  const body = {
    name: data.name,
    email: data.email,
    message: data.message,
    ...(data.phone ? { phone: data.phone } : {}),
    ...(data.place ? { place: data.place } : {}),
    ...(data.service ? { service: data.service } : {}),
    ...(page ? { page: page.slice(0, 200) } : {}),
    ...(extra && Object.keys(extra).length ? { extra } : {}),
    ...(data.website ? { website: data.website } : {}),
    ...(shownAt ? { elapsedMs: Math.max(0, Math.round(Date.now() - shownAt)) } : {}),
  };
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), TIMEOUT_MS) : null;
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller?.signal,
    });
    if (res.ok) return { ok: true };
    if (res.status === 429) return { ok: false, reason: 'limit' };
    if (res.status === 400) return { ok: false, reason: 'invalid' };
    if (res.status === 403 || res.status === 404) return { ok: false, reason: 'unavailable' };
    return { ok: false, reason: 'unreachable' };
  } catch {
    return { ok: false, reason: 'unreachable' };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * A `mailto:` link with the form's content already in it, for when sending didn't work: the
 * visitor's text is never lost.
 * @param to The site's email address.
 * @param subject The email's subject.
 * @param data What the visitor filled in.
 * @param labels The names of the fields in the email (`{ name: 'Naam', phone: 'Telefoon' }`).
 */
export function mnContactFormMailto(
  to: string,
  subject: string,
  data: MnContactFormData,
  labels: Partial<Record<'name' | 'email' | 'phone' | 'place', string>> = {},
): string {
  const lines = [
    data.message,
    '',
    `${labels.name ?? 'Naam'}: ${data.name}`,
    data.phone ? `${labels.phone ?? 'Telefoon'}: ${data.phone}` : '',
    data.place ? `${labels.place ?? 'Plaats'}: ${data.place}` : '',
    ...Object.entries(data.extra ?? {}).map(([k, v]) => `${k}: ${v}`),
  ].filter((line, i) => i < 2 || line);
  return `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(lines.join('\n'))}`;
}
