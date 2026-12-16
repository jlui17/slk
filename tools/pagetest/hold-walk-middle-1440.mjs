// The generated check of "an act is judged at its ends" (holdwalk/middle.mjs)
// at 1440. Invented content.
import { walk } from './holdwalk/middle.mjs';
import { deadlineIn, done } from './lib.mjs';

deadlineIn(3_000_000);
await walk('1440');
done();
