import { it } from 'vitest';
import { expectPlayable } from './play';

// 自動プレイで最後まで回れること（ファイルを分けて並列に走らせる）
it.each([4,5,6])('%i番ホールは上手に打てばパー+1以内で回れる', (no) => expectPlayable(no, 1), 60000);
it.each([4,5,6])('%i番ホール（うら面）も同じく回れる', (no) => expectPlayable(no, -1), 60000);
