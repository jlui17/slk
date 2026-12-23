import { channelJson } from '../shapes.mjs';

export default (w, f) => ({ ok: true, channel: channelJson(w, w.channel(f.channel)) });
