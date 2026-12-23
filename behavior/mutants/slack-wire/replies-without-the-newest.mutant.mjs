// A break of the fake: the test of a refetch must read the reply off the
// screen, not only count the request.
export const breaks = 'Slack answers a thread\'s replies without its newest reply';
export const kills = { 'slack-wire/reconnect-refetches-the-open-thread': 'the reply sent while the socket was down' };

export default (slack) => slack.adjust('conversations.replies', (standard) => (standard.ok && standard.messages.length > 3 ? { ...standard, messages: standard.messages.slice(0, -1) } : standard));
