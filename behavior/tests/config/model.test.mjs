import assert from 'node:assert/strict';
import { behavior, stays, until } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { anthropic, configFile, connected, inPane, knowsHelper } from './slk.mjs';
import { agentThread, office } from './workspace.mjs';

// Every config here has a credential, and starts slk on #general with no
// thread open, whatever the last run left.
const config = (herdr) => `[restore]\ndisabled = true\n\n[herdr]\nanthropic_api_key = "sk-ant-invented-for-the-config-tests"\n${herdr}`;

// asks starts slk on a config in a herdr pane, opens the agent's thread,
// asks for a title (:retitle) and has the agent post a message there, which
// slk asks a verdict for. It answers the terminal and the message's text.
let posted = 0;
async function agentThreadOpen(w, text) {
  await w.write(configFile(w), text);
  const tui = await w.terminal();
  await connected(tui);
  await knowsHelper(w);
  // The agent's thread is #general's newest message.
  await tui.keys('Enter');
  await tui.until((s) => s.includes('› Thread') && s.includes('Drafting the delivery note now.'), 'the agent\'s thread');
  return tui;
}
async function retitle(tui) {
  await tui.keys(':');
  await tui.type('retitle');
  await tui.keys('Enter');
}
async function agentPosts(w, tui) {
  const said = `Step ${++posted} of the delivery note is drafted.`;
  await w.workspace.post('general', { from: 'helper', text: said, thread: agentThread(w).ts });
  await tui.until((s) => s.includes(said), `the agent's new message, "${said}"`);
  return said;
}
// requests is the title's request after :retitle and the verdict's for a
// message the agent posts, of a slk started on text.
async function requests(w, asked, text) {
  const tui = await agentThreadOpen(w, text);
  const from = asked.length;
  await retitle(tui);
  const title = await until(() => asked.slice(from).find((a) => a.kind === 'title'), 'a title\'s request to Anthropic, after :retitle');
  const said = await agentPosts(w, tui);
  const verdict = await until(() => asked.find((a) => a.kind === 'verdict' && a.said.includes(said)), 'a verdict\'s request to Anthropic, for the agent\'s new message');
  await tui.stop();
  return { title, verdict };
}

behavior('config/judge-model-is-its-own-or-the-label-models', 'a title\'s request names tab_name_model; a verdict\'s names agent_status_judge_model when it is set and tab_name_model when it is not; with tab_name_model not set slk makes no model call of either kind, whatever agent_status_judge_model says', async (t) => {
  const w = await world(t, { workspace: office(), hosts: ['api.anthropic.com'] });
  const asked = await anthropic(w);
  await inPane(w);

  const both = await requests(w, asked, config('tab_name_model = "label-model-1"\nagent_status_judge_model = "judge-model-1"\n'));
  assert.equal(both.title.model, 'label-model-1', 'the title\'s request names tab_name_model');
  assert.equal(both.verdict.model, 'judge-model-1', 'the verdict\'s request names agent_status_judge_model when it is set');

  const label = await requests(w, asked, config('tab_name_model = "label-model-1"\n'));
  assert.equal(label.title.model, 'label-model-1', 'the title\'s request names tab_name_model');
  assert.equal(label.verdict.model, 'label-model-1', 'the verdict\'s request names tab_name_model when agent_status_judge_model is not set');

  // The judge's model alone: no call of either kind.
  const tui = await agentThreadOpen(w, config('agent_status_judge_model = "judge-model-1"\n'));
  const before = asked.length;
  await retitle(tui);
  await agentPosts(w, tui);
  await stays(() => asked.length === before, 'no model call with tab_name_model not set, after :retitle and the agent\'s new message', 2000);
});

behavior('config/each-effort-defaults-to-low-on-its-own', 'a title\'s request carries tab_name_effort, or low when it is not set; a verdict\'s carries agent_status_judge_effort, or low when it is not set, and does not take tab_name_effort\'s value', async (t) => {
  const w = await world(t, { workspace: office(), hosts: ['api.anthropic.com'] });
  const asked = await anthropic(w);
  await inPane(w);
  const model = 'tab_name_model = "label-model-1"\n';

  const neither = await requests(w, asked, config(model));
  assert.equal(neither.title.effort, 'low', 'with tab_name_effort not set, the title\'s request carries low');
  assert.equal(neither.verdict.effort, 'low', 'with agent_status_judge_effort not set, the verdict\'s request carries low');

  const title = await requests(w, asked, config(`${model}tab_name_effort = "high"\n`));
  assert.equal(title.title.effort, 'high', 'the title\'s request carries tab_name_effort');
  assert.equal(title.verdict.effort, 'low', 'the verdict\'s request does not take tab_name_effort\'s value: it carries low');

  const judge = await requests(w, asked, config(`${model}agent_status_judge_effort = "max"\n`));
  assert.equal(judge.title.effort, 'low', 'the title\'s request does not take agent_status_judge_effort\'s value: it carries low');
  assert.equal(judge.verdict.effort, 'max', 'the verdict\'s request carries agent_status_judge_effort');
});

behavior('config/model-or-effort-slk-does-not-know-is-sent-as-written', 'with an effort that is none of low, medium, high, xhigh and max, or a model name the API does not have, slk starts with no complaint and sends the value in the request exactly as written', async (t) => {
  const w = await world(t, { workspace: office(), hosts: ['api.anthropic.com'] });
  const asked = await anthropic(w);
  await inPane(w);

  const { title, verdict } = await requests(w, asked, config('tab_name_model = "No-Such-Model 9"\ntab_name_effort = "Extreme!"\nagent_status_judge_model = "no/such/judge"\nagent_status_judge_effort = "a lot"\n'));
  assert.deepEqual([title.model, title.effort], ['No-Such-Model 9', 'Extreme!'], 'the title\'s request holds the model and the effort as written');
  assert.deepEqual([verdict.model, verdict.effort], ['no/such/judge', 'a lot'], 'the verdict\'s request holds the model and the effort as written');
});
