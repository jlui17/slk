// conversation: pictures and files go through slk. The page's requests
// are made by hand: the routes img/<id> and file/<id>, the lines of an
// image slk holds back, and the load-images action.
import assert from 'node:assert/strict';
import { behavior, stays, until } from '../../harness/behavior.mjs';
import { kiosk } from '../../harness/world.mjs';
import { reader, served, shows, started, text } from './byhand.mjs';

const FILES = 'https://files.slack.com';
// A picture someone posts: a file as Slack's JSON names it.
const picture = (id, name) => ({
  id, name, title: name, mimetype: 'image/png', filetype: 'png', pretty_type: 'PNG', mode: 'hosted', size: 69, original_w: 1, original_h: 1,
  url_private: `${FILES}/files-pri/T0KIOSK-${id}/${name}`,
  url_private_download: `${FILES}/files-pri/T0KIOSK-${id}/download/${name}`,
  thumb_360: `${FILES}/files-tmb/T0KIOSK-${id}-0a1b2c3d4e/${name.replace('.png', '_360.png')}`, thumb_360_w: 1, thumb_360_h: 1,
});
const PLAN = picture('F0FLOORPLAN', 'floor-plan.png');
const NOTES = { id: 'F0NOTES', name: 'notes.txt', title: 'notes.txt', mimetype: 'text/plain', filetype: 'text', size: 22, url_private: `${FILES}/files-pri/T0KIOSK-F0NOTES/notes.txt`, url_private_download: `${FILES}/files-pri/T0KIOSK-F0NOTES/download/notes.txt` };
// One grey pixel, a PNG.
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR42mOor68HAAL+AX6E2KOJAAAAAElFTkSuQmCC', 'base64');
const SIGN_IN = '<!DOCTYPE html><html><head><title>Sign in to Kiosk</title></head><body>Sign in</body></html>';
const NOT_FOUND = '404 page not found\n';
const BOARD = 'https://pictures.example/board.png';

// The kiosk with a picture, a text file and a picture hosted elsewhere
// in #general.
const withFiles = () => {
  const data = kiosk();
  data.channels[0].messages.push({ from: 'ben', text: 'The floor plan, as built.', slack: { files: [PLAN] } });
  data.channels[0].messages.push({ from: 'cleo', text: 'Notes from the walk.', slack: { files: [NOTES] } });
  data.channels[0].messages.push({ from: 'ben', text: 'The board outside.', slack: { blocks: [{ type: 'section', text: { type: 'mrkdwn', text: 'The board outside.' } }, { type: 'image', image_url: BOARD, alt_text: 'the board' }] } });
  return data;
};

// The requests slk made to a host that serves pictures or files.
const fetched = (w, host = 'files.slack.com') => w.slack.requests.filter((q) => q.host === host).length;
// The addresses slk asked Slack's file host for, from request number `from` on.
const asked = (w, from) => w.slack.requests.slice(from).filter((q) => q.host === 'files.slack.com').map((q) => q.path);
// What the channel's part says of a picture or a file: where the page
// gets the picture (img/<id>) and the file (file/<id>).
const pictureAt = (channel, name) => (channel.match(/<img\b[^>]*>/g) || []).find((image) => image.includes(`alt="${name}"`))?.match(/\bsrc="(img\/[^"]+)"/)?.[1];
const fileAt = (channel, name) => channel.match(new RegExp(`href="(file/[^"]+)" download="${name.replace('.', '\\.')}"`))?.[1];
// The message of the channel's part that holds words, as its HTML.
const message = (channel, words) => channel.split('<article').find((m) => m.includes(words)) || '';

