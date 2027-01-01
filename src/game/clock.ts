/** 遊びの途中でやめた・やり直したことを、待っている処理ぜんぶに知らせる */
export class Quit extends Error {
  constructor(readonly why: 'quit' | 'redo') {
    super(why);
  }
}

interface Job {
  test: () => boolean;
  ok: () => void;
  ng: (e: unknown) => void;
}

/** ゲームの中の時計。毎フレーム進み、「〜まで待つ」を await で書けるようにする */
export class Clock {
  now = 0;
  dt = 0;
  private jobs: Job[] = [];

  /** 条件がそろうまで、毎フレーム確かめながら待つ */
  until(test: () => boolean): Promise<void> {
    return new Promise((ok, ng) => this.jobs.push({ test, ok, ng }));
  }
  wait(sec: number): Promise<void> {
    const at = this.now + sec;
    return this.until(() => this.now >= at);
  }
  next(): Promise<void> {
    return this.until(() => true);
  }
  /** sec 秒かけて 0→1 と変わる値を、毎フレーム f に渡す */
  tween(sec: number, f: (u: number) => void): Promise<void> {
    const t0 = this.now;
    return this.until(() => {
      const u = sec <= 0 ? 1 : Math.min(1, (this.now - t0) / sec);
      f(u);
      return u >= 1;
    });
  }

  step(dt: number): void {
    this.dt = dt;
    this.now += dt;
    const run = this.jobs;
    this.jobs = [];
    for (const j of run) {
      try {
        if (j.test()) j.ok();
        else this.jobs.push(j);
      } catch (e) {
        j.ng(e);
      }
    }
  }

  abort(why: 'quit' | 'redo'): void {
    const run = this.jobs;
    this.jobs = [];
    for (const j of run) j.ng(new Quit(why));
  }
}
