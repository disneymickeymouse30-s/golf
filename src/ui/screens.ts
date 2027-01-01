import { COURSE_NAME, COURSE_PAR, HOLES, holeYards } from '../core/holes';
import { scoreName, toPar, type Difficulty } from '../core/rules';
import type { App } from '../app';
import { RIVALS, makeRivals } from '../game/rivals';
import {
  holeOf, holesPlayed, newRound, parOf, standings, totalStrokes, totalToPar,
  type HoleScore, type Mode, type Player, type RoundState,
} from '../game/round';
import { freshSave } from '../game/save';
import type { RoundEnd } from '../game/progress';
import { COATS, coatById } from '../render/pug/coats';
import { WEAR_ITEMS, wearById } from '../render/pug/wear';
import { add, btn, face, h, icon } from './dom';

const DIFF_NAME: Record<Difficulty, string> = { easy: 'やさしい', normal: 'ふつう', hard: 'むずかしい' };
const hex = (n: number): string => `#${n.toString(16).padStart(6, '0')}`;
export const pugFace = (coat: string): string => {
  const c = coatById(coat);
  return face('pug', hex(c.coat), hex(c.mask));
};

/** 布のアップリケを縫いつけたようなロゴ */
export function logo(): HTMLElement {
  const colors = ['#e9614f', '#f0a93c', '#6bb052', '#3f97c2', '#8d79c4', '#e9614f', '#f0a93c'];
  const patch = (c: string, x: number, y: number, s: number, rot: number, color: string, i: number): string => {
    const k = (n: number): number => 46 + ((i * 37 + n * 23) % 9) - 4;
    const d = `M${-k(1)} ${-k(2) * 0.5}Q${-k(3)} ${-k(4)} ${-k(5) * 0.4} ${-k(6)}Q${k(7) * 0.5} ${-k(8) * 1.08} ${k(1)} ${-k(3) * 0.6}Q${k(2) * 1.08} ${k(5) * 0.3} ${k(4) * 0.8} ${k(6) * 0.9}Q${k(3) * 0.1} ${k(7) * 1.1} ${-k(8) * 0.7} ${k(2) * 0.9}Q${-k(4) * 1.1} ${k(1) * 0.5} ${-k(1)} ${-k(2) * 0.5}Z`;
    return `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})"><path d="${d}" fill="${color}"/><path d="${d}" fill="none" stroke="#fff8e8" stroke-width="2.600" stroke-dasharray="7 5" stroke-linecap="round" transform="scale(.86)" opacity=".9"/><text y="21" text-anchor="middle" font-size="62" fill="#fffaf0" stroke="#4b352b" stroke-width="7" stroke-linejoin="round" paint-order="stroke">${c}</text></g>`;
  };
  const a = [...'ぬいパグ'].map((c, i) => patch(c, 64 + i * 99, 62 + [0, 7, -2, 5][i]!, 1.08, [-6, 4, -3, 5][i]!, colors[i]!, i)).join('');
  const b = [...'ゴルフ'].map((c, i) => patch(c, 168 + i * 86, 163 + [3, -3, 2][i]!, 0.9, [4, -5, 3][i]!, colors[4 + i]!, i + 4)).join('');
  const ball = `<g transform="translate(72 168)"><circle r="31" fill="#fffdf6" stroke="#4b352b" stroke-width="3.500"/><g transform="translate(-21 -19) scale(.66)" fill="#e9614f"><ellipse cx="32" cy="41" rx="14.500" ry="12.500"/><ellipse cx="12.500" cy="29" rx="6" ry="8" transform="rotate(-28 12.500 29)"/><ellipse cx="24.500" cy="17" rx="6.300" ry="8.600"/><ellipse cx="39.500" cy="17" rx="6.300" ry="8.600"/><ellipse cx="51.500" cy="29" rx="6" ry="8" transform="rotate(28 51.500 29)"/></g></g>`;
  const thread = `<path d="M104 180q22 22 32 2" fill="none" stroke="#e9614f" stroke-width="4" stroke-dasharray="9 6" stroke-linecap="round"/>`;
  const el = h('h1.logo', { 'aria-label': 'ぬいパグゴルフ' });
  el.innerHTML = `<svg viewBox="0 0 426 220" role="img" style="font-family:var(--head)">${thread}${a}${b}${ball}</svg>`;
  return el;
}

/** 画面を出して、選ばれるまで待つ */
function ask<T>(app: App, build: (done: (v: T) => void) => HTMLElement): Promise<T> {
  return new Promise((resolve) => {
    let el: HTMLElement;
    let over = false;
    const done = (v: T): void => {
      if (over) return;
      over = true;
      app.audio.play('tap');
      app.closeScreen(el);
      resolve(v);
    };
    el = build(done);
    app.openScreen(el);
  });
}

const header = (title: string, back: () => void): HTMLElement =>
  h('div.head', h('button.iconbtn', { type: 'button', 'aria-label': 'もどる', onclick: back, 'data-back': '1' }, icon('back')), h('h2', title));

