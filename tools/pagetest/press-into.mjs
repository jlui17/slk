// His press into every part slk can show or change while his keys are
// elsewhere: the two columns, slk's views over the channel's column, the
// Inbox, the pins, the list and a form (pressinto/walk.mjs says what is
// checked).
//
//   node tools/pagetest/press-into.mjs
import { deadlineIn } from './lib.mjs';
import { walk } from './pressinto/walk.mjs';

deadlineIn(3_600_000);
await walk([
  "the thread's column", "the channel's column",
  "slk's drafts view", "slk's apphome view", "slk's activity view", "slk's threads view",
  'the Inbox', 'the pins', 'the list', 'a form',
]);
// page-test: areas=hold-press
