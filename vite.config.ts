import { copyFileSync, cpSync, renameSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// GitHub Pages が「一番上」と「/docs」のどちらを公開していても遊べるように、
// できあがった1ファイルを両方に置く。開発用の入口は game.html。
const place = (): Plugin => ({
  name: 'place',
  apply: 'build',
  // ホーム画面のアイコン。埋めこまず、となりのファイルを指す
  transformIndexHtml: {
    order: 'post',
    handler: () => [
      { tag: 'link', attrs: { rel: 'apple-touch-icon', sizes: '180x180', href: 'icons/apple-touch-icon.png' }, injectTo: 'head' },
      { tag: 'link', attrs: { rel: 'manifest', href: 'manifest.webmanifest' }, injectTo: 'head' },
      { tag: 'meta', attrs: { name: 'apple-mobile-web-app-title', content: 'ぬいパグゴルフ' }, injectTo: 'head' },
    ],
  },
  closeBundle() {
    renameSync('docs/game.html', 'docs/index.html');
    copyFileSync('docs/index.html', 'index.html');
    cpSync('icons', 'docs/icons', { recursive: true });
    copyFileSync('manifest.webmanifest', 'docs/manifest.webmanifest');
  },
});

export default defineConfig({
  base: './',
  server: { open: '/game.html' },
  optimizeDeps: { entries: ['game.html'] },
  plugins: [viteSingleFile(), place()],
  build: {
    outDir: 'docs',
    emptyOutDir: true,
    target: 'es2022',
    chunkSizeWarningLimit: 2000,
    rollupOptions: { input: 'game.html' },
  },
});
