// Every message box of the page: a box he writes a message in and sends
// with Enter. box-contract.mjs runs the same rows over each row here, so a
// rule one box keeps is held for all of them. static.mjs fails on a text
// box the page's code makes that no row names (made), and on a row whose
// code is gone; box-contract.mjs fails on a control it finds in a box that
// its row does not name, and on a text box on the page no row has.
//
// A row:
//   name      what the rows of box-contract.mjs call it
//   what      the box, in a sentence
//   made      where the page's code makes it: 'file text', the text on a
//             line of that file that makes a text box (a <textarea, a
//             make('textarea', a call of makeBox)
//   look      the one look that draws it; absent, both do
//   field     the text box, a selector
//   marks     the marks its text is drawn with and its typing helpers
//             write (richview.js, typinghelp.js): 'slack' (Slack's own,
//             with names as chips and emoji by name) or 'markdown'
//   rests     how many lines high it is with no text in it
//   frame     the card drawn round it, which holds its send control
//   regions   every box whose controls are the box's own (the frame, a
//             row of options under it)
//   send      its send control, and what a send leaves: 'empties' (the box
//             stays, empty, with the cursor) or 'closes' (the box goes);
//             changes: the state of slk in which the control's words
//             change with the box's text, when it is not the box's first
//   controls  every other control that is the box's own, each with what a
//             press on it leaves:
//               stays   the caret where it was, and the next key types
//                       there (twice: it sets back what the first press
//                       set)
//               menu    a menu, a layer: once Esc closes it the caret is
//                       where it was and the next key types there
//               closes  nothing: the press ends the writing, the box goes
//             scene: the state of slk the control shows in, when it is
//             not the box's first (box-contract.mjs stages it)
//   placeholder  slk words a placeholder for it, or { none: why }
//   fills     how the page puts text in it that he did not type just now:
//             'reload' (what he typed, after a reload), 'open' (it opens
//             holding text), or { none: why }
//   loses     the moves it does not keep his text through, each with why:
//             switch (slk shows another thread or conversation), reload
const tools = (dock) => [
  { sel: `${dock} .tool[data-list="emoji"]`, what: 'Emoji', press: 'stays' },
  { sel: `${dock} .tool[data-list="mention"]`, what: 'Mention someone', press: 'stays' },
  { sel: `${dock} .tool[data-attach]`, what: 'Attach a file', press: 'stays' },
  { sel: `${dock} .dp-tool`, what: 'Preview the draft', press: 'stays', twice: true },
];
export const messageBoxes = [
  {
    name: 'reply',
    what: "the thread's reply box",
    made: ['index.html <textarea id="box"', 'box.js makeBox(compose,'],
    field: '#box',
    marks: 'slack',
    rests: 1,
    frame: '#box-shell',
    regions: ['#box-shell'],
    send: { sel: '#send', then: 'empties' },
    controls: [
      ...tools('#compose'),
      { sel: '#compose .also', what: 'Also send to', press: 'stays', twice: true },
    ],
    placeholder: true,
    fills: 'reload',
  },
  {
    name: 'channel',
    what: "the channel's message box",
    made: ['channel.js makeBox(chanDock,'],
    field: '#col-chan .box textarea',
    marks: 'slack',
    rests: 1,
    frame: '#col-chan .box',
    regions: ['#col-chan .box'],
    send: { sel: '#col-chan .send', then: 'empties' },
    controls: tools('#col-chan'),
    placeholder: true,
    fills: 'reload',
  },
  {
    name: 'edit',
    what: 'the box a message of his own is edited in',
    made: ['edit.js <textarea rows="1" aria-label="Edit message">'],
    field: '.editor textarea',
    marks: 'slack',
    rests: 1,
    frame: '.editor',
    regions: ['.editor'],
    send: { sel: '.editor .save', then: 'closes' },
    controls: [
      { sel: '.editor .cancel', what: 'Cancel', press: 'closes' },
    ],
    placeholder: { none: 'an edit opens holding the message\'s text' },
    fills: 'open',
    loses: {
      switch: 'another thread or conversation in its column ends the edit, as slk ends its own on a switch (edit.js)',
      reload: 'the open edit is the page\'s own state: after a reload E asks slk for the message\'s text again',
    },
  },
  {
    name: 'session',
    what: "the Claude Code panel's box",
    made: ["session.js make('textarea', 'sp-field')"],
    look: 't3',
    field: '#session-box',
    marks: 'markdown',
    rests: 2,
    frame: '#session .sp-boxrow',
    regions: ['#session .sp-boxrow', '#session .sp-foot'],
    send: { sel: '#session .sp-send', then: 'empties', changes: 'working' },
    controls: [
      { sel: '#session .sp-int', what: 'Interrupt', press: 'stays', scene: 'working' },
      { sel: '#session .sp-opt[data-option="model"]', what: 'the model option', press: 'menu' },
      // The mode's chip is in the box only while the mode is not the one a
      // session starts in with no choice of his (session.css,
      // data-default): the options scene has Accept edits.
      { sel: '#session .sp-opt[data-option="mode"]', what: 'the mode option', press: 'menu', scene: 'options' },
      // Set when a session starts: while one runs a press opens nothing
      // and says so.
      ...['where', 'chrome'].map((o) => ({ sel: `#session .sp-opt[data-option="${o}"]`, what: `the ${o} option`, press: 'stays' })),
    ],
    placeholder: true,
    fills: 'reload',
  },
];

// The text boxes the page's code makes that are no message box, each with
// why: where static.mjs finds it, a selector for it on the page, and why
// the rows are not its.
export const otherTextBoxes = [
  { made: ['../form.go <textarea class="ff-in"'], field: 'textarea.ff-in', why: 'a field of a form an app sent: it has the form\'s height, and the form\'s Submit sends it with the other fields' },
];
