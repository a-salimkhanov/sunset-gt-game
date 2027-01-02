// A pretended Google on http://localhost:5202 for the Worker on this machine, see docs/ARCHITECTURE.md, «Онлайн».
import { createServer as http } from 'node:http';
import { createServer } from 'vite';

const vite = await createServer({ server: { middlewareMode: true, ws: false, hmr: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
const { PretendedGoogle } = await vite.ssrLoadModule('/tools/online/pretend.ts');
await vite.close();

const google = new PretendedGoogle();
const PEOPLE = ['1001', '1002', '1003'];

http(async (req, res) => {
  const url = new URL(req.url, 'http://localhost:5202');
  const html = (status, body) => res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' }).end(`<!doctype html><title>Pretended Google</title><h1>Pretended Google</h1>${body}`);
  if (req.method === 'POST' && url.pathname === '/token') {
    let body = '';
    for await (const part of req) body += part;
    const answer = await google.token(new URLSearchParams(body));
    res.writeHead(answer.status, { 'Content-Type': 'application/json' }).end(await answer.text());
    return;
  }
  if (url.pathname !== '/auth') return html(404, 'Nothing here');
  const wrong = google.wrong(url);
  if (wrong) return html(400, `Refused: ${wrong}`);
  const as = url.searchParams.get('as');
  if (as !== null) return res.writeHead(302, { Location: google.choose(url, as === 'nobody' ? null : as) }).end();
  const link = (who) => `<p><a id="as-${who}" href="${`${url.pathname}${url.search}&as=${who}`.replace(/&/g, '&amp;')}">${who}</a>`;
  html(200, [...PEOPLE, 'nobody'].map(link).join(''));
}).listen(5202, 'localhost', () => console.log('Pretended Google: http://localhost:5202'));
