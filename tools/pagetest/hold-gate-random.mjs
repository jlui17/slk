// The gate's question for 200 random pairs of slk's moves, drawn from a
// fixed seed: a key, two moves, one commit or one after another, slk's
// counter moving or pinned (holdwalk/gate.mjs). This file walks the
// first 100 and hold-gate-random-2.mjs the rest: the walk writes by key
// and by click and goes to the other column after each, and 200 cells
// run past the deadline.
import { random, walk } from './holdwalk/gate.mjs';
import { done, deadlineIn } from './lib.mjs';

deadlineIn(1_200_000);
await walk(random(200, 7).slice(0, 100), 100);
done();
