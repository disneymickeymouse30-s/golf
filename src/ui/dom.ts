type Child = Node | string | number | null | false | undefined;
type Props = Record<string, unknown>;

/** 要素を作る。h('button.btn.coral', { onclick }, 'あそぶ') */
export function h<T extends HTMLElement = HTMLElement>(spec: string, props?: Props | Child, ...kids: Child[]): T {
  const [tag, ...cls] = spec.split('.');
  const el = document.createElement(tag || 'div') as unknown as T;
  if (cls.length) el.className = cls.join(' ');
  if (props !== undefined && props !== null && props !== false && typeof props === 'object' && !(props instanceof Node)) {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
      else if (k === 'style') el.style.cssText = String(v);
      else if (k === 'html') el.innerHTML = String(v);
      else if (k in el && k !== 'list' && typeof v !== 'string') (el as unknown as Props)[k] = v;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  } else if (props !== undefined) kids.unshift(props as Child);
  add(el, ...kids);
  return el;
}

export function add(el: Element, ...kids: Child[]): void {
  for (const k of kids) {
    if (k === null || k === undefined || k === false) continue;
    el.append(k instanceof Node ? k : String(k));
  }
}

const S = (vb: string, body: string, cls = ''): string =>
  `<svg viewBox="${vb}" aria-hidden="true"${cls ? ` class="${cls}"` : ''}>${body}</svg>`;

const PAW =
  '<ellipse cx="32" cy="41" rx="14.5" ry="12.5"/><ellipse cx="12.5" cy="29" rx="6" ry="8" transform="rotate(-28 12.5 29)"/><ellipse cx="24.5" cy="17" rx="6.3" ry="8.6" transform="rotate(-8 24.5 17)"/><ellipse cx="39.5" cy="17" rx="6.3" ry="8.6" transform="rotate(8 39.5 17)"/><ellipse cx="51.5" cy="29" rx="6" ry="8" transform="rotate(28 51.5 29)"/>';

/** すべて手描きの図形。絵文字は機種で見た目が変わるので使わない */
export const ICONS = {
  paw: S('0 0 64 60', PAW),
  up: S('0 0 24 24', '<path d="M12 6l8 10H4z"/>'),
  down: S('0 0 24 24', '<path d="M12 18L4 8h16z"/>'),
  left: S('0 0 24 24', '<path d="M6 12L16 4v16z"/>'),
  right: S('0 0 24 24', '<path d="M18 12L8 20V4z"/>'),
  menu: S('0 0 24 24', '<path d="M5 7h14M5 12h14M5 17h14" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>'),
  close: S('0 0 24 24', '<path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>'),
  back: S('0 0 24 24', '<path d="M14.5 5L8 12l6.500 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>'),
  bone: S('0 0 64 40', '<path d="M14 6c-5 0-8 4-7 8-4 1-6 4-6 7 0 5 4 8 9 7 1 4 5 6 9 4 3-1 4-4 4-7h18c0 3 1 6 4 7 4 2 8 0 9-4 5 1 9-2 9-7 0-3-2-6-6-7 1-4-2-8-7-8-5 0-8 3-9 7H23c-1-4-4-7-9-7z"/>'),
  flag: S('0 0 24 24', '<path d="M6 3v18" stroke="currentColor" stroke-width="2.400" stroke-linecap="round"/><path d="M7.500 4l11 4.500-11 4.500z"/>'),
  lock: S('0 0 24 24', '<path d="M7 11V8a5 5 0 0110 0v3" fill="none" stroke="currentColor" stroke-width="2.600"/><rect x="5" y="10.500" width="14" height="10" rx="3"/>'),
  star: S('0 0 24 24', '<path d="M12 2.800l2.800 6 6.500.800-4.800 4.500 1.300 6.500L12 17.300 6.200 20.600l1.300-6.500L2.700 9.600l6.500-.8z"/>'),
  crown: S('0 0 64 48', '<path d="M6 42L4 12l15 12L32 4l13 20 15-12-2 30z"/>'),
  note: S('0 0 24 24', '<path d="M9 18V5l10-2v13" fill="none" stroke="currentColor" stroke-width="2.400"/><ellipse cx="6.500" cy="18" rx="3.200" ry="2.600"/><ellipse cx="16.500" cy="16" rx="3.200" ry="2.600"/>'),
  check: S('0 0 24 24', '<path d="M5 12.500l4.500 5L19 7" fill="none" stroke="currentColor" stroke-width="3.400" stroke-linecap="round" stroke-linejoin="round"/>'),
  swap: S('0 0 24 24', '<path d="M7 7h11l-3-3.500M17 17H6l3 3.500" fill="none" stroke="currentColor" stroke-width="2.600" stroke-linecap="round" stroke-linejoin="round"/>'),
} as const;

export const icon = (name: keyof typeof ICONS, cls = ''): HTMLElement => {
  const s = h(`i.ic${cls ? `.${cls}` : ''}`);
  s.innerHTML = ICONS[name];
  return s;
};

/** 布のボタン */
export function btn(label: string | Node, cls: string, onclick: (e: Event) => void, extra: Props = {}): HTMLButtonElement {
  return h<HTMLButtonElement>(`button.btn${cls ? `.${cls.replace(/ /g, '.')}` : ''}`, { type: 'button', onclick, ...extra }, label);
}

