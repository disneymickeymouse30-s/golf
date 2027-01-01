// アイコンの画像を icons/ に書き出す:  node tools/icon.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { open } from './drive.mjs';
const out = new URL('../icons/', import.meta.url).pathname;
mkdirSync(out, { recursive: true });
const g = await open({ w: 300, h: 300, touch: false });
try {
  const made = await g.page.evaluate(async () => (await import('/tools/icon.ts')).icons());
  for (const [name, url] of Object.entries(made)) writeFileSync(`${out}${name}.png`, Buffer.from(url.split(',')[1], 'base64'));
  console.log(Object.keys(made).join(' '));
} finally {
  await g.close();
}