// ---------------------------------------------------------------- タイトル

export type TitlePick = 'play' | 'resume' | 'closet' | 'records' | 'how' | 'settings';

export function titleScreen(app: App): Promise<TitlePick> {
  const d = app.store.data;
  const r = d.round;
  const fresh = d.fresh.length;
  return ask<TitlePick>(app, (done) => {
    const menu = h('div.menu');
    if (r) {
      const at = `${r.at + 1}ホール目 ・ ${r.mode === 'multi' ? `${r.players.length}人` : toPar(totalToPar(r, 0))}`;
      add(menu, btn(h('span', 'つづきから', h('small', { style: 'display:block;font:700 12.500px/1.3 var(--body)' }, at)), 'coral.big.wide', () => done('resume')));
      add(menu, btn('あたらしく あそぶ', 'mustard.wide', () => done('play')));
    } else add(menu, btn('あそぶ', 'coral.big.wide', () => done('play')));
    const closet = btn('きせかえ', 'plum', () => done('closet'));
    if (fresh) closet.append(h('span.badge', fresh));
    add(menu, h('div.pair', closet, btn('きろく', 'mustard', () => done('records')), btn('あそびかた', 'leaf', () => done('how')), btn('せってい', 'sky', () => done('settings'))));
    const best = d.best[`f-${d.diff}`];
    const note = !app.store.lasting
      ? 'このブラウザでは記録を保存できません（閉じると消えます）'
      : best !== undefined
        ? `自己ベスト ${toPar(best)}（${DIFF_NAME[d.diff]}・9ホール）`
        : COURSE_NAME;
    return h('div.screen.title', { 'data-title': '1' }, logo(), h('div.gap'), menu, h('p.sub2', note));
  });
}

// ---------------------------------------------------------------- モードえらび

export function modeScreen(app: App): Promise<Mode | undefined> {
  return ask<Mode | undefined>(app, (done) => {
    const card = (m: Mode, ic: Parameters<typeof icon>[0], color: string, name: string, text: string): HTMLElement =>
      h('button.card', { type: 'button', style: `--c:${color}`, onclick: () => done(m) }, h('div.blob', icon(ic)), h('b', name), h('span', text));
    return h(
      'div.screen.dim',
      header('どれで あそぶ？', () => done(undefined)),
      h(
        'div.cards',
        card('solo', 'flag', '#e9614f', 'ひとりでラウンド', 'じっくり自己ベストにちょうせん'),
        card('cup', 'crown', '#d99a1c', 'もこもこカップ', 'ぬいぐるみ7人との大会。めざせ優勝'),
        card('multi', 'swap', '#3f97c2', 'みんなでラウンド', '2〜4人で、スマホをまわして対戦'),
        card('practice', 'paw', '#5da449', 'れんしゅう', '好きなホールを何度でも'),
      ),
    );
  });
}

// ---------------------------------------------------------------- 準備

function choices<T>(list: readonly { v: T; name: string; sub?: string; off?: boolean }[], now: T, pick: (v: T) => void, label: string): HTMLElement {
  const box = h(`div.opts${list.length === 4 ? '.two' : list.length === 9 ? '.nine' : ''}`, { role: 'radiogroup', 'aria-label': label });
  for (const o of list) {
    const b = h<HTMLButtonElement>('button.opt', { type: 'button', role: 'radio', 'aria-checked': String(o.v === now), disabled: o.off ?? false }, ...(o.off ? [icon('lock'), ' '] : []), o.name, ...(o.sub ? [h('small', o.sub)] : []));
    b.addEventListener('click', () => {
      for (const q of box.children) q.setAttribute('aria-checked', String(q === b));
      pick(o.v);
    });
    box.append(b);
  }
  return box;
}

const NAMES = ['もなか', 'あずき', 'さくら', 'よもぎ'];
const MULTI_LOOKS = [
  { coat: 'fawn', hat: 'visor', wear: 'argyle' },
  { coat: 'black', hat: 'visor', wear: 'argyle' },
  { coat: 'sakura', hat: 'visor', wear: 'argyle' },
  { coat: 'mint', hat: 'visor', wear: 'argyle' },
];

