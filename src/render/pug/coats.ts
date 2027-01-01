export interface Coat {
  id: string;
  name: string;
  coat: number;
  belly: number;
  mask: number;
  ear: number;
  /** パッチワーク柄などの特別な塗り分け */
  pattern?: 'patch' | 'stars';
  swatch: string;
}

export const COATS: readonly Coat[] = [
  { id: 'fawn', name: 'フォーン', coat: 0xe9c08c, belly: 0xfae6c4, mask: 0x46352f, ear: 0x35282a, swatch: '#e9c08c' },
  { id: 'black', name: 'くろ', coat: 0x47404a, belly: 0x5d5560, mask: 0x2e2930, ear: 0x29242b, swatch: '#47404a' },
  { id: 'apricot', name: 'アプリコット', coat: 0xeda566, belly: 0xfbdcb4, mask: 0x5a3626, ear: 0x472a22, swatch: '#eda566' },
  { id: 'silver', name: 'シルバー', coat: 0xc8c6c8, belly: 0xefedea, mask: 0x4d484e, ear: 0x3b373d, swatch: '#c8c6c8' },
  { id: 'sakura', name: 'さくら', coat: 0xf6b9c6, belly: 0xffe6ea, mask: 0x9a5468, ear: 0x8a4a5e, swatch: '#f6b9c6' },
  { id: 'mint', name: 'ミント', coat: 0xa4dcc6, belly: 0xe7f8ee, mask: 0x3f6d66, ear: 0x35605a, swatch: '#a4dcc6' },
  { id: 'patch', name: 'パッチワーク', coat: 0xf0d3a4, belly: 0xfff0d6, mask: 0x5a4250, ear: 0x6c6fae, pattern: 'patch', swatch: 'linear-gradient(135deg,#f2b8a0 0 33%,#9fd0c4 33% 66%,#f4d488 66%)' },
  { id: 'night', name: 'よぞら', coat: 0x4b56a0, belly: 0x8f9ad8, mask: 0x262c5c, ear: 0x20264f, pattern: 'stars', swatch: 'linear-gradient(135deg,#4b56a0 60%,#f7e3a1 60% 66%,#4b56a0 66%)' },
];

export const coatById = (id: string): Coat => COATS.find((c) => c.id === id) ?? COATS[0]!;
