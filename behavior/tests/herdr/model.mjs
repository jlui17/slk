// The label model's side, for the tests of the tab's name: Anthropic's
// API answered in the fake's place (world(t, { hosts: [MODEL_HOST] })).
export const MODEL_HOST = 'api.anthropic.com';

// A config that names a model for tab labels, and an invented key.
export const withLabelModel = '[herdr]\ntab_name_model = "label-model-of-the-test"\nanthropic_api_key = "sk-invented-for-the-behavior-tests"\n';

// labelModel answers every request for a tab label with answerFor(thread),
// thread being the transcript slk sent, and answers the array of those
// transcripts, one a request. slk asks the same API whether an agent is
// working; those requests get a letter and are not counted.
export async function labelModel(w, answerFor) {
  const asked = [];
  await w.slack.answer(MODEL_HOST, (fields) => {
    const forLabel = (fields.system?.[0]?.text || '').startsWith('You label terminal tabs');
    const thread = (fields.messages?.[0]?.content || []).map((block) => block.text).join('\n');
    if (forLabel) asked.push(thread);
    return { id: 'msg_of_the_test', type: 'message', role: 'assistant', model: fields.model, content: [{ type: 'text', text: forLabel ? answerFor(thread) : 'B' }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } };
  });
  return asked;
}
