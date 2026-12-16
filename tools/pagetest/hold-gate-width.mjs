// The gate's question for his window's width (W7): it moves his keys
// from the channel to the thread's column, under a layer he opened
// there (All keys, the jump box, a form, the emoji picker, the More menu)
// or none, alone or with slk changing the part under it before or after,
// and text that comes with no key after the hold for the size
// (holdwalk/gate.mjs).
import { cells, walk } from './holdwalk/gate.mjs';
import { done, deadlineIn } from './lib.mjs';

deadlineIn(900_000);
await walk(cells.width, 62);
done();
