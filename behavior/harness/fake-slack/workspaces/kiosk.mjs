// An invented workspace: three people, two channels, one thread. Nobody
// here exists, and nothing was copied from a real Slack.
export const kiosk = () => ({
  team: { id: 'T0KIOSK', name: 'Kiosk', domain: 'kiosk-behavior' },
  self: 'U0ANA',
  users: [
    { id: 'U0ANA', name: 'ana', real_name: 'Ana Reyes' },
    { id: 'U0BEN', name: 'ben', real_name: 'Ben Okafor' },
    { id: 'U0CLEO', name: 'cleo', real_name: 'Cleo Marsh' },
  ],
  channels: [
    {
      id: 'C0GENERAL',
      name: 'general',
      messages: [
        { from: 'ben', text: 'The kiosk screens arrive on Thursday.' },
        {
          from: 'cleo',
          text: 'Who is on site to sign for the delivery?',
          replies: [
            { from: 'ben', text: 'I can be there from nine.' },
            { from: 'ana', text: 'I will bring the mounting kit.' },
          ],
        },
        { from: 'ben', text: 'Reminder: the floor plan is pinned in the lobby.', reactions: [{ name: 'eyes', from: ['cleo'] }] },
      ],
    },
    {
      id: 'C0LAUNCH',
      name: 'launch',
      messages: [{ from: 'cleo', text: 'Launch checklist is ready for review.' }],
    },
  ],
});
