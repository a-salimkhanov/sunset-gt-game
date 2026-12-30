/**
 * The beta on Cloudflare: static files behind one shared login.
 *
 * The login is the Worker secret BASIC_AUTH, "name:password". Without it nobody gets in.
 */
const digest = (text) => crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));

async function allowed(request, login) {
  const [scheme, code] = (request.headers.get('Authorization') ?? '').split(' ');
  if (!login || scheme.toLowerCase() !== 'basic' || !code) return false;
  let given;
  try {
    given = new TextDecoder().decode(Uint8Array.from(atob(code), (c) => c.charCodeAt(0)));
  } catch {
    return false;
  }
  return crypto.subtle.timingSafeEqual(await digest(given), await digest(login));
}

export default {
  async fetch(request, env) {
    if (!(await allowed(request, env.BASIC_AUTH))) {
      return new Response('Sunset GT beta: нужен логин и пароль.\n', {
        status: 401,
        headers: {
          'WWW-Authenticate': 'Basic realm="Sunset GT beta", charset="UTF-8"',
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      });
    }
    const found = await env.ASSETS.fetch(request);
    const response = new Response(found.body, found);
    response.headers.set('X-Robots-Tag', 'noindex');
    // Vite puts a hash of the content into these names. `private`: no shared cache may hand them out without the login.
    if (found.ok && new URL(request.url).pathname.startsWith('/assets/')) response.headers.set('Cache-Control', 'private, max-age=31536000, immutable');
    return response;
  },
};
