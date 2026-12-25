// The fake Slack's process, the one thing that runs in the run's fake
// Slack container. It has no network but the run's own, so the test
// speaks to it through the container's standard input and output
// (remote.mjs is the test's end): one JSON value a line.
//
//   in    { id, command, args }
//   out   { id, result } or { id, error }       the answer to a command
//         { event, data }                       what server.mjs reports,
//                                               and "workspace": every
//                                               workspace's model after
//                                               a change to one
//         { ask, kind, name, request, fields,   a request the test said it
//           standard }                          answers itself; the test
//                                               answers with the command
//                                               "said"
//
// When its input closes, the test is gone, and it ends.
import readline from 'node:readline';
import { loadMethods, serveFakeSlack } from './server.mjs';
import { Workspace } from './workspace.mjs';

const say = (value) => process.stdout.write(`${JSON.stringify(value)}\n`);
let workspaces = []; // [{ workspace, token, cookie }], in the order the test gave them
let slack;
let told = '';
// The test reads a copy of each model, so every change to one is sent.
const models = () => workspaces.map((s) => s.workspace.model());
const tellModel = () => {
  const now = JSON.stringify(models());
  if (now !== told) say({ event: 'workspace', data: models() });
  told = now;
};
const of = (team) => workspaces.find((s) => s.workspace.team.id === team).workspace;

// What the test answers itself, by kind ('answer', 'adjust') and name,
// and the questions it has not answered yet.
const asks = { answer: new Set(), adjust: new Set() };
const asking = new Map();
let seq = 0;
const ask = (kind, name, request, fields, standard) => {
  if (!asks[kind].has(name)) return undefined;
  const n = ++seq;
  say({ ask: n, kind, name, request, fields, standard });
  return new Promise((resolve) => asking.set(n, resolve));
};

const commands = {
  // start serves the workspaces made from each one's data (workspace.mjs),
  // each under its own token and cookie, and answers their models.
  async start({ key, cert, workspaces: given, names, others, run }) {
    workspaces = given.map(({ data, token, cookie }) => ({ workspace: new Workspace(data), token, cookie }));
    slack = await serveFakeSlack({
      key, cert, workspaces, names, others, run, ask,
      methods: await loadMethods(),
      report: (event, data) => {
        if (event === 'request') tellModel();
        say({ event, data });
      },
    });
    told = JSON.stringify(models());
    return models();
  },
  // asks is every name the test answers itself from now on.
  asks({ answer, adjust }) {
    asks.answer = new Set(answer);
    asks.adjust = new Set(adjust);
  },
  // said is the test's answer to one question: nothing (the fake's own
  // answer stands), { body } or { http }.
  said({ ask: n, value }) {
    asking.get(n)?.(value ?? undefined);
    asking.delete(n);
  },
  post: ({ team, channel, message }) => of(team).post(channel, message),
  react: ({ team, channel, ts, reaction }) => of(team).react(channel, ts, reaction),
  send: ({ frame, team }) => slack.send(frame, team),
  sendBytes: ({ hex }) => slack.sendBytes(hex),
  dropSockets: () => slack.dropSockets(),
  useCertificate: ({ key, cert }) => slack.useCertificate({ key, cert }),
  // sync answers once everything reported before it has been written.
  sync: () => null,
};

for await (const line of readline.createInterface({ input: process.stdin })) {
  const { id, command, args } = JSON.parse(line);
  try {
    const result = await commands[command](args);
    if (workspaces.length) tellModel();
    say({ id, result: result ?? null });
  } catch (e) {
    say({ id, error: e.message });
  }
}
process.exit(0);
