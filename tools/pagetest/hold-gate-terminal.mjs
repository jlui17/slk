// The gate's question for moves by his key in slk's terminal (W3): each
// move alone, with a key of his in the quiet after it, with slk's counter
// pinned, and from a key before his last act in the page
// (holdwalk/gate.mjs).
import { cells, walk } from './holdwalk/gate.mjs';
import { done, deadlineIn } from './lib.mjs';

deadlineIn(1_200_000);
await walk(cells.terminal, 60);
done();
