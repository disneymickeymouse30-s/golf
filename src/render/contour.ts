/**
 * 距離グリッドから境界線（等値線）を取り出し、等間隔の点に並べ直す。
 * 縫い目やまち針をエリアの縁に沿って置くために使う。
 */
export function contours(
  data: Float32Array,
  nx: number,
  nz: number,
  iso: number,
  step: number,
): Float32Array[] {
  const segA: number[] = [];
  const segB: number[] = [];
  const px: number[] = [];
  const pz: number[] = [];
  const ids = new Map<number, number>();
  const link: number[][] = [];
  // 格子の辺1本につき交点は1つ。辺の番号で点を共有する
  const point = (i0: number, j0: number, i1: number, j1: number, horizontal: boolean): number => {
    const key = (j0 * nx + i0) * 2 + (horizontal ? 0 : 1);
    const e = ids.get(key);
    if (e !== undefined) return e;
    const a = data[j0 * nx + i0]! - iso;
    const b = data[j1 * nx + i1]! - iso;
    const t = a / (a - b);
    const n = px.length;
    px.push(i0 + (i1 - i0) * t);
    pz.push(j0 + (j1 - j0) * t);
    link.push([]);
    ids.set(key, n);
    return n;
  };
  for (let j = 0; j + step < nz; j += step) {
    for (let i = 0; i + step < nx; i += step) {
      const a = data[j * nx + i]! < iso ? 1 : 0;
      const b = data[j * nx + i + step]! < iso ? 1 : 0;
      const c = data[(j + step) * nx + i + step]! < iso ? 1 : 0;
      const d = data[(j + step) * nx + i]! < iso ? 1 : 0;
      const code = a | (b << 1) | (c << 2) | (d << 3);
      if (code === 0 || code === 15) continue;
      const top = (): number => point(i, j, i + step, j, true);
      const right = (): number => point(i + step, j, i + step, j + step, false);
      const bottom = (): number => point(i, j + step, i + step, j + step, true);
      const left = (): number => point(i, j, i, j + step, false);
      const add = (p: number, q: number): void => {
        segA.push(p);
        segB.push(q);
        link[p]!.push(q);
        link[q]!.push(p);
      };
      switch (code) {
        case 1:
        case 14:
          add(left(), top());
          break;
        case 2:
        case 13:
          add(top(), right());
          break;
        case 3:
        case 12:
          add(left(), right());
          break;
        case 4:
        case 11:
          add(right(), bottom());
          break;
        case 6:
        case 9:
          add(top(), bottom());
          break;
        case 7:
        case 8:
          add(left(), bottom());
          break;
        case 5:
          add(left(), top());
          add(right(), bottom());
          break;
        case 10:
          add(top(), right());
          add(left(), bottom());
          break;
        default:
          break;
      }
    }
  }
  const used = new Uint8Array(px.length);
  const out: Float32Array[] = [];
  const walk = (start: number): void => {
    const line: number[] = [];
    let prev = -1;
    let cur = start;
    for (;;) {
      used[cur] = 1;
      line.push(px[cur]!, pz[cur]!);
      const next = link[cur]!.find((n) => n !== prev && !used[n]);
      if (next === undefined) {
        // 輪になっていたら閉じる
        if (line.length > 6 && link[cur]!.includes(start) && cur !== start) line.push(px[start]!, pz[start]!);
        break;
      }
      prev = cur;
      cur = next;
    }
    if (line.length >= 6) out.push(Float32Array.from(line));
  };
  for (let i = 0; i < px.length; i++) if (!used[i] && link[i]!.length === 1) walk(i);
  for (let i = 0; i < px.length; i++) if (!used[i]) walk(i);
  return out;
}

/** 折れ線の上を一定間隔で進み、位置と向きを返す */
export function along(
  line: Float32Array,
  spacing: number,
  fn: (x: number, z: number, tx: number, tz: number) => void,
): void {
  let total = 0;
  const n = line.length / 2;
  for (let i = 1; i < n; i++) total += Math.hypot(line[i * 2]! - line[i * 2 - 2]!, line[i * 2 + 1]! - line[i * 2 - 1]!);
  const count = Math.max(1, Math.round(total / spacing));
  const gap = total / count;
  let want = gap / 2;
  let done = 0;
  for (let i = 1; i < n; i++) {
    const ax = line[i * 2 - 2]!;
    const az = line[i * 2 - 1]!;
    const bx = line[i * 2]!;
    const bz = line[i * 2 + 1]!;
    const l = Math.hypot(bx - ax, bz - az);
    if (l < 1e-6) continue;
    while (want <= done + l) {
      const t = (want - done) / l;
      fn(ax + (bx - ax) * t, az + (bz - az) * t, (bx - ax) / l, (bz - az) / l);
      want += gap;
    }
    done += l;
  }
}
