import { fileURLToPath } from 'node:url';
import express from 'express';

const FILES = fileURLToPath(new URL('./hall/', import.meta.url));
const COMMON = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
const PAGE = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data: blob:; frame-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
// The server mirror's simulation is one file with its script and style inside. It can load nothing else.
const SIMULATION = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'";

// The first page of the demo: a hall where each mirror opens one AI Mirror.
export function hallRoutes() {
  const router = express.Router();
  router.get('/', (_req, res) => {
    res.set({ ...COMMON, 'Content-Security-Policy': PAGE, 'Cache-Control': 'no-cache' });
    res.sendFile('index.html', { root: FILES });
  });
  router.use('/hall', express.static(FILES, {
    index: false,
    maxAge: '1h',
    setHeaders: (res, path) => res.set({ ...COMMON, 'Content-Security-Policy': path.endsWith('ssh.html') ? SIMULATION : PAGE }),
  }));
  return router;
}