export function setupScreen(app: App, mode: Mode): Promise<RoundState | undefined> {
  const d = app.store.data;
  let diff = d.diff;
  let back = false;
  let span: 'all' | 'front' | 'mid' | 'last' = 'all';
  let hole = 0;
  let count = 2;
  const people: Player[] = NAMES.map((name, i) => ({ name: i === 0 ? d.name : name, look: i === 0 ? { ...d.look } : { ...MULTI_LOOKS[i]! } }));
  // 1人目と同じ毛色の人がいたら、かぶらない色に変える
  for (let i = 1; i < 4; i++) if (people[i]!.look.coat === d.look.coat) people[i]!.look.coat = 'apricot';
  const title = { solo: 'ひとりでラウンド', cup: 'もこもこカップ', multi: 'みんなでラウンド', practice: 'れんしゅう' }[mode];
  return ask<RoundState | undefined>(app, (done) => {
    const sheet = h('div.sheet.stitch', { style: 'margin-top:0' });
    if (mode === 'multi') {
      const list = h('div');
      const rows = (): void => {
        list.replaceChildren(
          ...people.slice(0, count).map((p, i) => {
            const who = h('span.who', { html: pugFace(p.look.coat) });
            const input = h<HTMLInputElement>('input', { type: 'text', maxlength: '8', 'aria-label': `${i + 1}人目の名前`, autocomplete: 'off', enterkeyhint: 'done' });
            input.value = p.name;
            input.addEventListener('input', () => (p.name = input.value));
            input.addEventListener('blur', () => (input.value = p.name = p.name.trim() || NAMES[i]!));
            return h('div.pl-row', who, input, h('button.iconbtn', {
              type: 'button', 'aria-label': '毛色をかえる',
              onclick: () => {
                const used = new Set(people.slice(0, count).map((q) => q.look.coat));
                let k = COATS.findIndex((c) => c.id === p.look.coat);
                do k = (k + 1) % COATS.length;
                while (used.has(COATS[k]!.id) && COATS[k]!.id !== p.look.coat);
                p.look.coat = COATS[k]!.id;
                who.innerHTML = pugFace(p.look.coat);
                app.audio.play('tap');
              },
            }, icon('swap')));
          }),
        );
      };
      rows();
      add(sheet, h('h3', '人数'), choices([2, 3, 4].map((n) => ({ v: n, name: `${n}人` })), count, (n) => {
        count = n;
        rows();
      }, '人数'), h('h3', 'なまえと毛色'), list);
    }
    if (mode === 'practice') {
      add(sheet, h('h3', 'ホール'), choices(HOLES.map((x, i) => ({ v: i, name: `${x.no}`, sub: `PAR ${x.par}` })), hole, (v) => (hole = v), 'ホール'));
    } else if (mode !== 'cup') {
      add(sheet, h('h3', 'まわるホール'), choices(
        [
          { v: 'all' as const, name: '9ホール', sub: '約25分' },
          { v: 'front' as const, name: '朝の3つ', sub: '1〜3番' },
          { v: 'mid' as const, name: '昼の3つ', sub: '4〜6番' },
          { v: 'last' as const, name: '夕の3つ', sub: '7〜9番' },
        ], span, (v) => (span = v), 'まわるホール'));
    }
    add(
      sheet,
      h('h3', 'コース'),
      choices([{ v: false, name: 'おもて面', sub: '朝から夕方まで' }, { v: true, name: 'うら面', sub: d.backOpen ? '左右あべこべの夜' : 'おもて面9ホールで開放', off: !d.backOpen }], back, (v) => (back = v), 'コース'),
      h('h3', 'むずかしさ'),
      choices(
        [
          { v: 'easy' as const, name: 'やさしい', sub: 'はじめての人に' },
          { v: 'normal' as const, name: 'ふつう', sub: '風もほどほど' },
          { v: 'hard' as const, name: 'むずかしい', sub: '速くて風も強い' },
        ], diff, (v) => (diff = v), 'むずかしさ'),
      h('div.foot', btn('スタート', 'coral.big.wide', () => {
        d.diff = diff;
        const holes = mode === 'practice' ? [hole] : mode === 'cup' || span === 'all' ? [0, 1, 2, 3, 4, 5, 6, 7, 8] : span === 'front' ? [0, 1, 2] : span === 'mid' ? [3, 4, 5] : [6, 7, 8];
        const seed = Math.floor(Math.random() * 1e9);
        const players = mode === 'multi' ? people.slice(0, count).map((p, i) => ({ name: p.name.trim() || NAMES[i]!, look: p.look })) : [{ name: d.name, look: { ...d.look } }];
        done(newRound({ mode, diff, back, holes, players, seed, rivals: mode === 'cup' ? makeRivals(holes, diff, back, seed) : [] }));
      }), d.round && mode !== 'practice' ? h('p.sub.center', { style: 'font-size:12px;margin-top:7px' }, 'はじめると、とちゅうのラウンドは消えます') : null),
    );
    return h('div.screen.dim', header(title, () => done(undefined)), sheet, h('div', { style: 'flex:1' }));
  });
}

// ---------------------------------------------------------------- ホール紹介など

/** うら面は左右が逆なので、説明の左と右も入れかえる */
const mirror = (t: string): string => t.replace(/[左右]/g, (c) => (c === '左' ? '右' : '左'));

export function holeCard(s: RoundState): HTMLElement {
  const x = holeOf(s);
  return h('div.holecard', h('div.n', x.no), h('h2', x.name), h('p', `PAR ${x.par} ・ ${holeYards(x)}y${s.back ? ' ・ うら面' : ''}`), h('p.blurb', s.back ? mirror(x.blurb) : x.blurb));
}

