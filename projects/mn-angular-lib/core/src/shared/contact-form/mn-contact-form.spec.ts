import { mnContactFormMailto, sendMnContactForm } from './mn-contact-form';

describe('sendMnContactForm', () => {
  let calls: {
    url: string;
    init: RequestInit;
  }[];
  let answer: () => Promise<Response>;

  beforeEach(() => {
    calls = [];
    answer = () => Promise.resolve(new Response('{"ok":true}', { status: 202 }));
    vi.spyOn(window, 'fetch').mockImplementation((url: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      return answer();
    });
  });

  it('posts the fields as JSON with how long the form was shown', async () => {
    const shownAt = Date.now() - 20000;
    const result = await sendMnContactForm(
      'https://manager.test/api/forms/site',
      {
        name: 'Jan',
        email: 'jan@example.test',
        message: 'Hoi',
        service: 'Behangen',
        page: '/contact',
        extra: { Personen: 12 },
      },
      shownAt,
    );
    expect(result).toEqual({ ok: true });
    const body = JSON.parse(String(calls[0].init.body));
    expect(calls[0].url).toBe('https://manager.test/api/forms/site');
    expect(body).toEqual(
      expect.objectContaining({
        name: 'Jan',
        service: 'Behangen',
        page: '/contact',
        extra: { Personen: '12' },
      }),
    );
    expect(body.elapsedMs).toBeGreaterThanOrEqual(19000);
    expect(body.phone).toBeUndefined();
  });

  it('says why a form was not sent, and never throws', async () => {
    const data = { name: 'Jan', email: 'jan@example.test', message: 'Hoi' };
    answer = () => Promise.resolve(new Response('', { status: 429 }));
    expect(await sendMnContactForm('https://m.test/f', data)).toEqual({
      ok: false,
      reason: 'limit',
    });
    answer = () => Promise.resolve(new Response('', { status: 400 }));
    expect(await sendMnContactForm('https://m.test/f', data)).toEqual({
      ok: false,
      reason: 'invalid',
    });
    answer = () => Promise.resolve(new Response('', { status: 404 }));
    expect(await sendMnContactForm('https://m.test/f', data)).toEqual({
      ok: false,
      reason: 'unavailable',
    });
    answer = () => Promise.reject(new TypeError('Failed to fetch'));
    expect(await sendMnContactForm('https://m.test/f', data)).toEqual({
      ok: false,
      reason: 'unreachable',
    });
    expect(await sendMnContactForm('', data)).toEqual({ ok: false, reason: 'unavailable' });
  });
});

describe('mnContactFormMailto', () => {
  it('puts the visitor’s text in an email to the site, so nothing is lost', () => {
    const link = mnContactFormMailto('info@site.test', 'Offerteaanvraag', {
      name: 'Jan',
      email: 'jan@example.test',
      message: 'Hal behangen',
      phone: '0612345678',
    });
    expect(link.startsWith('mailto:info@site.test?subject=Offerteaanvraag&body=')).toBe(true);
    expect(decodeURIComponent(link.split('body=')[1])).toBe(
      'Hal behangen\n\nNaam: Jan\nTelefoon: 0612345678',
    );
  });
});
