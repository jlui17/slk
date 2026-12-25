// list: entries the harness cannot test yet, each with the door it
// waits for.
import { behavior } from '../../harness/behavior.mjs';

behavior.todo('list/switch-carries-nothing-across', 'when slk switches to another workspace, every part the page shows is the new workspace\'s, and no box text, selection, card or cover of the workspace left is on the page', 'needs the door two workspaces: a world holds one, so slk has none to switch to');
behavior.todo('list/profile-closes-on-a-workspace-switch', 'when slk switches workspace, or slk drops the card, an open card closes on the page, so its Message button cannot open a conversation in the wrong workspace', 'needs the door two workspaces: a world holds one, so slk has none to switch to');