export function turnCard(app: App, s: RoundState, p: number): Promise<void> {
  const who = s.players[p]!;
  return ask<void>(app, (done) =>
    h('div.screen.dim', h('div.sheet.stitch.center', { style: 'max-width:340px' },
      h('div', { style: 'width:96px;height:90px;margin:0 auto 8px', html: pugFace(who.look.coat) }),
      h('h2', `${who.name} の番`),
      h('p.sub', { style: 'margin-bottom:16px' }, 'スマホをわたしてね'),
      btn('うつ！', 'coral.big.wide', () => done()))),
  );
}

// ---------------------------------------------------------------- スコア表

const scoreClass = (d: number): string => (d <= -2 ? 'eg' : d === -1 ? 'bd' : d === 1 ? 'bg' : d >= 2 ? 'db' : '');

export function scoreTable(s: RoundState): HTMLElement {
  const n = s.holes.length;
  const tb = h('table.sc');
  const row = (name: string, cells: HTMLElement[], total: string, head = false): HTMLElement =>
    h('tr', h('th.nm', { scope: 'row' }, name), ...cells, h(head ? 'th.tot' : 'td.tot', total));
  const pars = s.holes.map((_, i) => parOf(s, i));
  tb.append(
    row('ホール', s.holes.map((x) => h('th', { scope: 'col' }, x + 1)), '計', true),
    row('PAR', pars.map((p) => h('td', p)), String(pars.reduce((a, b) => a + b, 0))),
    ...s.players.map((p, k) =>
      row(
        s.mode === 'multi' ? p.name : 'スコア',
        s.holes.map((_, i) => {
          const sc = s.scores[k]![i];
          const cell = h(`td.s${sc ? `.${scoreClass(sc.strokes - pars[i]!) || 'pr'}` : ''}${i === s.at && !s.done ? '.now' : ''}`);
          if (sc) cell.append(h('i', sc.strokes));
          return cell;
        }),
        holesPlayed(s, k) ? String(totalStrokes(s, k)) : '',
      ),
    ),
  );
  void n;
  return h('div.scroll', tb);
}

function ranking(s: RoundState, limit: number): HTMLElement {
  const all = standings(s);
  const mine = all.findIndex((e) => e.me);
  const list = all.filter((_, i) => i < limit - 1 || (i < limit && mine < limit) || i === mine).slice(0, limit);
  if (!list.some((e) => e.me)) list[list.length - 1] = all[mine]!;
  return h('div.ranks', ...list.map((e) => h(`div.rank${e.me ? '.me' : ''}`, h('span.p', `${e.rank}位`), h('span.f', { html: e.me ? pugFace(s.players[0]!.look.coat) : face(e.kind) }), h('span.w', e.name), h('b', toPar(e.total)))));
}

// ---------------------------------------------------------------- ホールの結果

export type AfterHole = 'next' | 'retry' | 'quit';

export function holeResult(app: App, s: RoundState, p: number, score: HoleScore, last: boolean, got: readonly string[]): Promise<AfterHole> {
  const par = parOf(s, s.at);
  const diff = score.strokes - par;
  const best = app.store.data.holeBest[`${s.back ? 'b' : 'f'}-${s.holes[s.at]! + 1}`];
  return ask<AfterHole>(app, (done) => {
    const sheet = h('div.sheet.stitch.center');
    add(
      sheet,
      h('p.sub', `${holeOf(s).no}番 ${holeOf(s).name}`),
      h(`div.bigscore${diff < 0 && !score.gaveUp ? '.gold' : diff > 0 ? '.cool' : ''}`, score.gaveUp ? 'ギブアップ' : scoreName(score.strokes, par)),
      h('div.facts', h('div', '打数', h('b', score.strokes)), h('div', 'パット', h('b', score.putts)), s.mode === 'practice' ? h('div', 'ベスト', h('b', best ?? '−')) : h('div', '合計', h('b', toPar(totalToPar(s, p))))),
    );
    if (s.mode === 'cup') add(sheet, h('h3', { style: 'text-align:left;margin-top:2px' }, `順位（${holesPlayed(s, 0)}ホールまで）`), ranking(s, 5));
    else if (s.mode !== 'practice') add(sheet, scoreTable(s));
    for (const g of got) add(sheet, gift(g));
    if (s.mode === 'practice') add(sheet, h('div.foot.stack.duo', btn('もういちど', 'coral.big.wide', () => done('retry')), btn('ほかのホールへ', 'cream.wide', () => done('quit'))));
    else add(sheet, h('div.foot', btn(last ? '結果を見る' : 'つぎのホールへ', 'coral.big.wide', () => done('next'))));
    return h('div.screen', { 'data-low': '1' }, h('div', { style: 'flex:1' }), sheet);
  });
}

