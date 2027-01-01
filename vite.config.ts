import { copyFileSync, renameSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// GitHub Pages が「一番上」と「/docs」のどちらを公開していても遊べるように、
// できあがった1ファイルを両方に置く。開発用の入口は game.html。
const place = (): Plugin => ({
  name: 'place',
  apply: 'build',
  closeBundle() {
    renameSync('docs/game.html', 'docs/index.html');
    copyFileSync('docs/index.html', 'index.html');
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
