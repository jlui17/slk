// way-in: the entries no test of this wave can hold. Two doors are
// missing. A browser: what Chrome keeps, sends and shows is seen only in
// Chrome, and this wave makes no page checks; the server's half of these
// rules is held by hand in http.test.mjs. And the launch tools: the
// launcher's gui and the Mac's bridge start slk on the reader's own state
// and listen on the Mac, which no test may do, and the harness has no
// door to a tool's command line.
import { behavior } from '../../harness/behavior.mjs';

behavior.todo('way-in/chrome-token-leaves-the-address', 'Chrome that opens the way in lands on the short address and shows the page; the tab\'s history holds the short address and not the way in; Chrome keeps the cookie (host-only, HttpOnly, Secure, SameSite=Strict, about 400 days) and the page\'s script cannot read it; the page runs in a secure context; the token is nowhere in the page\'s text, its address, its referrer or the addresses of its requests',
  'needs Chrome, and this wave makes no page checks: what a browser keeps of a redirect and of a cookie is seen only in the browser. By hand, way-in/way-in-sets-cookie-and-redirects holds what the server answers.');

behavior.todo('way-in/page-works-at-the-short-address', 'at the short address in Chrome, a key that acts, a line typed into the session\'s box, a click on Continue and a copy each go to the app\'s name as the page\'s own request (same origin, the app\'s exact Origin, the cookie) and are taken, and the copied text is on the clipboard',
  'needs Chrome, and this wave makes no page checks: the keys, the click, the clipboard and what Chrome puts in Origin are the page\'s. By hand, way-in/cookie-serves-the-app-at-root and way-in/app-write-needs-exact-origin hold what the server takes.');

behavior.todo('way-in/another-local-page-gets-nothing', 'another page in the Chrome that holds the app\'s cookie, served from the app\'s name at another port or from another *.localhost name, gets nothing from the app by a picture, a script, a request with or without the cookie, an event stream or a form POST: none is served, nothing reaches slk, and from the same name at another port its requests carry the cookie, say same-site and are refused with 403',
  'needs Chrome, and this wave makes no page checks: which requests of another local page Chrome sends the cookie with, and what it says of them, is seen only in Chrome. By hand, way-in/only-the-pages-own-requests and way-in/app-write-needs-exact-origin hold the server\'s refusals.');

behavior.todo('way-in/link-on-a-web-page-is-not-found', 'a link on a web page of another site to the short address or to the way in, followed in the Chrome that holds the app\'s valid cookie, shows not found, because the navigation carries no cookie; the same address typed into the address bar, opened from a bookmark or from another app shows the page',
  'needs Chrome, and this wave makes no page checks: whether a navigation from another site carries a SameSite=Strict cookie is Chrome\'s to say. By hand, way-in/no-cookie-is-not-found holds that a request without the cookie is not found.');

behavior.todo('way-in/notice-when-slk-stops', 'within 2 s of slk stopping, the open page shows at its top "slk stopped. This page comes back when slk does; until then nothing you press is sent."; while slk runs there is no such notice',
  'needs Chrome, and this wave makes no page checks: the notice is drawn by the page\'s script.');

behavior.todo('way-in/notice-moves-nothing-and-takes-presses', 'the notice that slk stopped moves no control of the page as it shows or goes; a click on it does nothing and does not reach the control under it; a click on that control right after the notice goes waits the still time first',
  'needs Chrome, and this wave makes no page checks: where the page\'s controls are and where a click lands are the page\'s.');

behavior.todo('way-in/nothing-sent-while-slk-is-down', 'while the page shows the notice that slk stopped and something still accepts connections at slk\'s address, a key that acts sends no request and a toast says "slk is not running, so nothing was sent."; once slk is back nothing pressed in between reaches it, and the same key pressed after that sends once',
  'needs Chrome, and this wave makes no page checks: the keys are pressed in the page, and it is the page\'s script that holds them back.');

behavior.todo('way-in/address-answers-as-something-else', 'when the address answers the page\'s dial with 404 after slk stopped (slk is back under a new token, or another program holds the port), the page stops dialing and the notice says "slk no longer answers at this address. Open the page again from slk once it runs."',
  'needs Chrome, and this wave makes no page checks: the dialing and the notice are the page\'s script\'s.');

behavior.todo('way-in/launch-port-per-role', 'the launcher\'s gui puts the user role\'s app at the host config\'s [gui] port (7740 when unset or out of range) and the agent role\'s at a free port, or at SLK_GUI_PORT when that is set; an agent launch whose SLK_GUI_PORT equals the user role\'s port, or is not a plain number, is refused before anything starts',
  'no door: this is what the launcher and the Mac\'s bridge do, tools a behaviour test may not run (they start slk on the reader\'s own state and listen on the Mac); the harness starts slk gui itself and has no door to a tool\'s command line');

behavior.todo('way-in/launch-stops-when-port-is-taken', 'the launcher\'s gui, when another program listens at the app\'s port on the Mac (at 127.0.0.1, at ::1 or at every address) and the port is still taken after 10 s, exits before slk starts, saying "slk gui: localhost:<port> is taken: slk gui runs already, or another program holds the port ([gui] port in config.toml names another)"; when the port is let go within the 10 s it takes the port and starts; the Mac listens for the app at 127.0.0.1 and ::1 only',
  'no door: this is what the launcher and the Mac\'s bridge do, tools a behaviour test may not run (they start slk on the reader\'s own state and listen on the Mac); the harness starts slk gui itself and has no door to a tool\'s command line');

behavior.todo('way-in/restart-with-open-tab-takes-port-at-once', 'the app started again at once after it ran with a browser tab connected, so that only connections already closed hold the Mac\'s port, takes the port within a second and not after the 30 s the system keeps such connections; a port another program really listens at is still refused',
  'no door: this is what the launcher and the Mac\'s bridge do, tools a behaviour test may not run (they start slk on the reader\'s own state and listen on the Mac); the harness starts slk gui itself and has no door to a tool\'s command line');

behavior.todo('way-in/page-urls-opened-off-the-command-line', 'a link slk in a container wrote into the launch\'s spool is opened by osascript reading open location "<url>" on stdin, with - as its only argument, when it is an address of slk\'s own page (http://localhost:<port>/… or an app name in any letter case), so the token is in no argument list; any other link, the ones that only look like the app\'s included, goes to open as an argument; a spool file that is not UTF-8 is dropped and the links after it still open',
  'no door: this is what the launcher and the Mac\'s bridge do, tools a behaviour test may not run (they start slk on the reader\'s own state and listen on the Mac); the harness starts slk gui itself and has no door to a tool\'s command line. In a container, way-in/opens-browser-at-start and way-in/token-in-no-output hold slk\'s half: the way in goes into the spool\'s file and into no command line.');
