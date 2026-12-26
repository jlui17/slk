// The page's choke points, read from its scripts without a browser: what
// may move the cursor, the selection or the keyboard, and where a token
// may come from, is written in one place each (page.js "The reader's
// act", "The cursor"; select.js), and a script that does it anywhere else
// fails here. Run on another copy of the assets with PAGE_TEST_ASSETS.
//
// The rules are in static/, a file for each group, run in name order: a new
// rule goes in its group's file, or in a new file there.
import fs from 'node:fs';
import path from 'node:path';
import { done, here } from './lib.mjs';

for (const f of fs.readdirSync(path.join(here, 'static')).sort()) await import(`./static/${f}`);

done();
// page-test: fast gate areas=hold-press,server
