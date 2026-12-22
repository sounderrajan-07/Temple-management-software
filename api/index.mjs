import app from '../server/src/index.js';

export default function handler(req, res) {
  const rawUrl = req.url || '/';
  const qIdx = rawUrl.indexOf('?');
  const pathname = qIdx === -1 ? rawUrl : rawUrl.slice(0, qIdx);
  const search = qIdx === -1 ? '' : rawUrl.slice(qIdx + 1);
  const params = new URLSearchParams(search);
  const forwardedPath = params.get('__path');

  if (forwardedPath !== null) {
    params.delete('__path');
    const qs = params.toString();
    const targetPath =
      pathname === '/api/index.mjs' || pathname === '/api/index'
        ? `/api/${forwardedPath}`
        : pathname;
    req.url = `${targetPath}${qs ? `?${qs}` : ''}`;
  }

  return app(req, res);
}
