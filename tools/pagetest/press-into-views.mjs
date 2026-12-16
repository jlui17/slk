// His press into slk's views over the channel's column after slk showed them
// (pressinto/walk.mjs says what is checked).
//
//   node tools/pagetest/press-into-views.mjs
import { deadlineIn } from './lib.mjs';
import { walk } from './pressinto/walk.mjs';

deadlineIn(2_400_000);
await walk(["slk's drafts view", "slk's apphome view", "slk's activity view", "slk's threads view"]);
