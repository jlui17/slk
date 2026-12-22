// The fake Slack's process, the one thing that runs in the run's fake
// Slack container. It has no network but the run's own, so the test
// speaks to it through the container's standard input and output
// (remote.mjs is the test's end): one JSON value a line.
//
//   in    { id, command, args }
//   out   { id, result } or { id, error }       the answer to a command
//         { event, data }                       what server.mjs reports,
//                                               and "workspace": the model
//                                               after a change to it
//
// When its input closes, the test is gone, and it ends.
import readline from 'node:readline';
import { serveFakeSlack } from './server.mjs';
import { Workspace } from './workspace.mjs';
import { breaks } from './breaks.mjs';

const say = (value) => process.stdout.write(`${JSON.stringify(value)}\n`);
let workspace;
let slack;
let told = '';
// The test reads a copy of the model, so every change to it is sent.
const tellModel = () => {
  const model = JSON.stringify(workspace.model());
  if (model !== told) say({ event: 'workspace', data: workspace.model() });
  told = model;
};

const commands = {
  // start serves the workspace made from data (workspace.mjs), broken as
  // the break named, and answers the model.
  async start({ key, cert, data, names, token, cookie, run, broken }) {
    workspace = new Workspace(data);
    slack = await serveFakeSlack({
      key, cert, workspace, names, token, cookie, run,
      report: (event, data) => {
        if (event === 'request') tellModel();
        say({ event, data });
      },
    });
    if (broken) breaks[broken](slack);
    told = JSON.stringify(workspace.model());
    return workspace.model();
  },
  post: ({ channel, message }) => workspace.post(channel, message),
  react: ({ channel, ts, reaction }) => workspace.react(channel, ts, reaction),
  useCertificate: ({ key, cert }) => slack.useCertificate({ key, cert }),
  // sync answers once everything reported before it has been written.
  sync: () => null,
};

for await (const line of readline.createInterface({ input: process.stdin })) {
  const { id, command, args } = JSON.parse(line);
  try {
    const result = await commands[command](args);
    if (workspace) tellModel();
    say({ id, result: result ?? null });
  } catch (e) {
    say({ id, error: e.message });
  }
}
process.exit(0);
