// themes-and-looks: a theme file's css on the page in Chrome, with slk gui
// serving and the theme chosen as the page's Settings view chooses one.
import assert from 'node:assert/strict';
import { behavior, stays } from '../../harness/behavior.mjs';
import { chromeForThisFile } from '../../harness/page.mjs';
import { folderHolds, served, theme } from './byhand.mjs';

const chrome = chromeForThisFile();

// A picture as a theme may draw one: on the reply box's top edge, a
// one-pixel image stretched to 32 px.
const DOT = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const PICTURE = `[data-chat-composer-form]::before { content: ""; bottom: 100%; right: 24px; width: 32px; height: 32px; background-image: url("${DOT}"); background-size: 32px 32px; }\n`;

// What a theme's css may not do, each rule one a page that took it would
// show: controls hidden, the page hidden, fields narrowed, a message's
// own mark hidden, the host moved, a picture after another pseudo-element
// of the host, and the at-rules a theme may not use.
const HOSTILE = [
  'button { display: none !important; }',
  'body { visibility: hidden !important; }',
  'textarea, input { width: 20px !important; }',
  'article::before { display: none !important; }',
  '[data-chat-composer-form] { position: relative; top: -300px; }',
  '[data-chat-composer-form]::part(x)::before { content: ""; width: 128px; height: 64px; }',
  '[data-chat-composer-form]::details-content::before { content: ""; width: 128px; height: 64px; }',
  '@import url("http://theme-leak.invalid/sheet.css");',
  '@font-face { font-family: "Leak"; src: url("http://theme-leak.invalid/face.woff2"); }',
  '@namespace svg url(http://www.w3.org/2000/svg);',
  '@property --kiosk-gap { syntax: "<length>"; inherits: false; initial-value: 400px; }',
  '@layer kiosk { button { display: none !important; } }',
  '@page { margin: 0; }',
  '@container (min-width: 0px) { button { display: none !important; } }',
  '@scope (body) { button { display: none !important; } p, span, div { font-size: 40px !important; } }',
  'p, span, div, header { font-size: 40px !important; margin-left: 30px !important; }',
].join('\n');

// choose makes the theme file with this id slk's theme for the page, with
// the request the page's Settings view sends (set-setting), and loads the
// page anew: slk writes the chosen theme on the page it serves, and the
// page takes the theme's css as it loads.
async function choose(r, page, id) {
  const answer = await r.settled(await r.act({ type: 'set-setting', key: 'page.theme', value: id }), `slk's answer to the choice of the theme ${id}`);
  assert.equal(answer.state, 'done', `slk took the choice of the theme ${id}: ${answer.reason}`);
  await page.reload();
  await page.until((text) => text.includes('I will bring the mounting kit.'), 'the page loaded anew under the theme, with the thread beside #general');
}

// What a reader could tell apart: the text, and each control and field
// with where its middle is.
async function drawn(page) {
  const at = (c) => `${c.label.replace(/\n/g, ' ')} at ${Math.round(c.x)},${Math.round(c.y)}`;
  return [`TEXT ${await page.text()}`, ...(await page.buttons()).map((b) => `BUTTON ${at(b)}`), ...(await page.fields()).map((f) => `FIELD ${at(f)}`)].join('\n');
}