// filesServed is slk gui showing #general with the files, Slack's file
// host answering each address by what `answers` says of its path.
async function filesServed(t, { config, answers = () => undefined } = {}) {
  const s = await served(t, { workspace: withFiles(), config, hosts: ['pictures.example'] });
  await s.w.slack.answer('files.slack.com', (fields, request) => answers(request.path) || s.w.slack.http(200, { 'Content-Type': 'image/png' }, PIXEL));
  await s.w.slack.answer('pictures.example', () => s.w.slack.http(200, { 'Content-Type': 'image/png' }, PIXEL));
  await until(async () => text(await s.r.part('channel')).includes('The board outside.'), 'the newest message on the page');
  return s;
}

behavior('conversation/image-route-serves-only-shown', 'GET /img/<id> answers the image\'s bytes with its image type and Cache-Control: private, max-age=86400 only for an image a part the page shows now holds; any other id, an id of a file, bytes that are not an image, and every id once the last page left get 404; Slack\'s file address and the reader\'s credentials never reach the browser', async (t) => {
  const BROKEN = picture('F0BROKEN', 'broken.png');
  const s = await filesServed(t, { answers: (path) => (path.includes('F0BROKEN') ? s.w.slack.http(200, { 'Content-Type': 'text/html' }, SIGN_IN) : undefined) });
  const { w, r } = s;
  const channel = await until(async () => {
    const html = await r.part('channel');
    return pictureAt(html, PLAN.name) && html;
  }, 'the posted picture in the channel\'s part, with the address the page gets it at');
  const at = pictureAt(channel, PLAN.name);

  const got = await r.get(`/${at}`);
  assert.deepEqual([got.status, got.headers['content-type'], got.headers['cache-control']], [200, 'image/png', 'private, max-age=86400'], 'a picture the page shows is served as an image the browser may keep for a day, privately');
  assert.ok(got.body.includes('PNG'), 'with the picture\'s bytes');

  // Nothing of Slack's address or of the reader's credentials is in what
  // the page was sent.
  const { parts } = await r.snapshot();
  for (const [name, html] of Object.entries(parts)) {
    for (const secret of ['files.slack.com', 'files-pri', 'files-tmb', w.token, w.cookie]) assert.ok(!html.includes(secret), `the ${name} part holds ${secret === w.token ? 'the reader\'s token' : secret === w.cookie ? 'the reader\'s cookie' : secret}`);
  }
  for (const secret of ['files.slack.com', w.token, w.cookie]) assert.ok(!JSON.stringify(got.headers).includes(secret), 'the picture\'s answer names nothing of Slack\'s');

  // Any other id, and an id of a file: 404, and nothing is asked of Slack.
  const file = fileAt(channel, NOTES.name);
  assert.ok(file, 'the text file has a download address');
  await w.slack.sync();
  const before = w.slack.requests.length;
  for (const id of ['1', 'F0FLOORPLAN', 'F0FLOORPLAN-2', 'F0FLOORPLAN-preview-2', 'F0NOTES-1', file.slice('file/'.length), 'file-F0FLOORPLAN', '..%2Fpart%2Fchannel', at.slice('img/'.length).toLowerCase()]) {
    const other = await r.get(`/img/${id}`);
    assert.deepEqual([other.status, other.body], [404, NOT_FOUND], `GET /img/${id}, an id no shown part holds as a picture: 404`);
  }
  await w.slack.sync();
  assert.deepEqual(asked(w, before), [], 'slk asked Slack for nothing on behalf of an id no shown part holds');

  // Bytes that are not an image: Slack answers this picture's address
  // with its sign-in page.
  await w.workspace.post('general', { from: 'cleo', text: 'The sign by the door.', slack: { files: [BROKEN] } });
  const broken = await until(async () => {
    const html = await r.part('channel');
    return html.includes('The sign by the door.') && (pictureAt(html, BROKEN.name) || 'img/F0BROKEN-1');
  }, 'the second picture\'s message on the page');
  const notAnImage = await r.get(`/${broken}`);
  assert.deepEqual([notAnImage.status, notAnImage.body], [404, NOT_FOUND], 'a picture whose bytes are not an image: 404');
  assert.ok(!notAnImage.body.includes('Sign in'), 'and nothing of what Slack answered');

  // Once the last page left, every id is 404.
  r.stream.close();
  await until(async () => (await r.get(`/${at}`)).status === 404, 'the picture\'s id answering 404 once the last page left');
  assert.equal((await r.get(`/${at}`)).body, NOT_FOUND);
});

