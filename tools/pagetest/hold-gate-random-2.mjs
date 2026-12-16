// The second 100 of hold-gate-random.mjs's 200 random pairs of slk's
// moves (holdwalk/gate.mjs).
import { random, walk } from './holdwalk/gate.mjs';
import { done, deadlineIn } from './lib.mjs';

deadlineIn(1_200_000);
await walk(random(200, 7).slice(100), 100);
done();
