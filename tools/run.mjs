// TypeScript の道具をそのまま動かす小さな入口:  node tools/run.mjs tools/lab.ts
import { createServer } from 'vite';
const file = process.argv[2];
const server = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
try {
  await server.ssrLoadModule('/' + file);
} finally {
  await server.close();
}
