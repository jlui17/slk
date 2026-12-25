// conversation: what Slack sends is shown as the characters it is. The
// page's parts are read by hand, as the page's script gets them: their
// HTML is what the browser makes elements of.
import assert from 'node:assert/strict';
import { behavior, until } from '../../harness/behavior.mjs';
import { kiosk } from '../../harness/world.mjs';
import { plain, served, text } from './byhand.mjs';

// elements reads a part's HTML as a browser does, strictly: every tag is
// well formed (a name, attributes with quoted values), and outside tags
// no < or > stands as itself. It answers the tags: { name, attributes }.
// HTML that does not read so fails, saying where. The one comment slk
// writes itself, where a message's text ends, is no text.
function elements(html, part) {
  html = html.replaceAll('<!--text-end-->', '');
  const tags = [];
  const tag = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:\s+[a-zA-Z_:][-a-zA-Z0-9_:.]*(?:="[^"]*")?)*)\s*\/?>/g;
  let at = 0;
  for (const m of html.matchAll(tag)) {
    const between = html.slice(at, m.index);
    assert.doesNotMatch(between, /[<>]/, `the ${part} part: text between two tags holds a < or > that stands as itself: ${between.slice(0, 200)}`);
    at = m.index + m[0].length;
    if (m[1]) continue;
    const attributes = Object.fromEntries([...m[3].matchAll(/\s+([^\s=]+)(?:="([^"]*)")?/g)].map(([, name, value]) => [name.toLowerCase(), plain(value || '')]));
    tags.push({ name: m[2].toLowerCase(), attributes, html: m[0] });
  }
  assert.doesNotMatch(html.slice(at), /[<>]/, `the ${part} part: text after its last tag holds a < or > that stands as itself: ${html.slice(at, at + 200)}`);
  return tags;
}

// What Slack sends, each string holding HTML, a script, an event handler
// or a javascript: address. `shown` is what a reader must see of it.
const HOSTILE = {
  name: 'ben<b onmouseover=alert(1)>bold</b>',
  status: '<i onclick=alert(2)>busy</i>"><script>alert(2)</script>',
  escaped: '&lt;script&gt;alert(4)&lt;/script&gt; &lt;img src=x onerror=alert(4)&gt;',
  escapedShown: '<script>alert(4)</script> <img src=x onerror=alert(4)>',
  reaction: 'x"onclick="alert(8)',
  fileTitle: '"><script>alert(9)</script><b>notes</b>',
  linkLabel: 'a link"><script>alert(10)</script>',
};

behavior('conversation/text-is-never-markup', 'a message, a name, a file name, a reaction name, a status or a typing line Slack sends, holding HTML, a script, an event handler or a javascript: address, shows as the characters it is: it makes no element and no attribute, and is never a link to an address whose scheme slk does not treat as a link', async (t) => {
  const data = kiosk();
  data.users[1].slack = { profile: { display_name: HOSTILE.name, status_text: HOSTILE.status, status_emoji: ':wave:' } };
  data.channels[0].messages.push({
    from: 'ben',
    text: `${HOSTILE.escaped} <javascript:alert(5)|press here> <data:text/html,alert(6)|or here> <https://example.com/a"onclick="alert(7)|${HOSTILE.linkLabel.replace(/</g, '&lt;').replace(/>/g, '&gt;')}>`,
    reactions: [{ name: HOSTILE.reaction, from: ['cleo'] }],
  });
  data.channels[0].messages.push({ from: 'cleo', text: 'The notes are attached.', slack: { files: [{ id: 'F0NOTES', name: `${HOSTILE.fileTitle}.txt`, title: HOSTILE.fileTitle, mimetype: 'text/plain', filetype: 'text', size: 12, url_private: 'https://files.slack.com/files-pri/T0KIOSK-F0NOTES/notes.txt', url_private_download: 'https://files.slack.com/files-pri/T0KIOSK-F0NOTES/download/notes.txt' }] } });
  const { w, r, general } = await served(t, { workspace: data });
  await until(async () => text(await r.part('channel')).includes('The notes are attached.'), 'the newest message in the channel\'s part');
  await w.slack.send({ type: 'user_typing', channel: general.id, user: w.workspace.user('ben').id });
  await until(async () => text(await r.part('live')).includes('is typing'), 'the typing line');

  const { parts } = await r.snapshot();
  const channel = text(parts.channel);
  // Each string shows, as the characters it is.
  for (const [what, shown] of [['the author\'s name', HOSTILE.name], ['the message\'s text', HOSTILE.escapedShown], ['the reaction\'s name', `:${HOSTILE.reaction}:`], ['the file\'s name', HOSTILE.fileTitle], ['the link\'s label', HOSTILE.linkLabel]]) {
    assert.ok(channel.includes(shown), `${what} shows as the characters it is, ${shown}, in the channel's part: ${channel}`);
  }
  assert.ok(text(parts.live).includes(`${HOSTILE.name} is typing`), `the typing line shows the name as the characters it is: ${text(parts.live)}`);

  // And nothing of them is an element, an attribute or a link.
  const NEVER = ['script', 'iframe', 'object', 'embed', 'style', 'link', 'meta', 'base', 'frame', 'applet'];
  let statusSeen = false;
  let links = 0;
  for (const [part, html] of Object.entries(parts)) {
    for (const el of elements(html, part)) {
      assert.ok(!NEVER.includes(el.name), `the ${part} part holds an element that runs or loads something: ${el.html}`);
      for (const [name, value] of Object.entries(el.attributes)) {
        assert.doesNotMatch(name, /^on/, `the ${part} part holds an event handler: ${el.html}`);
        if (['href', 'src', 'action', 'formaction', 'xlink:href'].includes(name)) assert.doesNotMatch(value.trim(), /^(javascript|data|vbscript):/i, `the ${part} part holds an address of a scheme slk does not treat as a link: ${el.html}`);
        if (value === HOSTILE.status) statusSeen = true;
      }
      // What the hostile strings would have made, had one been read as HTML.
      if (part === 'channel' || part === 'live') {
        assert.ok(!['b', 'i', 'u', 'script'].includes(el.name), `the ${part} part made an element of a string Slack sent: ${el.html}`);
        if (el.name === 'img') assert.notEqual(el.attributes.src, 'x', `the ${part} part made a picture of a string Slack sent: ${el.html}`);
        if (el.name === 'a' && el.attributes.href?.startsWith('https://example.com/')) {
          links++;
          assert.equal(el.attributes.href, 'https://example.com/a"onclick="alert(7)', 'the link\'s address is one attribute, with the quotes in it');
          assert.deepEqual(Object.keys(el.attributes).filter((name) => !['href', 'target', 'rel', 'class', 'title'].includes(name)), [], `the link holds no attribute its address made: ${el.html}`);
        }
      }
    }
  }
  assert.ok(statusSeen, 'the status shows as the characters it is, as the label of its mark');
  assert.equal(links, 1, 'the https address is a link, once');
  assert.ok(channel.includes('press here') && channel.includes('or here'), 'the javascript: and data: links show their words');
});
