export const breaks = 'Slack refuses every reactions.add';
export const kills = { 'message-acts/react-click-adds-or-takes-off': 'the :eyes: reaction pressed, counting two, marked "you"' };

export default (slack) => slack.answer('reactions.add', () => ({ ok: false, error: 'too_many_reactions' }));