behavior('conversation/file-route-refusals', 'GET /file/<id> answers 404 for an id no shown part holds or an image\'s id, 403 "Only the thread page may download." to a request another site started (Sec-Fetch-Site neither same-origin nor none), and 502 "slk could not fetch the file from Slack.", naming no Slack address, when Slack does not give the file (an error, or its sign-in page)', async (t) => {
  let slackSays = 'the file';
  const s = await filesServed(t, {
    answers: (path) => {
      if (!path.includes('F0NOTES')) return undefined;
      if (slackSays === 'an error') return s.w.slack.http(500, { 'Content-Type': 'text/plain' }, 'internal error');
      if (slackSays === 'its sign-in page') return s.w.slack.http(200, { 'Content-Type': 'text/html; charset=utf-8' }, SIGN_IN);
      return s.w.slack.http(200, { 'Content-Type': 'text/plain' }, 'Stage left, bar right.');
    },
  });
  const { w, r, app } = s;
  const channel = await until(async () => {
    const html = await r.part('channel');
    return pictureAt(html, PLAN.name) && html;
  }, 'the picture and the file in the channel\'s part');
  const file = fileAt(channel, NOTES.name);
  const image = pictureAt(channel, PLAN.name);

  // The file itself is served, as a download.
  const served_ = await r.get(`/${file}`);
  assert.deepEqual([served_.status, served_.body, served_.headers['content-disposition']], [200, 'Stage left, bar right.', 'attachment; filename=notes.txt'], 'a file the page shows downloads through slk');

  // An id no shown part holds, and an image's id. The picture is asked
  // for first, so that slk has it and asks Slack for it no more.
  assert.equal((await r.get(`/${image}`)).status, 200);
  await w.slack.sync();
  const before = w.slack.requests.length;
  for (const id of ['1', 'file-F0NOTES', 'F0NOTES', image.slice('img/'.length), `${file.slice('file/'.length)}x`, '..%2Fpart%2Fchannel']) {
    const got = await r.get(`/file/${id}`);
    assert.deepEqual([got.status, got.body], [404, NOT_FOUND], `GET /file/${id}, an id no shown part holds as a file: 404`);
  }
  await w.slack.sync();
  assert.deepEqual(asked(w, before), [], 'slk asked Slack for nothing on behalf of an id no shown part holds');

  // A request another site started, where the address alone lets a
  // request in: the token form.
  const tokenForm = (site) => app.http({ host: 'localhost', path: `/${app.token}/${file}`, headers: site === undefined ? {} : { 'Sec-Fetch-Site': site } });
  for (const site of ['cross-site', 'same-site']) {
    const got = await tokenForm(site);
    assert.deepEqual([got.status, got.body], [403, 'Only the thread page may download.\n'], `Sec-Fetch-Site: ${site}: 403 "Only the thread page may download."`);
  }
  await w.slack.sync();
  assert.deepEqual(asked(w, before), [], 'and slk asked Slack for nothing for them');
  for (const site of ['same-origin', 'none', undefined]) assert.equal((await tokenForm(site)).status, 200, `Sec-Fetch-Site: ${site}: served`);

  // Slack does not give the file. What slk says then is in this test's
  // own sentence, where the entry says it.
  const NOT_GIVEN = t.name.match(/502 "([^"]+)"/)[1];
  for (const says of ['an error', 'its sign-in page']) {
    slackSays = says;
    const got = await r.get(`/${file}`);
    assert.deepEqual([got.status, got.body], [502, `${NOT_GIVEN}\n`], `Slack answers ${says}: 502 "${NOT_GIVEN}"`);
    assert.doesNotMatch(`${got.body}${JSON.stringify(got.headers)}`, /slack\.com|files-pri|Sign in/, `Slack answers ${says}: the answer names no Slack address and nothing Slack said`);
  }
});

