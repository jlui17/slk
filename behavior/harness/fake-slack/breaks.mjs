// Ways to break a world on purpose, to see a test fail: a test that
// passes under its break proves nothing.
//
//   SLK_BEHAVIOR_BREAK=wrong-text tools/behavior-test.sh slack-wire
//
// These break what Slack says, inside the fake Slack (main.mjs applies
// the one the test's process names). To break slk itself, build it from a
// changed copy and run the tests on that build with SLK_BEHAVIOR_BIN.
import { methods } from './methods.mjs';

const wrongText = (m) => ({ ...m, text: `not what was posted: ${m.text}` });
const otherText = (m, i) => ({ ...m, text: `Something else was said here (${i}).` });

export const breaks = {
  // Slack answers a channel's history with other words than were posted.
  'wrong-text': (slack) => {
    slack.broken = {
      'conversations.history': (w, f) => {
        const out = methods['conversations.history'](w, f);
        return { ...out, messages: out.messages.map(otherText) };
      },
    };
  },
  // Slack answers a channel's history with what was posted inside a
  // longer sentence: a test that only looks for the words anywhere on the
  // screen passes under this one, and must not.
  'longer-text': (slack) => {
    slack.broken = {
      'conversations.history': (w, f) => {
        const out = methods['conversations.history'](w, f);
        return { ...out, messages: out.messages.map(wrongText) };
      },
    };
  },
  // Slack's socket stays open and says nothing of what happens.
  'silent-socket': (slack) => {
    slack.muted = () => true;
  },
};
