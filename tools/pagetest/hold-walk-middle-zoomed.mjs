// The generated check of "an act is judged at its ends" (holdwalk/middle.mjs)
// at zoomed. Invented content.
import { walk } from './holdwalk/middle.mjs';
import { deadlineIn, done } from './lib.mjs';

deadlineIn(3_000_000);
await walk('zoomed');
done();