// held reads the lines of images slk holds back in a message's HTML:
// [{ line, load }], line the words of each and load whether it has a
// Load button.
const held = (html) => html.split('<div class="held"').slice(1).map((line) => ({ line: text(`<div ${line.split('</div>')[0]}`), load: />Load<\/button>/.test(line.split('</div>')[0]) }));

behavior('conversation/held-image-line', 'when image_loading holds an image back, the message shows in its place a line with its name, "Not loaded · from <host>" and a Load button, and with images off a line that says "Images are off in slk (image_loading)" with no Load; the page\'s document holds no address of the image, and GET /img/<id> for it answers 404 and fetches nothing, even when the picture is already on disk', async (t) => {
  // First with the setting as it comes: Slack's own pictures load, and
  // this one is fetched, so slk has it on disk.
  const s = await filesServed(t);
  const { w } = s;
  const at = await until(async () => pictureAt(await s.r.part('channel'), PLAN.name), 'the picture loading while slk trusts Slack\'s host');
  assert.equal((await s.r.get(`/${at}`)).status, 200, 'the picture is served while it loads without asking');
  await until(() => fetched(w) > 0, 'slk fetching the picture from Slack');
  assert.deepEqual(held(message(await s.r.part('channel'), 'The board outside.')), [{ line: 'the board Not loaded · from pictures.example Load', load: true }], 'a picture hosted elsewhere waits, with its name, its host and Load');
  assert.equal(fetched(w, 'pictures.example'), 0, 'and nothing was asked of its host');

  // An address slk never loads: one that is not the web's.
  await w.workspace.post('general', { from: 'cleo', text: 'The sign.', slack: { blocks: [{ type: 'section', text: { type: 'mrkdwn', text: 'The sign by the lift.' } }, { type: 'image', image_url: 'ftp://pictures.example/sign.png', alt_text: 'the sign' }] } });
  await until(async () => text(await s.r.part('channel')).includes('The sign by the lift.'), 'the message with a picture at an address slk never loads');
  assert.deepEqual(held(message(await s.r.part('channel'), 'The sign by the lift.')), [{ line: 'the sign slk does not load images from this address', load: false }], 'a picture at an address slk never loads says so, and has no Load');

  for (const [setting, line, load] of [
    ['confirm', 'floor-plan.png Not loaded · from files.slack.com Load', true],
    ['off', 'floor-plan.png Images are off in slk (image_loading)', false],
  ]) {
    await s.app.stop();
    await w.write(`${w.paths.config}/config.toml`, `[general]\nimage_loading = "${setting}"\n`);
    const app = await w.gui();
    const r = await reader(w, app);
    await until(async () => (await shows(r)) === s.general.id && text(await r.part('channel')).includes('The board outside.'), `#general on the page with image_loading = "${setting}"`);
    await started(w);
    const before = fetched(w);
    const channel = await r.part('channel');
    assert.deepEqual(held(message(channel, 'The floor plan, as built.')), [{ line, load }], `image_loading = "${setting}": the line in the picture's place`);
    assert.equal(pictureAt(channel, PLAN.name), undefined, `image_loading = "${setting}": the message holds no picture`);
    const { parts } = await r.snapshot();
    for (const [name, html] of Object.entries(parts)) {
      assert.ok(!html.includes('files-tmb') && !html.includes('files-pri') && !html.includes(BOARD) && !html.includes(at), `image_loading = "${setting}": the ${name} part holds an address of a held image`);
    }
    const got = await r.get(`/${at}`);
    assert.deepEqual([got.status, got.body], [404, NOT_FOUND], `image_loading = "${setting}": GET /${at}, the picture already on disk: 404`);
    await stays(() => fetched(w) === before && fetched(w, 'pictures.example') === 0, `no request to a picture's host with image_loading = "${setting}"`, 1000);
    s.app = app;
  }
});

