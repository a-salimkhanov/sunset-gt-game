/**
 * A pretended Google for tests and for a server on this machine: the two addresses the Worker talks to. It checks what the
 * real one checks, so a mistake in the sign-in shows here. Its people are numbers, and nothing of it works anywhere else.
 */
export const PRETENDED = { id: 'pretended-client-id', secret: 'pretended-client-secret' } as const;

const base64url = (data: string | ArrayBuffer): string => Buffer.from(data as string).toString('base64url');

export class PretendedGoogle {
  private readonly codes = new Map<string, { sub: string; nonce: string; challenge: string; redirect: string }>();
  /** Spoils the next ID token, for the tests. */
  spoil: Record<string, unknown> = {};

  /** What is wrong with a request for a sign-in, or null. */
  wrong(url: URL): string | null {
    const q = url.searchParams, scopes = (q.get('scope') ?? '').split(' ');
    if (q.get('client_id') !== PRETENDED.id) return 'unknown client';
    if (!/\/api\/auth\/callback$/.test(q.get('redirect_uri') ?? '')) return 'redirect_uri_mismatch';
    if (q.get('response_type') !== 'code') return 'response_type';
    if (scopes[0] !== 'openid' || !(scopes.includes('profile') || scopes.includes('email'))) return 'scope';
    if (!q.get('state') || !q.get('nonce')) return 'state and nonce';
    return q.get('code_challenge_method') === 'S256' && q.get('code_challenge')?.length === 43 ? null : 'code_challenge';
  }

  /** The player has chosen an account, or null: changed his mind. Where the browser goes then. */
  choose(url: URL, sub: string | null): string {
    const q = url.searchParams, redirect = q.get('redirect_uri')!, back = new URL(redirect);
    back.searchParams.set('state', q.get('state')!);
    if (sub === null) back.searchParams.set('error', 'access_denied');
    else {
      const code = crypto.randomUUID();
      this.codes.set(code, { sub, nonce: q.get('nonce')!, challenge: q.get('code_challenge')!, redirect });
      back.searchParams.set('code', code);
    }
    return back.href;
  }

  async token(body: URLSearchParams): Promise<Response> {
    const code = body.get('code') ?? '', asked = this.codes.get(code);
    // A code works once.
    this.codes.delete(code);
    const proof = base64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body.get('code_verifier') ?? '')));
    const right = asked && asked.challenge === proof && asked.redirect === body.get('redirect_uri') && body.get('grant_type') === 'authorization_code';
    if (!right) return Response.json({ error: 'invalid_grant' }, { status: 400 });
    if (body.get('client_id') !== PRETENDED.id || body.get('client_secret') !== PRETENDED.secret) return Response.json({ error: 'invalid_client' }, { status: 401 });
    const now = Math.floor(Date.now() / 1000);
    const claims = { iss: 'https://accounts.google.com', aud: PRETENDED.id, sub: asked.sub, nonce: asked.nonce, iat: now, exp: now + 3600, name: 'Nobody Should Keep This', picture: 'https://example.com/face.jpg', ...this.spoil };
    this.spoil = {};
    return Response.json({ access_token: 'pretended-access-token', token_type: 'Bearer', expires_in: 3599, scope: 'openid profile', id_token: `${base64url('{"alg":"RS256"}')}.${base64url(JSON.stringify(claims))}.${base64url('no signature')}` });
  }
}
