// themes-and-looks: entries no door reaches yet.
import { behavior } from '../../harness/behavior.mjs';

behavior.todo('themes-and-looks/settings-a-page-may-never-change', 'a page\'s write of the permission mode of a session, Claude in Chrome, a session\'s command or folder, the trusted image hosts, the port, or any key whose name holds command, token, api_key, secret, password, port or permission is refused: none of them is a setting', 'not written: Settings and the request that writes a setting (set-setting) came to main after this file. By hand: the action posted with each such key, and its refusal.');

behavior.todo('themes-and-looks/add-theme-writes-one-file', 'a theme file given to the page is checked by the rules of a file in the folder and written, those bytes, as <id>.json in page-themes of slk\'s own config folder and nowhere else; a name that is not a plain allowed file name, an id that exists, a full folder or a file that breaks a rule writes nothing and says why', 'not written: the add-theme request came to main after this file. By hand: the action posted with a file\'s name and text, and what the folder holds then.');
