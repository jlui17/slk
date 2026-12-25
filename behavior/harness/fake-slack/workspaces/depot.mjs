// A second invented workspace, for a world that holds two: its reader and
// one more person, two channels. Nobody here exists, nothing was copied
// from a real Slack, and no person or channel has an id kiosk's have.
export const depot = () => ({
  team: { id: 'T0DEPOT', name: 'Depot', domain: 'depot-behavior' },
  self: 'U0DARA',
  users: [
    { id: 'U0DARA', name: 'dara', real_name: 'Dara Quinn' },
    { id: 'U0EMIL', name: 'emil', real_name: 'Emil Sato' },
  ],
  channels: [
    {
      id: 'C0YARD',
      name: 'yard',
      messages: [
        { from: 'emil', text: 'Two pallets came in before eight.' },
        { from: 'dara', text: 'Bay four is clear for the afternoon truck.' },
      ],
    },
    {
      id: 'C0ROTA',
      name: 'rota',
      messages: [{ from: 'emil', text: 'Next week\'s rota is on the board.' }],
    },
  ],
});
