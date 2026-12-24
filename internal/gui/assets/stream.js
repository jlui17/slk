// The notice that slk stopped: while the page's event stream is down (its
// slk quit or restarts) the page says so, and sends slk nothing. The
// browser redials the stream by itself; when slk answers again the notice
// goes, and what the page shows catches up (page.js, pull). The notice
// sits over the page out of the layout, so it moves no control; a press
// on it lands on it and does nothing, as on the hold's banner, and what it
// hid is new to the pointer when it goes (page.js, measure). Its words are
// short enough for one line in a 520 px window: on two it reaches below
// the header, over the first row under it.
//
// The notice that slk was updated: each commit event names slk's build
// (build.go), and the frame names the build that served it. A tab left
// open over a restart into another build still runs the old build's
// scripts on the new build's parts, so once an event names another build
// the page says so, with a button that reloads it, and keeps working: it
// never reloads by itself. It sits where the notice that slk stopped sits
// and stays until he reloads, but for three cases, in which it is hidden:
// while slk is stopped that notice has the place; while his keys are held
// (page.js, startHold) nothing but the hold's banner and the key line
// takes a press, so a button would only look pressable beside "Go on";
// and while he types in a box that lies under it.
//
// Its names stay inside it: every script shares one global scope.
(() => {
  const notice = document.createElement('div');
  notice.id = 'stream-down';
  notice.setAttribute('role', 'status');
  notice.hidden = true;
  const says = {
    // The browser redials: the page comes back by itself.
    down: 'slk stopped. Until it is back, nothing you press is sent.',
    // The address answered, but not as slk (another token, another
    // program): the browser stops redialing.
    gone: 'slk no longer answers at this address. Open the page again from slk.',
  };
  let down = false;

  const updated = document.createElement('div');
  updated.id = 'page-updated';
  updated.setAttribute('role', 'status');
  updated.hidden = true;
  const reload = document.createElement('button');
  reload.type = 'button';
  reload.textContent = 'Reload page';
  reload.addEventListener('click', () => location.reload());
  updated.append('slk was updated.', reload);
  // loaded is the build that served this page, build the one slk's last
  // commit event named.
  const loaded = document.querySelector('meta[name="build"]')?.content || '';
  let build = loaded;
  // box is where the notice shows, kept from when it last showed (it is
  // fixed to the window, so only a resize changes it): measuring it anew
  // would mean showing it.
  let box = null;
  const typesUnder = () => {
    const f = document.activeElement;
    if (!f?.matches?.('textarea, input')) return false;
    if (!box) {
      updated.hidden = false;
      box = updated.getBoundingClientRect();
    }
    const r = f.getBoundingClientRect();
    return r.left < box.right && r.right > box.left && r.top < box.bottom && r.bottom > box.top;
  };
  const showUpdated = () => {
    const hide = down || build === loaded || slk.holding() || typesUnder();
    if (updated.hidden !== hide) updated.hidden = hide;
  };
  for (const on of ['focusin', 'focusout']) document.addEventListener(on, showUpdated);
  // The notice's button is a row of the list of actions (slk.runnable)
  // while slk is up as another build, also where the notice is hidden
  // under the field he types in, as the list's own field may be.
  slk.more((place) => (place === 'everywhere' && !down && build !== loaded ? [{ label: 'Reload the page', run: () => location.reload() }] : []));
  addEventListener('resize', () => {
    box = null;
    showUpdated();
  });
  document.addEventListener('scroll', showUpdated, { capture: true, passive: true });
  // leaving: the page itself goes away (a reload, a closed tab). The
  // browser then closes the stream before pagehide, which is no sign that
  // slk stopped: the draft writes on their way and the one pagehide makes
  // (box.js) must still go, or the last thing typed is lost.
  let leaving = false;
  // A beforeunload does not always end in the page going (a link the
  // browser hands to another program, a download). The page stayed when
  // it is still here staysAfter ms later, when the reader types or
  // presses a key, and when it shows again. A longer staysAfter only
  // delays the writes of a page that stayed, which box.js holds while
  // the page is leaving; a shorter one gives a page that is slow to go
  // back to writing as if it stayed, which pagehide then marks again.
  const staysAfter = 2000;
  let stays = 0;
  const onStayed = [];
  const stayed = () => {
    clearTimeout(stays);
    if (!leaving) return;
    leaving = false;
    for (const resume of onStayed.splice(0)) resume();
  };
  addEventListener('beforeunload', () => {
    leaving = true;
    clearTimeout(stays);
    stays = setTimeout(stayed, staysAfter);
  });
  // A page can go with no beforeunload, and after typing cleared the
  // mark: pagehide sets it too.
  addEventListener('pagehide', () => {
    clearTimeout(stays);
    leaving = true;
  });
  addEventListener('pageshow', stayed);
  addEventListener('input', stayed, true);
  addEventListener('keydown', stayed, true);
  slk.leaving = () => leaving;
  // stayed settles once the page is not leaving: at once, or when a page
  // that was leaving stayed. It never settles for a page that goes.
  slk.stayed = () => (leaving ? new Promise((resume) => onStayed.push(resume)) : Promise.resolve());

  // streamDown says whether slk.post may not send now: the stream is down.
  // slk.post still lets through the writes the page makes as it goes away.
  slk.streamDown = () => down;
  slk.streamDownText = 'slk is not running, so nothing was sent.';

  // watchStream follows the page's event stream (page.js makes it).
  slk.watchStream = (events) => {
    events.addEventListener('error', () => {
      if (leaving) return;
      down = true;
      notice.textContent = events.readyState === EventSource.CLOSED ? says.gone : says.down;
      notice.hidden = false;
      showUpdated();
    });
    events.addEventListener('open', () => {
      down = false;
      notice.hidden = true;
      showUpdated();
    });
    // A commit event with no build is of a slk older than this page:
    // another build too.
    events.addEventListener('commit', (e) => {
      build = JSON.parse(e.data).build ?? '';
      showUpdated();
    });
  };

  document.addEventListener('DOMContentLoaded', () => {
    document.body.append(notice, updated);
    // The hold's banner shows and goes as his keys are held and let go.
    new MutationObserver(showUpdated).observe(document.getElementById('held'), { attributes: true, attributeFilter: ['hidden'] });
  });
})();
