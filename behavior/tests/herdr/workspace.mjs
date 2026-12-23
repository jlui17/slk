// What Slack holds for the herdr tests: the kiosk, an agent (a bot user)
// and a channel of threads that mention it.
import { kiosk } from '../../harness/world.mjs';

export const AGENT = 'U0CLAUDE';

export function withAgent({ threads = [{ from: 'ana', text: `<@${AGENT}> the badge printer jams on long names`, replies: [{ from: 'claude', text: 'Looking at the printer queue now.' }] }], channels = [] } = {}) {
  const data = kiosk();
  data.users.push({ id: AGENT, name: 'claude', real_name: 'Claude', slack: { is_bot: true } });
  data.channels.push({ id: 'C0AGENTS', name: 'agents', messages: threads }, ...channels);
  return data;
}