behavior('conversation/load-images-refused', 'a load-images posted while images are off, for a message with no held image, or naming an image no longer held or hosts other than the ones slk holds back on that message now, loads nothing and trusts no host, and its outcome is refused with the reason', async (t) => {
  const CHANGED = 'The images on this message changed since the page asked, so none were loaded. Look at them again.';
  const s = await filesServed(t);
  const { w, r, general } = s;
  const board = w.workspace.history('general').find((m) => (m.blocks || []).some((b) => b.type === 'image'));
  const plain = w.workspace.history('general').find((m) => m.text === 'Notes from the walk.');
  const line = () => r.part('channel').then((html) => message(html, 'The board outside.'));
  const key = (await line()).match(/data-image="([^"]+)"/)?.[1];
  assert.ok(key, 'the held image has a name the page may ask by');
  const ask = { type: 'load-images', channel: general.id, message: board.ts, images: [key], hosts: ['pictures.example'], trust: false };

  for (const [what, fields, reason] of [
    ['a message with no held image', { ...ask, message: plain.ts }, 'No images are waiting to load on this message.'],
    ['a message with no held image and none named', { ...ask, message: plain.ts, images: [], hosts: [] }, 'No images are waiting to load on this message.'],
    ['an image slk does not hold', { ...ask, images: ['gui-0000000000000000ffff'] }, CHANGED],
    ['an image slk does not hold beside the held one', { ...ask, images: [key, 'gui-0000000000000000ffff'] }, CHANGED],
    ['another host than the one slk holds back', { ...ask, hosts: ['elsewhere.example'] }, CHANGED],
    ['another host beside the one slk holds back', { ...ask, hosts: ['pictures.example', 'elsewhere.example'], trust: true }, CHANGED],
    ['no host', { ...ask, hosts: [] }, CHANGED],
  ]) {
    assert.equal(await r.refused(fields, `the load-images for ${what}`), reason, `a load-images for ${what} is refused with its reason`);
    assert.deepEqual(held(await line()), [{ line: 'the board Not loaded · from pictures.example Load', load: true }], `after a load-images for ${what} the image is still held`);
  }
  await w.slack.sync();
  assert.equal(fetched(w, 'pictures.example'), 0, 'nothing was loaded from the picture\'s host');

  // No host was trusted: a second picture from that host is held too.
  await w.workspace.post('general', { from: 'ben', text: 'The board inside.', slack: { blocks: [{ type: 'section', text: { type: 'mrkdwn', text: 'The board inside.' } }, { type: 'image', image_url: 'https://pictures.example/inside.png', alt_text: 'the board inside' }] } });
  await until(async () => held(message(await r.part('channel'), 'The board inside.')).length === 1, 'a second picture from the same host held back, no host having been trusted');

  // The same request, naming what slk holds, loads the image.
  const id = await r.act(ask);
  assert.equal((await r.settled(id)).state, 'done', 'a load-images naming the held image and its host is taken');
  const loaded = await until(async () => pictureAt(await line(), 'the board'), 'the image drawn on its message, no longer held');
  assert.equal((await r.get(`/${loaded}`)).status, 200, 'the page gets the loaded image');
  await until(() => fetched(w, 'pictures.example') === 1, 'slk loading the image from its host');

  // With images off, the request that was just taken is refused too.
  await s.app.stop();
  await w.write(`${w.paths.config}/config.toml`, '[general]\nimage_loading = "off"\n');
  const off = await reader(w, await w.gui());
  await until(async () => (await shows(off)) === general.id && text(await off.part('channel')).includes('The board inside.'), '#general on the page with images off');
  const loads = fetched(w, 'pictures.example');
  assert.equal(await off.refused({ ...ask, images: [key], trust: true }, 'the load-images while images are off'), 'Images are off in slk (image_loading = "off").');
  await stays(() => fetched(w, 'pictures.example') === loads, 'no request to the picture\'s host while images are off', 1000);
});