/** 顔のアイコン（名前の横や順位表で使う、簡単なぬいぐるみの顔） */
export function face(kind: string, color = '#e9c08c', dark = '#46352f'): string {
  const eye = (x: number): string => `<circle cx="${x}" cy="33" r="3.600" fill="#2b2220"/><circle cx="${x + 1.2}" cy="31.700" r="1.200" fill="#fff"/>`;
  const base = (c: string): string => `<circle cx="32" cy="34" r="22" fill="${c}"/>`;
  const body = ((): string => {
    switch (kind) {
      case 'shiba':
        return `<path d="M12 22L14 4l14 9zM52 22L50 4l-14 9z" fill="#d98c4a"/>${base('#e5a05c')}<ellipse cx="32" cy="43" rx="14" ry="10" fill="#fff3de"/>${eye(22)}${eye(42)}<ellipse cx="32" cy="39" rx="3.400" ry="2.400" fill="#2b2220"/>`;
      case 'dachs':
        return `${base('#8a5638')}<ellipse cx="9" cy="36" rx="7" ry="15" fill="#5f3826"/><ellipse cx="55" cy="36" rx="7" ry="15" fill="#5f3826"/><ellipse cx="32" cy="44" rx="10" ry="9" fill="#c98b5c"/>${eye(23)}${eye(41)}<ellipse cx="32" cy="40" rx="4" ry="3" fill="#2b2220"/>`;
      case 'cat':
        return `<path d="M11 26L12 5l17 9zM53 26L52 5l-17 9z" fill="#9aa4b8"/>${base('#aab4c6')}<path d="M26 14l2 8M32 12v9M38 14l-2 8" stroke="#7c879d" stroke-width="2.600" stroke-linecap="round"/>${eye(22)}${eye(42)}<path d="M29.500 39h5L32 42z" fill="#e88a95"/><path d="M6 36l10 2M6 43l10-1M58 36l-10 2M58 43l-10-1" stroke="#7c879d" stroke-width="1.600"/>`;
      case 'rabbit':
        return `<ellipse cx="22" cy="10" rx="6" ry="14" fill="#fff" stroke="#eadfd0"/><ellipse cx="42" cy="10" rx="6" ry="14" fill="#fff" stroke="#eadfd0"/><ellipse cx="22" cy="11" rx="2.800" ry="9" fill="#f9c6cf"/><ellipse cx="42" cy="11" rx="2.800" ry="9" fill="#f9c6cf"/>${base('#fffaf2')}${eye(23)}${eye(41)}<path d="M29.500 39h5L32 42z" fill="#e88a95"/><circle cx="17" cy="41" r="3.600" fill="#fbd0d4"/><circle cx="47" cy="41" r="3.600" fill="#fbd0d4"/>`;
      case 'bear':
        return `<circle cx="14" cy="16" r="9" fill="#a06f48"/><circle cx="50" cy="16" r="9" fill="#a06f48"/>${base('#b98355')}<ellipse cx="32" cy="42" rx="10" ry="8" fill="#ecd2ac"/>${eye(22)}${eye(42)}<ellipse cx="32" cy="39" rx="4" ry="2.800" fill="#3b2a22"/>`;
      case 'frog':
        return `<circle cx="18" cy="15" r="10" fill="#7cc06a"/><circle cx="46" cy="15" r="10" fill="#7cc06a"/>${base('#8ccf78')}<circle cx="18" cy="15" r="6" fill="#fff"/><circle cx="46" cy="15" r="6" fill="#fff"/><circle cx="19" cy="15" r="3.400" fill="#2b2220"/><circle cx="45" cy="15" r="3.400" fill="#2b2220"/><path d="M18 40q14 12 28 0" fill="none" stroke="#3f7d3c" stroke-width="3" stroke-linecap="round"/>`;
      case 'chick':
        return `<path d="M30 12q-4-8 2-10 0 5 4 9z" fill="#ffd95c"/>${base('#ffdf6b')}${eye(22)}${eye(42)}<path d="M27 38l10 0-5 6z" fill="#f59a3c"/><circle cx="15" cy="41" r="3.600" fill="#fbb9a0"/><circle cx="49" cy="41" r="3.600" fill="#fbb9a0"/>`;
      default:
        // パグ
        return `<path d="M8 26q-3-15 10-17l5 9zM56 26q3-15-10-17l-5 9z" fill="${dark}"/>${base(color)}<path d="M20 15q5 3 10 1M44 15q-5 3-10 1" stroke="${dark}" stroke-width="1.800" fill="none" opacity=".55" stroke-linecap="round"/><path d="M32 30c-13 0-17 8-15 15 2 6 8 9 15 9s13-3 15-9c2-7-2-15-15-15z" fill="${dark}"/><circle cx="20" cy="32" r="6" fill="#2b2220"/><circle cx="44" cy="32" r="6" fill="#2b2220"/><circle cx="21.800" cy="29.800" r="2.100" fill="#fff"/><circle cx="45.800" cy="29.800" r="2.100" fill="#fff"/><ellipse cx="32" cy="36.500" rx="4.600" ry="3.200" fill="#171213"/><path d="M32 40v4m0 0q-5 4-9 0m9 0q5 4 9 0" stroke="#171213" stroke-width="1.800" fill="none" stroke-linecap="round"/><path d="M29 46.500q3 7 6 0z" fill="#ef8795"/>`;
    }
  })();
  return S('0 0 64 60', body, 'face');
}
