// What Slack holds for the config tests: the kiosk workspace, and in
// #general a bot and a thread that asks the bot for work, which the bot
// answered. slk takes such a thread for an agent's.
import { kiosk } from '../../harness/world.mjs';

export function office() {
  const data = kiosk();
  data.users.push({ id: 'U0HELPER', name: 'helper', real_name: 'Helper', slack: { is_bot: true } });
  data.channels[0].messages.push({ from: 'cleo', text: '<@U0HELPER> please draft the delivery note.', replies: [{ from: 'helper', text: 'Drafting the delivery note now.' }] });
  return data;
}

// The agent's thread in #general: its first message.
export const agentThread = (w) => w.workspace.history('general').find((m) => m.text.includes('please draft the delivery note'));

// permalink is Slack's link to the first message of a channel.
export const permalink = (w, channel) => `https://${w.workspace.team.domain}.slack.com/archives/${w.workspace.channel(channel).id}/p${w.workspace.history(channel)[0].ts.replace('.', '')}`;

// linkPosted posts, as #general's newest message, Slack's link to the
// message in #launch, and answers the link. Before slk starts.
export async function linkPosted(w) {
  const link = permalink(w, 'launch');
  await w.workspace.post('general', { from: 'cleo', text: `The checklist: <${link}>` });
  return link;
}

// A message of 70 words of six letters, which takes several rows at any
// width a terminal has. A word and its space are 7 cells.
export const LONG = Array.from({ length: 70 }, (_, i) => `cell${String(i).padStart(2, '0')}`).join(' ');
export const WORD = 7;
