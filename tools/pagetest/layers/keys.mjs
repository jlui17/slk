// The keys checks' share: which layers each of them walks, and the walk
// of one layer. Most page keys close the layer they are pressed over (a
// question moves on, a menu closes), and the walk opens it again for the
// next key: about 60 reopens a layer, from a third of a second (a key
// opens it) to two seconds (a view shown again, then a press). One file
// over all 33 layers and the fields ran 1163 s with every slot of
// the machine held, past its 900 s; so each check walks the layers of
// one place, and layers-keys-fields the fields:
//
//   layers-keys          the conversation's and its messages'   about 555 s
//   layers-keys-views    a view's questions                     about 220 s
//   layers-keys-pinned   the pinned sidebar's and a session's   about 300 s
//   layers-keys-fields   every field                            about 90 s
import { check, sleep } from '../lib.mjs';
import { js, until, isOpen, press, LOOK, pageKeys, layers, closeAll, pinnedOnly } from './setup.mjs';

// placeOf names the keys check that walks layer L: every layer of
// layers/setup.mjs has one, so none falls between two checks.
const viewLayers = ['view-question', 'apphome-confirm'];
export const placeOf = (L) => (pinnedOnly.includes(L.name) ? 'pinned' : viewLayers.includes(L.name) ? 'views' : 'conversation');
export const layersOf = (place) => layers.filter((L) => placeOf(L) === place);

// keysOver presses every page key over layer L, opened again whenever a
// key closed it: none may post (but the page's housekeeping) or open
// another layer.
export async function keysOver(L) {
  await closeAll();
  const leaks = [];
  let opened = true;
  for (const k of pageKeys) {
    if (L.own.includes(k)) continue;
    if (!(await isOpen(L.name))) {
      await closeAll();
      await L.open();
      if (!(await until(() => isOpen(L.name)))) {
        opened = false;
        break;
      }
    }
    await js('sent.length = 0');
    const look = await js(LOOK);
    await press(k);
    await sleep(10);
    const [sent, open, loaded] = await js('[sent.slice(), slk.layers.filter((l) => l.open()).map((l) => l.name), !!window.loaded]');
    if (!loaded) throw new Error(`${k} over ${L.name} left the page`);
    const others = open.filter((n) => n !== L.name && n !== L.over); // a question's layer is open with the one it is asked in
    const switched = (await js(LOOK)) !== look; // Ctrl+E (look-t3.js)
    if (sent.length || others.length || switched) leaks.push({ key: k, sent, open: others, switched });
  }
  check(`over ${L.name}, no page key posts or opens another layer`, opened && !leaks.length, opened ? leaks : 'it did not open');
}
