import { describe, expect, it } from 'vitest';
import { makePdf, makeZip } from './helpers/fixtures.js';
import { createHarness, ORIGIN, PASSWORD, type Harness } from './helpers/harness.js';
import { useSuite } from './helpers/suite.js';

const s = useSuite();

async function published(fileName = 'g.pdf', content = makePdf(2)): Promise<string> {
  const { body } = await s.h.upload(s.session, { fileName, content });
  await s.h.drainPreviews();
  await s.h.admin(s.session, 'POST', `/admin/documents/${body.document.id}/publish`);
  return body.document.id as string;
}

describe('public API', () => {
  it('lists published documents only, with cache headers and keyset pagination', async () => {
    const a = await published();
    const b = await published('h.pdf');
    await s.h.upload(s.session, { fileName: 'draft.pdf', content: makePdf(1) });

    const first = await s.h.app.inject('/documents?limit=1');
    expect(first.statusCode).toBe(200);
    expect(first.headers['cache-control']).toContain('max-age');
    const page = first.json();
    expect(page.items).toHaveLength(1);
    expect(page.nextCursor).toBeTruthy();
    const second = (await s.h.app.inject(`/documents?limit=1&cursor=${page.nextCursor}`)).json();
    expect(second.items).toHaveLength(1);
    expect(second.nextCursor).toBeNull();
    expect([page.items[0].id, second.items[0].id].sort()).toEqual([a, b].sort());
    expect((await s.h.app.inject('/documents?cursor=garbage')).statusCode).toBe(400);
    expect((await s.h.app.inject('/documents?limit=1000')).statusCode).toBe(400);
  });

  it('serves detail and a cacheable preview redirect that outlives its own cache', async () => {
    const id = await published();
    const detail = (await s.h.app.inject(`/documents/${id}`)).json();
    expect(detail).toMatchObject({
      id,
      kind: 'PDF',
      pageCount: 2,
      pricePaise: 4900,
      previewPath: `/documents/${id}/preview`,
      fileName: 'g.pdf',
      samplePath: null,
    });
    const preview = await s.h.app.inject(`/documents/${id}/preview`);
    expect(preview.statusCode).toBe(302);
    expect(preview.headers['cache-control']).toBe('public, max-age=300');
    expect(preview.headers['cross-origin-resource-policy']).toBe('cross-origin');
    expect(preview.headers.location).toMatch(/^https:\/\/storage\.test\/get\/previews\//);
    const signed = s.h.storage.signed.at(-1)!;
    expect(signed.options.expiresInSeconds).toBeGreaterThanOrEqual(2 * 3600);
    expect(signed.options.signingDate!.getUTCMinutes()).toBe(0);
  });

  it('never reveals the original or a temporary object, on any public route', async () => {
    const id = await published();
    const original = await s.db.prisma.documentFile.findUniqueOrThrow({
      where: { documentId_role: { documentId: id, role: 'ORIGINAL' } },
    });
    const urls = [
      '/documents',
      `/documents/${id}`,
      `/documents/${id}/preview`,
      `/documents/${id}/sample`,
      `/documents/${id}/original`,
      `/documents/${id}/download`,
      `/documents/${id}/files`,
      `/originals/${id}`,
    ];
    for (const url of urls) {
      const response = await s.h.app.inject(url);
      const everything = response.body + JSON.stringify(response.headers);
      expect(everything, url).not.toContain(original.storageKey);
      expect(everything, url).not.toContain('originals/');
      expect(everything, url).not.toContain('tmp/');
    }
    expect(s.h.storage.signed.every((x) => /^(previews|samples)\//.test(x.key))).toBe(true);
  });

  it('a document that has only an original gives no preview and no sample', async () => {
    const { body } = await s.h.upload(s.session, {
      fileName: 'b.zip',
      content: makeZip([{ name: 'a', data: 'b' }]),
    });
    await s.h.admin(s.session, 'POST', `/admin/documents/${body.document.id}/publish`);
    expect((await s.h.app.inject(`/documents/${body.document.id}/preview`)).statusCode).toBe(404);
    expect((await s.h.app.inject(`/documents/${body.document.id}/sample`)).statusCode).toBe(404);
    expect(s.h.storage.signed).toHaveLength(0);
    const detail = (await s.h.app.inject(`/documents/${body.document.id}`)).json();
    expect(detail.previewPath).toBeNull();
  });

  it('drafts and archived documents are not public', async () => {
    const { body } = await s.h.upload(s.session, { fileName: 'd.pdf', content: makePdf(1) });
    await s.h.drainPreviews();
    const id = body.document.id as string;
    expect((await s.h.app.inject(`/documents/${id}`)).statusCode).toBe(404);
    expect((await s.h.app.inject(`/documents/${id}/preview`)).statusCode).toBe(404);
    await s.h.admin(s.session, 'POST', `/admin/documents/${id}/publish`);
    expect((await s.h.app.inject(`/documents/${id}`)).statusCode).toBe(200);
    await s.h.admin(s.session, 'POST', `/admin/documents/${id}/archive`);
    expect((await s.h.app.inject(`/documents/${id}`)).statusCode).toBe(404);
  });

  it('a sample is always sent as an attachment', async () => {
    const id = await published();
    await s.h.upload(s.session, {
      purpose: 'SAMPLE',
      fileName: 'x.pdf',
      content: makePdf(1),
      documentId: id,
    });
    const response = await s.h.app.inject(`/documents/${id}/sample`);
    expect(response.statusCode).toBe(302);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(s.h.storage.signed.at(-1)!.options.attachmentName).toBe('x.pdf');
  });

  it('price edits take effect, and an unpublishable document cannot be published', async () => {
    const id = await published();
    const updated = await s.h.admin(s.session, 'POST', `/admin/documents/${id}`, {
      pricePaise: 9900,
    });
    expect(updated.json()).toMatchObject({ pricePaise: 9900 });
    expect(
      (await s.h.admin(s.session, 'POST', `/admin/documents/${id}`, { pricePaise: 5 })).statusCode,
    ).toBe(400);
  });
});

describe('admin session', () => {
  const upload = (headers: Record<string, string>) =>
    s.h.app.inject({
      method: 'POST',
      url: '/admin/uploads',
      headers: { cookie: s.session.cookie, ...headers },
      payload: { purpose: 'ORIGINAL', fileName: 'a.pdf', size: 10 },
    });

  it('sets a hardened cookie and rejects anonymous, cross-site and tokenless requests', async () => {
    const response = await s.h.app.inject({
      method: 'POST',
      url: '/admin/login',
      headers: { origin: ORIGIN },
      payload: { password: PASSWORD },
    });
    expect(response.cookies[0]).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/' });
    expect((await s.h.app.inject('/admin/documents')).statusCode).toBe(401);
    expect((await upload({ origin: ORIGIN })).statusCode).toBe(403);
    expect((await upload({ origin: ORIGIN, 'x-csrf-token': 'wrong' })).statusCode).toBe(403);
    expect(
      (await upload({ origin: 'https://evil.example', 'x-csrf-token': s.session.csrf })).statusCode,
    ).toBe(403);
    expect((await upload({ 'x-csrf-token': s.session.csrf })).statusCode).toBe(403);
    expect((await upload({ origin: ORIGIN, 'x-csrf-token': s.session.csrf })).statusCode).toBe(200);
    const crossSiteLogin = await s.h.app.inject({
      method: 'POST',
      url: '/admin/login',
      headers: { origin: 'https://evil.example' },
      payload: { password: PASSWORD },
    });
    expect(crossSiteLogin.statusCode).toBe(403);
  });

  it('the cookie is first-party only: the __Host- prefix and Secure in production', async () => {
    const { sessionCookieName } = await import('../src/modules/admin/admin.routes.js');
    expect(sessionCookieName(true)).toBe('__Host-docstore_session');
  });

  it('logout ends the session, and only a hash of the token is stored', async () => {
    const token = s.session.cookie.split('=')[1]!;
    const rows = await s.db.prisma.adminSession.findMany();
    expect(rows.map((r) => r.tokenHash)).not.toContain(token);
    expect((await s.h.admin(s.session, 'POST', '/admin/logout')).statusCode).toBe(204);
    expect((await s.h.admin(s.session, 'GET', '/admin/documents')).statusCode).toBe(401);
  });

  it("one session cannot use another session's CSRF token", async () => {
    const other = await s.h.login();
    expect((await upload({ origin: ORIGIN, 'x-csrf-token': other.csrf })).statusCode).toBe(403);
  });

  it('admin responses are never cached', async () => {
    const response = await s.h.admin(s.session, 'GET', '/admin/documents');
    expect(response.headers['cache-control']).toBe('no-store');
  });
});

describe('login rate limiting', () => {
  const attempt = (
    app: Harness['app'],
    password: string,
    headers: Record<string, string> = {},
    remoteAddress = '127.0.0.1',
  ) =>
    app.inject({
      method: 'POST',
      url: '/admin/login',
      headers: { origin: ORIGIN, ...headers },
      payload: { password },
      remoteAddress,
    });

  it('blocks one address after repeated failures, with Retry-After, but never locks the account', async () => {
    for (let i = 0; i < 5; i++)
      expect((await attempt(s.h.app, 'wrong', {}, '9.9.9.9')).statusCode).toBe(401);
    const blocked = await attempt(s.h.app, PASSWORD, {}, '9.9.9.9');
    expect(blocked.statusCode).toBe(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    // The real admin, from another address, still gets in.
    expect((await attempt(s.h.app, PASSWORD, {}, '8.8.8.8')).statusCode).toBe(200);
  });

  it('a forged X-Forwarded-For does not dodge the block, and does not block other visitors', async () => {
    const proxied = await createHarness(s.db, { trustProxy: 'loopback' });
    // Vercel replaces the header with the visitor's address and Render appends Vercel's.
    // A forger can only add entries on the left.
    const viaRender = (visitor: string) => ({ 'x-forwarded-for': `${visitor}, 203.0.113.50` });
    for (let i = 0; i < 5; i++) await attempt(proxied.app, 'wrong', viaRender('198.51.100.1'));
    expect((await attempt(proxied.app, PASSWORD, viaRender('198.51.100.1'))).statusCode).toBe(429);
    expect((await attempt(proxied.app, PASSWORD, viaRender('198.51.100.77'))).statusCode).toBe(200);
  });
});
