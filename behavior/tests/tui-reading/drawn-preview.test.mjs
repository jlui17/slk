// Group D of tui-reading: pictures. The two entries here that show at
// doors the harness has: which file the full-screen preview asks Slack
// for, and the picture cache two slks share.
import assert from 'node:assert/strict';
import { behavior } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { kioskWith } from './drawn-screen.mjs';
import { servePictures } from './drawn-pictures.mjs';

// A picture in a message as Slack describes it: thumbnails up to 1024
// pixels a side, and an original `side` pixels a side.
const FILES = 'https://files.slack.com';
const thumb = (side) => ({ [`thumb_${side}`]: `${FILES}/files-tmb/T0KIOSK-F0DIAG/diag_${side}.png`, [`thumb_${side}_w`]: side, [`thumb_${side}_h`]: side });
const picture = (side) => ({ id: 'F0DIAG', name: 'diag.png', title: 'diag.png', mimetype: 'image/png', filetype: 'png', url_private: `${FILES}/files-pri/T0KIOSK-F0DIAG/diag.png`, ...thumb(360), ...thumb(480), ...thumb(720), ...thumb(1024), original_w: side, original_h: side, size: 400000 });

// previewAsks opens the full-screen preview of a picture in a terminal
// of cols by rows and answers the paths slk asked Slack's file host for
// from then on.
async function previewAsks(t, { cols, rows, original }) {
  const w = await world(t, { workspace: kioskWith([{ from: 'cleo', text: 'A picture.', slack: { files: [picture(original)] } }]) });
  await servePictures(w);
  const tui = await w.terminal({ cols, rows });
  // Eight cells of picture: a person's picture is four.
  await tui.until((s) => s.includes('A picture.') && s.includes('▀'.repeat(8)), 'the message with its picture drawn');
  const before = w.slack.requests.length;
  const asked = () => w.slack.requests.slice(before).filter((r) => r.host === 'files.slack.com').map((r) => r.path);
  await tui.keys('v');
  await tui.until((s) => s.includes('diag.png  •'), 'the full-screen preview, headed by the file\'s name');
  await w.slack.until(() => asked().length, 'a request for the picture the preview shows');
  return asked();
}

behavior('tui-reading/picture-preview-picks-its-source', 'the full-screen preview asks Slack for a picture\'s original only when the terminal is larger than Slack\'s thumbnails cover and the original is known to be bigger than the largest thumbnail; otherwise it asks for a thumbnail, and a small terminal never asks for the original', async (t) => {
  const small = await previewAsks(t, { cols: 60, rows: 24, original: 4000 });
  assert.ok(small.every((path) => path.startsWith('/files-tmb/')), `a small terminal never asks for the original, only for a thumbnail. It asked for: ${small.join(', ')}`);
  const large = await previewAsks(t, { cols: 300, rows: 90, original: 4000 });
  assert.ok(large.includes('/files-pri/T0KIOSK-F0DIAG/diag.png'), `a terminal larger than the thumbnails cover asks for the original. It asked for: ${large.join(', ')}`);
  const same = await previewAsks(t, { cols: 300, rows: 90, original: 1024 });
  assert.ok(same.every((path) => path.startsWith('/files-tmb/')), `an original no bigger than the largest thumbnail is not asked for. It asked for: ${same.join(', ')}`);
});

behavior('tui-reading/image-cache-shared-by-slks', 'two slks on one machine share the picture cache folder: the second draws and previews a picture the first fetched without asking Slack again, and when the cached files are deleted under a slk that still lists them, that slk treats the picture as not cached and fetches it again, for the other to draw from too', async (t) => {
  const file = { id: 'F0DIAG', name: 'diag.png', title: 'diag.png', mimetype: 'image/png', filetype: 'png', url_private: `${FILES}/files-pri/T0KIOSK-F0DIAG/diag.png`, ...thumb(360), original_w: 360, original_h: 360, size: 4000 };
  const w = await world(t, { workspace: kioskWith([{ from: 'cleo', text: 'A picture.', slack: { files: [file] } }]) });
  await servePictures(w);
  const asked = () => w.slack.requests.filter((r) => r.host === 'files.slack.com').length;
  const drawn = (s) => s.includes('A picture.') && s.includes('▀'.repeat(8));
  const previewed = (s) => s.includes('diag.png  •');
  // preview opens the full-screen preview in a terminal, and closed
  // closes it.
  const preview = async (tui, whose) => { await tui.keys('v'); await tui.until(previewed, `the full-screen preview of the ${whose} slk`); };
  const closed = async (tui, whose) => { await tui.keys('Escape'); await tui.until((s) => !previewed(s), `the preview of the ${whose} slk closed`); };

  // The first slk asks Slack twice: for the picture in the message and
  // for the one its preview shows.
  const first = await w.terminal({ cols: 120, rows: 40 });
  await first.until(drawn, 'the picture drawn by the first slk');
  await preview(first, 'first');
  await w.slack.until(() => asked() === 2, 'the first slk\'s two requests: the picture in the message and the one its preview shows');
  await closed(first, 'first');

  const second = await w.terminal({ cols: 120, rows: 40 });
  await second.until(drawn, 'the picture drawn by the second slk');
  await preview(second, 'second');
  assert.equal(asked(), 2, 'the second slk draws and previews the picture from the cache the first filled, without asking Slack again');
  await closed(second, 'second');

  // Every file of slk's cache folder is deleted, as another slk that
  // evicts them would; the second slk listed them when it started.
  await w.exec(['find', w.paths.data.replace('/data/slk', '/cache/slk'), '-type', 'f', '-delete']);
  await second.keys('v');
  await w.slack.until(() => asked() === 3, 'the picture fetched again by the slk that listed it, once its cached file was deleted');
  await second.until(previewed, 'the second slk\'s preview, drawn from the picture it fetched again');
  await preview(first, 'first');
  assert.equal(asked(), 3, 'the first slk then previews from the file the second wrote: Slack was asked three times in all');
});