/** みんなでラウンドの、ホールごとのまとめ */
export function multiHole(app: App, s: RoundState, last: boolean): Promise<AfterHole> {
  const par = parOf(s, s.at);
  const order = s.players.map((_, i) => i).sort((a, b) => s.scores[a]![s.at]!.strokes - s.scores[b]![s.at]!.strokes);
  return ask<AfterHole>(app, (done) =>
    h('div.screen.dim', h('div.sheet.stitch.center',
      h('h2', `${holeOf(s).no}番のけっか`),
      h('div.ranks', ...order.map((p) => {
        const sc = s.scores[p]![s.at]!;
        return h('div.rank', h('span.p', `${sc.strokes}打`), h('span.f', { html: pugFace(s.players[p]!.look.coat) }), h('span.w', s.players[p]!.name), h('b', sc.gaveUp ? 'ギブアップ' : scoreName(sc.strokes, par)));
      })),
      h('div', { style: 'height:12px' }), scoreTable(s),
      h('div.foot', btn(last ? '結果を見る' : 'つぎのホールへ', 'coral.big.wide', () => done('next'))))),
  );
}

// ---------------------------------------------------------------- ラウンドの結果

export const gift = (id: string): HTMLElement => {
  const w = wearById(id);
  const c = COATS.find((q) => q.id === id);
  return h('div.gift', icon('star'), h('div', h('b', w?.name ?? c?.name ?? id), h('span', 'きせかえに入ったよ')));
};

export function roundResult(app: App, s: RoundState, end: RoundEnd): Promise<'again' | 'title'> {
  const full = s.holes.length === 9;
  return ask<'again' | 'title'>(app, (done) => {
    const sheet = h('div.sheet.stitch.center');
    if (s.mode === 'multi') {
      const rank = s.players.map((_, i) => i).sort((a, b) => totalStrokes(s, a) - totalStrokes(s, b));
      const top = totalStrokes(s, rank[0]!);
      const winners = rank.filter((p) => totalStrokes(s, p) === top);
      add(
        sheet,
        h('p.sub', 'みんなでラウンド'),
        h('div.bigscore.gold', { style: 'font-size:30px' }, winners.length > 1 ? 'ひきわけ！' : `${s.players[winners[0]!]!.name} の勝ち！`),
        h('div', { style: 'height:10px' }),
        h('div.ranks', ...rank.map((p) => h('div.rank', h('span.p', `${rank.findIndex((q) => totalStrokes(s, q) === totalStrokes(s, p)) + 1}位`), h('span.f', { html: pugFace(s.players[p]!.look.coat) }), h('span.w', s.players[p]!.name), h('b', `${totalStrokes(s, p)}打 (${toPar(totalToPar(s, p))})`)))),
      );
    } else {
      const t = totalToPar(s, 0);
      if (s.mode === 'cup') {
        add(
          sheet,
          h('p.sub', 'もこもこカップ'),
          h(`div.bigscore${end.rank === 1 ? '.gold' : ''}`, end.rank === 1 ? 'ゆうしょう！' : `${end.rank}位`),
          h('div', { style: 'height:8px' }),
          ranking(s, 8),
        );
      } else {
        add(
          sheet,
          h('p.sub', `${full ? '9ホール' : `${s.holes.length}ホール`} ・ ${DIFF_NAME[s.diff]}${s.back ? ' ・ うら面' : ''}`),
          h(`div.bigscore${t < 0 ? '.gold' : ''}`, toPar(t)),
          h('p', { style: 'font:400 17px/1.5 var(--head)' }, `${totalStrokes(s, 0)}打${end.best ? '　自己ベスト更新！' : ''}`),
          h('p.sub', comment(t / s.holes.length)),
        );
      }
      const y = s.tally[0]!;
      add(sheet, h('div.facts', h('div', 'ブヒット', h('b', y.perfect)), h('div', 'ワンパット', h('b', y.onePutt)), h('div', '最長ショット', h('b', `${Math.round(y.longest)}y`))));
    }
    add(sheet, h('div', { style: 'height:6px' }), scoreTable(s));
    if (end.got.length || end.openedBack) {
      add(sheet, h('div', { style: 'height:12px' }));
      if (end.openedBack) add(sheet, h('div.gift', icon('star'), h('div', h('b', 'うら面コースが開いた！'), h('span', '左右あべこべの、夜のコースだよ'))));
      for (const g of end.got) add(sheet, gift(g));
    }
    add(sheet, h('div.foot.stack.duo', btn('もう1ラウンド', 'coral.big.wide', () => done('again')), btn('タイトルへ', 'cream.wide', () => done('title'))));
    return h('div.screen.dim', sheet);
  });
}

const comment = (avg: number): string =>
  avg <= -0.8 ? 'プロもびっくり。ブヒブヒのうでまえ！' : avg < 0 ? 'アンダーパー！ おみごと！' : avg === 0 ? 'ぴったりパー。うまい！' : avg <= 0.7 ? 'いいラウンドだったね' : avg <= 1.6 ? 'だんだん調子が出てきたよ' : 'また いっしょに まわろうね';

// ---------------------------------------------------------------- ポーズ

export type PausePick = 'resume' | 'redo' | 'quit';

