// His press into the Inbox, the pins, the list and a form after slk changed them
// (pressinto/walk.mjs says what is checked).
//
//   node tools/pagetest/press-into-other-parts.mjs
import { deadlineIn } from './lib.mjs';
import { walk } from './pressinto/walk.mjs';

deadlineIn(2_400_000);
await walk(['the Inbox', 'the pins', 'the list', 'a form']);
