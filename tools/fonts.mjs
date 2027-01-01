// アプリで使う文字だけを抜き出して、フォントを src/ui/fonts.css に埋めこむ。
// 画面の文字を変えたら:  node tools/fonts.mjs
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import subsetFont from 'subset-font';

const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
const files = ['index.html', ...walk('src').filter((f) => f.endsWith('.ts'))];
// コメントの漢字まで入れないように、コメントを取りのぞいてから数える
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '');
const chars = new Set(files.map((f) => strip(readFileSync(f, 'utf8'))).join(''));
for (let i = 0x20; i < 0x7f; i++) chars.add(String.fromCharCode(i));
// 名前の入力で使いそうな、ひらがな・カタカナは全部入れる
for (let i = 0x3041; i <= 0x3096; i++) chars.add(String.fromCharCode(i));
for (let i = 0x30a1; i <= 0x30fc; i++) chars.add(String.fromCharCode(i));
const text = [...chars].filter((c) => c >= ' ').sort().join('');

const base = 'node_modules/@expo-google-fonts';
const fonts = [
  ['Mochiy Pop One', 400, `${base}/mochiy-pop-one/400Regular/MochiyPopOne_400Regular.ttf`],
  ['Zen Maru Gothic', 500, `${base}/zen-maru-gothic/500Medium/ZenMaruGothic_500Medium.ttf`],
  ['Zen Maru Gothic', 700, `${base}/zen-maru-gothic/700Bold/ZenMaruGothic_700Bold.ttf`],
  ['Zen Maru Gothic', 900, `${base}/zen-maru-gothic/900Black/ZenMaruGothic_900Black.ttf`],
];
// 900 は旗の数字にしか使わないので、数字だけでよい
const only = { 'Zen Maru Gothic 900': '0123456789 ', 'Zen Maru Gothic 500': null };
let css = '/* tools/fonts.mjs が作るファイル。フォントは SIL Open Font License 1.1 */\n';
for (const [family, weight, path] of fonts) {
  const want = only[`${family} ${weight}`];
  if (want === null) continue;
  const buf = await subsetFont(readFileSync(path), want ?? text, { targetFormat: 'woff2' });
  css += `@font-face{font-family:'${family}';font-weight:${weight};font-display:block;src:url(data:font/woff2;base64,${buf.toString('base64')}) format('woff2')}\n`;
  console.log(family, weight, `${(buf.length / 1024).toFixed(1)} KB`);
}
writeFileSync('src/ui/fonts.css', css);
console.log(`${text.length} 文字`);
