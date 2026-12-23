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
  // leaving: the page itself goes away (a reload, a closed tab). The
  // browser then closes the stream before pagehide, which is no sign that
  // slk stopped: the draft writes on their way and the one pagehide makes
  // (box.js) must still go, or the last thing typed is lost.
  let leaving = false;
  addEventListener('beforeunload', () => (leaving = true));
  addEventListener('pageshow', () => (leaving = false));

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
    });
    events.addEventListener('open', () => {
      down = false;
      notice.hidden = true;
    });
  };

  document.addEventListener('DOMContentLoaded', () => document.body.append(notice));
})();