export function pauseMenu(app: App, s: RoundState): Promise<PausePick> {
  return ask<PausePick>(app, (done) => {
    const sheet = h('div.sheet.stitch.center');
    const body = (...kids: (HTMLElement | null)[]): void => sheet.replaceChildren(...kids.filter((k): k is HTMLElement => k !== null));
    const main = (): void =>
      body(
        h('h2', 'ひとやすみ'),
        s.mode === 'practice' ? null : scoreTable(s),
        h('div', { style: 'height:12px' }),
        h('div.stack.duo',
          btn('つづける', 'coral.big.wide', () => done('resume'), { 'data-back': '1' }),
          s.mode === 'practice' ? btn('ティーから やりなおす', 'mustard.wide', () => done('redo')) : (null as unknown as HTMLElement),
          btn('あそびかた', 'leaf.wide', () => void howScreen(app)),
          btn('せってい', 'sky.wide', () => void settingsScreen(app, false)),
          btn(s.mode === 'practice' ? 'れんしゅうを おわる' : 'タイトルへもどる', 'cream.wide', () => done('quit'))),
        s.mode === 'practice' ? null : h('p.sub', { style: 'margin-top:11px;font-size:12.500px' }, 'いまの続きは じどうで保存されるよ'),
      );
    main();
    return h('div.screen.dim', { style: 'z-index:4' }, sheet);
  });
}

// ---------------------------------------------------------------- きせかえ

export function closetScreen(app: App): Promise<void> {
  const d = app.store.data;
  let tab: 'coat' | 'hat' | 'wear' = 'coat';
  return ask<void>(app, (done) => {
    const items = h('div.items', { role: 'radiogroup' });
    const note = h('p.itemnote');
    const tabs = h('div.tabs');
    const SW: Record<string, string> = {
      visor: 'linear-gradient(#fff6e4 45%,#e9614f 45%)', hunting: 'linear-gradient(135deg,#9a7b56,#7a5f42)', straw: 'radial-gradient(#f3d48a 30%,#e0b35c)', beanie: 'repeating-linear-gradient(#5fb4db 0 7px,#fff 7px 12px)',
      flower: 'radial-gradient(#ffd23f 26%,#f29ac0 28%)', thimble: 'radial-gradient(#e6ebf0 20%,#a9b4c0)', party: 'repeating-linear-gradient(45deg,#8d79c4 0 7px,#ffd23f 7px 12px)', crown: 'linear-gradient(#ffe27a,#e0a92c)',
      argyle: 'repeating-linear-gradient(45deg,#f0998a 0 9px,#fff3de 9px 18px)', border: 'repeating-linear-gradient(#3f6ea5 0 7px,#fff 7px 14px)', bandana: 'radial-gradient(#fff 16%,#e9614f 18%)', bow: 'linear-gradient(90deg,#e9614f 42%,#8f2f24 42% 58%,#e9614f 58%)',
      scarf: 'repeating-linear-gradient(90deg,#6bb052 0 8px,#fff3de 8px 15px)', cape: 'linear-gradient(135deg,#d8402f,#8d79c4)', none: '#fff', bare: '#fff',
    };
    const render = (): void => {
      tabs.replaceChildren(...([['coat', '毛色'], ['hat', 'ぼうし'], ['wear', 'ふく']] as const).map(([k, name]) =>
        h('button.opt', { type: 'button', role: 'tab', 'aria-checked': String(tab === k), onclick: () => {
          tab = k;
          app.audio.play('tap');
          render();
        } }, name)));
      const list = tab === 'coat' ? COATS.map((c) => ({ id: c.id, name: c.name, how: null as string | null, sw: c.swatch })) : WEAR_ITEMS.filter((w) => w.slot === tab).map((w) => ({ id: w.id, name: w.name, how: w.how, sw: SW[w.id] ?? '#eee' }));
      const now = d.look[tab];
      items.replaceChildren(
        ...list.map((it) => {
          const own = d.owned.includes(it.id);
          const sw = h('span.sw', { style: `background:${it.sw}` }, own ? null : icon('lock'));
          const b = h(`button.item${own ? '' : '.locked'}`, { type: 'button', role: 'radio', 'aria-checked': String(it.id === now), onclick: () => {
            if (!own) {
              app.audio.play('no');
              note.textContent = `まだ持っていないよ。ひみつ：${it.how}`;
              return;
            }
            d.look[tab] = it.id;
            d.fresh = d.fresh.filter((f) => f !== it.id);
            app.store.save();
            app.audio.play('snort');
            app.dress(d.look, true);
            note.textContent = it.name;
            render();
          } }, sw, it.name);
          if (d.fresh.includes(it.id)) b.append(h('span.badge', 'NEW'));
          return b;
        }),
      );
      const sel = items.querySelector<HTMLElement>('[aria-checked=true]');
      if (sel) items.scrollLeft = sel.offsetLeft - items.clientWidth / 2 + 46;
    };
    render();
    note.textContent = '左右にドラッグすると くるっと回るよ';
    const name = h<HTMLInputElement>('input', { type: 'text', maxlength: '8', 'aria-label': 'パグの名前', autocomplete: 'off', enterkeyhint: 'done' });
    name.value = d.name;
    name.addEventListener('change', () => {
      name.value = d.name = name.value.trim() || freshSave().name;
      app.store.save();
    });
    const box = h('div.wardrobe', { 'data-panel': '1' }, h('div.pl-row', { style: 'margin-bottom:10px' }, h('span', { style: 'font:400 15px/1 var(--head)' }, 'なまえ'), name), tabs, items, note);
    return h('div.screen.closet', { 'data-closet': '1' }, header('きせかえ', () => done()), h('div', { style: 'flex:1' }), box);
  });
}

