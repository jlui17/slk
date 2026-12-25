import { channelJson } from '../shapes.mjs';

// The reader joins a channel of the workspace. It sends no event: a test
// that needs Slack's channel_joined sends it.
export default (w, f) => ({ ok: true, channel: channelJson(w, w.channel(f.channel)), response_metadata: { warnings: [] } });
