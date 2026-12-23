import { channelJson } from '../shapes.mjs';

export default (w) => ({ ok: true, channels: w.channels.map((c) => channelJson(w, c)), response_metadata: { next_cursor: '' } });
