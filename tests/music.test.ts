import { describe, expect, it } from 'vitest';
import { SCORES, arrange, chord, fingering, pitch, readChords, readMelody, type Tune } from '../src/audio/music';

const tunes = Object.keys(SCORES) as Tune[];

describe('曲', () => {
  it('音とコードの名前を読める', () => {
    expect(pitch('A4')).toBe(69);
    expect(pitch('Bb5')).toBe(82);
    expect(pitch('F#5')).toBe(78);
    expect([...chord('Am7').tones].sort((a, b) => a - b)).toEqual([0, 4, 7, 9]);
    expect(() => chord('Hx')).toThrow();
  });

  it('ウクレレの押さえ方が、本物と同じになる', () => {
    // 弦は G C E A の順。C は 0003、F は 2010、G7 は 0212
    expect(fingering(chord('C'))).toEqual([67, 60, 64, 72]);
    expect(fingering(chord('F'))).toEqual([69, 60, 65, 69]);
    expect(fingering(chord('G7'))).toEqual([67, 62, 65, 71]);
  });

  it.each(tunes)('%s: 小節の長さがそろい、コードの数と合う', (name) => {
    const s = SCORES[name];
    for (const p of s.parts) {
      const ch = readChords(p.chords);
      const notes = readMelody(p.melody, s.beats * 2);
      const bars = p.melody.split('|').length;
      expect(bars).toBe(ch.length);
      for (const n of notes) {
        expect(n.m).toBeGreaterThanOrEqual(pitch('G4'));
        expect(n.m).toBeLessThanOrEqual(pitch('F6'));
      }
    }
    for (const k of Object.values(s.drums)) expect(k).toHaveLength(s.beats * 2);
    expect(s.bass.pat).toHaveLength(s.beats * 2);
    if (s.uke) expect(s.uke.pat).toHaveLength(s.beats * 2);
  });

  it.each(tunes)('%s: 長くのばす音は、コードから半音でぶつからない', (name) => {
    const s = SCORES[name];
    const bad: string[] = [];
    for (const [pi, p] of s.parts.entries()) {
      const ch = readChords(p.chords);
      const steps = s.beats * 2;
      for (const n of readMelody(p.melody, steps)) {
        if (n.len < 2) continue;
        const list = ch[Math.floor(n.at / steps)]!;
        const c = list[Math.min(list.length - 1, Math.floor(((n.at % steps) / steps) * list.length))]!;
        const pc = n.m % 12;
        // コードの音の半音上にある長い音は、にごって聞こえる（7の音の上の 9 度などは別）
        if (!c.tones.includes(pc) && c.tones.some((t) => (t + 1) % 12 === pc)) bad.push(`${pi}-${Math.floor(n.at / steps) + 1}小節 ${pc}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it.each(tunes)('%s: 音のならびが、ループの長さにおさまる', (name) => {
    const { events, len } = arrange(SCORES[name]);
    expect(len).toBeGreaterThan(28);
    expect(len).toBeLessThan(90);
    expect(events.length).toBeGreaterThan(100);
    for (let i = 1; i < events.length; i++) expect(events[i]!.t).toBeGreaterThanOrEqual(events[i - 1]!.t);
    expect(events.at(-1)!.t).toBeLessThan(len);
    for (const e of events) expect(Number.isFinite(e.t + e.g + e.m + e.d)).toBe(true);
  });
});
