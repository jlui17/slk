// A reporter for node's test runner that writes one JSON line a test:
// { name, ok, todo, skip, message }, message being what a failed test
// said. mutants.mjs reads it to see which tests failed, and saying what.
export default async function* reporter(source) {
  for await (const event of source) {
    if (event.type !== 'test:pass' && event.type !== 'test:fail') continue;
    const { name, todo, skip, details } = event.data;
    const error = details?.error;
    const message = error ? [error.cause?.message, error.cause?.stack, error.message].filter(Boolean).join('\n') : '';
    yield `${JSON.stringify({ name, ok: event.type === 'test:pass', todo: todo !== undefined, skip: skip !== undefined, message })}\n`;
  }
}