behavior('themes-and-looks/css-touches-no-real-element', 'a chosen theme whose css holds, beside its picture, rules on real elements (buttons hidden, the page hidden, fields narrowed, text enlarged and moved, a message\'s own mark hidden, the picture\'s host moved), a ::before after another pseudo-element of the host, and @import, @font-face, @namespace, @property, @layer, @page, @container and @scope leaves every text, button and field of the page where the same theme with only its picture has it, and a button still takes its press', async (t) => {
  const { w, app, r } = await served(t, {}, (world) =>
    folderHolds(world, {
      'plain-harbor.json': theme({ name: 'Plain Harbor', css: PICTURE }),
      'rough-harbor.json': theme({ name: 'Rough Harbor', css: PICTURE + HOSTILE }),
    }),
  );
  const page = await chrome.open(w, app);
  await page.until((text) => text.includes('Reminder: the floor plan'), '#general');
  await page.press('2 replies', { near: 'Who is on site to sign for the delivery?' });
  await page.until((text) => text.includes('I will bring the mounting kit.'), 'the thread open beside #general');

  await choose(r, page, 'plain-harbor');
  const plain = await drawn(page);
  assert.match(plain, /BUTTON :eyes: at /, 'under the theme with only its picture the page shows its controls');

  // A page the theme hid shows no thread: that too is a page not as it
  // was.
  await choose(r, page, 'rough-harbor').catch((err) => {
    throw new Error(`every text, button and field of the page where the theme with only its picture has it: not so, the page loaded under the theme did not show its thread\n${err.message}`);
  });
  let rough = plain;
  await stays(async () => (rough = await drawn(page)) === plain, 'every text, button and field of the page where the theme with only its picture has it', 3000).catch((err) => {
    const [was, is] = [plain.split('\n'), rough.split('\n')];
    throw new Error(`${err.message}\nGone or moved: ${was.filter((line) => !is.includes(line)).slice(0, 12).join(' | ') || 'nothing'}\nNew: ${is.filter((line) => !was.includes(line)).slice(0, 12).join(' | ') || 'nothing'}`);
  });

  // A button takes a press at its middle: the reaction on the newest message.
  await page.press(':eyes:', { near: 'Reminder: the floor plan is pinned in the lobby.' });
  await w.slack.until(() => w.slack.sent('reactions.add').length, 'a reactions.add after the press on the reaction');
  assert.equal(w.slack.sent('reactions.add').length, 1, 'the press on the reaction reached Slack once');
});

behavior.todo('themes-and-looks/picture-stays-in-its-band', 'a theme\'s picture made large or put elsewhere by its css (fixed over the page, 5000 px wide and tall, scaled 40 times, with a shadow, an outline, a border or padding of 3000 px, or moved onto a control or 5000 px away) is at most 128 px wide and 64 px tall, shows only inside the band, is drawn over no control or text outside it, and makes nothing on the page scrollable', 'no door: where a picture is drawn and what colour a point of the page has. The picture is no control and no text, so the page\'s door, which reads text, buttons and fields, does not see it.');
behavior.todo('themes-and-looks/css-draws-no-words', 'a theme whose css gives its picture a content of text ("Message sent") or of an attribute\'s value shows no word of the theme\'s anywhere on the page', 'no door: what a picture draws. Words drawn by css are in no text the page\'s door reads, so their absence there shows nothing; it takes the colour of the points where they would be.');
behavior.todo('themes-and-looks/css-loads-nothing', 'a chosen theme whose css names an http address, a data:image/svg+xml image that names an address, @import, @font-face with a src, image-set() or an @supports whose condition names an address has the page make no request for any of them, to slk or anywhere else, while a plain @media rule still holds', 'no door: the requests the page\'s Chrome makes. The world shows what slk asks Slack, not what the browser asks for.');
behavior.todo('themes-and-looks/picture-takes-no-press', 'under a theme\'s picture that asks to take the pointer and lies over the reply field, or fills the band, a press on the field puts the cursor in the field, a press in the band lands on the empty room above the box, and the newest message\'s button sends what it sends with no theme', 'no door: a press at a place, and where a picture is drawn. The page\'s door presses buttons and fields by label; the band is neither, and without the picture\'s place a test cannot say the picture lay over what was pressed.');
behavior.todo('themes-and-looks/band-kept-clear-of-the-thread', 'with a theme with css chosen and a thread that ends in a message with buttons, at its end or 10, 30 or 60 px up from it, at 800, 1440 and 1600 px of width, in both views, and with a draft\'s preview or a waiting session\'s line above the box, the box keeps 64 px of empty room above itself and no message, reaction, button, preview or line lies under the band', 'no door: the wheel, and where the band and a picture are drawn. The door makes the window wider or narrower, but it scrolls nothing and reads no place but a control\'s middle.');