// ---------------------------------------------------------------- せってい

function toggle(on: boolean, label: string, set: (v: boolean) => void): HTMLElement {
  const b = h('button.toggle', { type: 'button', role: 'switch', 'aria-checked': String(on), 'aria-label': label });
  b.addEventListener('click', () => {
    const v = b.getAttribute('aria-checked') !== 'true';
    b.setAttribute('aria-checked', String(v));
    set(v);
  });
  return b;
}

export function settingsScreen(app: App, full = true): Promise<void> {
  const s = app.store.data.settings;
  const commit = (): void => {
    app.store.save();
    app.applySettings();
  };
  return ask<void>(app, (done) => {
    const range = (v: number, label: string, set: (v: number) => void): HTMLElement => {
      const i = h<HTMLInputElement>('input', { type: 'range', min: '0', max: '10', step: '1', 'aria-label': label });
      i.value = String(Math.round(v * 10));
      i.addEventListener('input', () => {
        set(Number(i.value) / 10);
        commit();
      });
      return i;
    };
    const line = (name: string, sub: string, ctl: HTMLElement): HTMLElement => h('div.set', h('p', name, ...(sub ? [h('small', sub)] : [])), ctl);
    const sheet = h(
      'div.sheet.stitch',
      h('h2', 'せってい'),
      line('おんがく', '', range(s.bgm, 'おんがくの音量', (v) => (s.bgm = v))),
      line('こうかおん', '', range(s.se, 'こうかおんの音量', (v) => {
        s.se = v;
        app.audio.play('bounce');
      })),
      line('インパクトおまかせ', '3回目のタップが自動に。「ブヒット！」は出にくくなるよ', toggle(s.autoHit, 'インパクトおまかせ', (v) => {
        s.autoHit = v;
        commit();
      })),
      line('キャディのひとこと', 'ひよこが風や傾きを教えてくれる', toggle(s.caddie, 'キャディのひとこと', (v) => {
        s.caddie = v;
        commit();
      })),
      line('ゆれをひかえめに', 'カメラのゆれや早い動きをおさえる', toggle(s.calm, 'ゆれをひかえめに', (v) => {
        s.calm = v;
        commit();
      })),
      'vibrate' in navigator ? line('しんどう', '', toggle(s.vibrate, 'しんどう', (v) => {
        s.vibrate = v;
        commit();
      })) : null,
      h('h3', '画質'),
      choices([{ v: 'auto' as const, name: 'じどう' }, { v: 'high' as const, name: 'きれい' }, { v: 'mid' as const, name: 'ふつう' }, { v: 'low' as const, name: 'かるい' }], s.quality, (v) => {
        s.quality = v;
        commit();
      }, '画質'),
    );
    if (full) {
      const wipe = btn('記録をすべて消す', 'cream.small.wide', () => {
        if (wipe.dataset.sure) {
          app.store.wipe();
          app.dress(app.store.data.look, true);
          wipe.textContent = '消しました';
          wipe.disabled = true;
          return;
        }
        wipe.dataset.sure = '1';
        wipe.textContent = 'ほんとうに消す？ もういちど押すと消えます';
      });
      add(sheet, h('div', { style: 'height:18px' }), wipe, h('p.sub.center', { style: 'margin-top:12px;font-size:12px;line-height:1.6' }, 'ぬいパグゴルフ — オリジナルのゴルフゲームです。フォント: Mochiy Pop One / Zen Maru Gothic (SIL OFL 1.1)、3D描画: three.js (MIT)'));
    }
    add(sheet, h('div.foot', { style: 'padding-top:16px' }, btn('とじる', 'coral.wide', () => done(), { 'data-back': '1' })));
    return h('div.screen.dim', { style: 'z-index:5' }, sheet);
  });
}

// ---------------------------------------------------------------- あそびかた

export function howScreen(app: App): Promise<void> {
  const step = (n: number, html: string): HTMLElement => h('li', h('b', n), h('p', { html }));
  const touch = matchMedia('(pointer: coarse)').matches;
  return ask<void>(app, (done) =>
    h('div.screen.dim', { style: 'z-index:5' }, h('div.sheet.stitch',
      h('h2', 'あそびかた'),
      h('ul.how',
        step(1, '<strong>ねらう</strong>　画面を左右にドラッグ。右上の地図を押すと、コースを上から見られるよ'),
        step(2, '<strong>えらぶ</strong>　▲▼でクラブを交換。はじめから、ちょうどいいクラブを持っているよ'),
        step(3, '<strong>しっぽをタップ！</strong>　ゲージが伸びはじめる'),
        step(4, '<strong>強さでタップ！</strong>　青い旗の印が、ピンまで届く強さ'),
        step(5, '<strong>ハートでタップ！</strong>　戻ってきた針が、つけねのハートに重なった瞬間が「ブヒット！」。早いと左へ、遅いと右へ曲がるよ'),
      ),
      h('h3', 'グリーンでは'),
      h('p', { style: 'font-size:14.500px;line-height:1.7' }, '小さな足あとは「下り坂」へ歩いていくよ。青はゆるやか、赤は急。のぼりは強め、くだりは弱めに。'),
      h('h3', 'おやつショット'),
      h('p', { style: 'font-size:14.500px;line-height:1.7' }, 'ほねクッキーを使うと1割ほど遠くへ飛ぶ。「ブヒット！」で打てば減らないよ。バーディー以上でひとつもらえる。'),
      ...(touch ? [] : [h('h3', 'キーボード'), h('p.keys', h('kbd', 'スペース'), ' スイング　', h('kbd', '← →'), ' ねらい　', h('kbd', '↑ ↓'), ' クラブ　', h('kbd', 'M'), ' 地図　', h('kbd', 'S'), ' 回転　', h('kbd', 'T'), ' おやつ　', h('kbd', 'Esc'), ' メニュー')]),
      h('div.foot', { style: 'padding-top:18px' }, btn('わかった！', 'coral.wide', () => done(), { 'data-back': '1' })))),
  );
}

// ---------------------------------------------------------------- きろく

export function recordsScreen(app: App): Promise<void> {
  const d = app.store.data;
  const st = d.stats;
  const fact = (name: string, v: string | number): HTMLElement => h('div', name, h('b', v));
  const best = (back: boolean, diff: Difficulty): string => {
    const v = d.best[`${back ? 'b' : 'f'}-${diff}`];
    return v === undefined ? '−' : toPar(v);
  };
  const cell = (key: string, par: number): HTMLElement => {
    const v = d.holeBest[key];
    const c = v === undefined ? '' : v - par <= -2 ? '.eg' : v === par - 1 ? '.bd' : v === par + 1 ? '.bg' : v > par ? '.db' : '';
    return h(`td.s${c}`, h('i', v ?? ''));
  };
  const diffs = ['easy', 'normal', 'hard'] as const;
  const sides = d.backOpen ? [false, true] : [false];
  return ask<void>(app, (done) =>
    h('div.screen.dim', h('div.sheet.stitch',
      h('h2', 'きろく'),
      h('div.facts', fact('最長ショット', st.longest ? `${Math.round(st.longest)}y` : '−'), fact('最長パット', st.longestPutt ? `${st.longestPutt.toFixed(1)}m` : '−'), fact('ブヒット', st.perfect)),
      h('div.facts', fact('バーディー', st.birdie), fact('イーグル', st.eagle), fact('ホールインワン', st.ace)),
      h('div.facts', fact('ラウンド', st.rounds), fact('ワンパット', st.onePutt), fact('カップ優勝', st.cups)),
      h('h3', '9ホールの自己ベスト'),
      h('table.sc', h('tr', h('th.nm', 'コース'), ...diffs.map((k) => h('th', DIFF_NAME[k]))), ...sides.map((b) => h('tr', h('th.nm', b ? 'うら面' : 'おもて面'), ...diffs.map((k) => h('td', best(b, k)))))),
      h('h3', 'ホールごとの最少打数'),
      h('table.sc', h('tr', h('th.nm', 'ホール'), ...HOLES.map((x) => h('th', x.no))), h('tr', h('th.nm', 'PAR'), ...HOLES.map((x) => h('td', x.par))),
        ...sides.map((b) => h('tr', h('th.nm', b ? 'うら面' : 'おもて面'), ...HOLES.map((x) => cell(`${b ? 'b' : 'f'}-${x.no}`, x.par))))),
      h('div.foot', { style: 'padding-top:18px' }, btn('とじる', 'coral.wide', () => done(), { 'data-back': '1' })))),
  );
}

/** 大会の前の顔ぶれ紹介 */
export function cupIntro(app: App): Promise<boolean> {
  return ask<boolean>(app, (done) =>
    h('div.screen.dim', h('div.sheet.stitch.center',
      h('h2', 'もこもこカップ'),
      h('p.sub', { style: 'margin-bottom:12px' }, `9ホール・PAR ${COURSE_PAR} の一発勝負`),
      h('div.ranks', ...RIVALS.map((r) => h('div.rank', { style: 'grid-template-columns:36px 1fr' }, h('span.f', { html: face(r.kind) }), h('span.w', r.name, h('small', { style: 'display:block;font:700 12px/1.3 var(--body);color:var(--ink2)' }, r.line))))),
      h('div.foot', btn('しゅつじょう！', 'coral.big.wide', () => done(true))))),
  );
}
