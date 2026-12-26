## Markers and names sent as text

What the Slack app sends as the characters typed, or as a code block,
and upstream's converter (`TranslateMentionsForSend`, then
`mrkdwn.Convert`) sent as something else:

- **Markers with nothing between them.** Upstream's parser reads two
  of a style marker side by side as an empty run and drops both: two
  ticks alone converted to nothing and could not be sent, and three
  ticks that no fence closes were sent as one tick. `memoStyled` wraps every
  styled run in `runHoldingSomething` (`parser_fork.go`), which fails
  an empty run, so its markers are text. It sits above the memo, so a
  parse without one has the rule too. The text an edit or a Slack draft
  puts in the box is written to match: code that holds nothing (only
  white space, or a blank line inside code, which the Slack app can
  store) gets no ticks (`codeSpanOfSomething`,
  `richtext_mrkdwn_user_fork.go`), where upstream wrote an empty pair
  and relied on the parser dropping it.
- **A fence opened after text on its line.** Upstream's parser tries a
  fenced block only where a line starts, so `log: ```` with the code on
  the lines below was no block: its ticks were text and a name in its
  code was a mention. In the Slack app a fence opens a block wherever
  it is. Every element of a section is parsed through `untilFence`,
  which fails where a fence starts that another fence closes with text
  between them, so the section (or the styled run around it, whose
  marker is then text) ends there and the next element parsed is the
  block. Text is something other than white space: six ticks in a row
  after text, and two fences with only spaces or blank lines between
  them, are text (`holdingText`). This changes
  "see ```x``` this": it was one paragraph with x as inline code (by
  way of the two empty runs around the x) and is now a paragraph, a
  code block and a paragraph, as in the Slack app. What follows the
  closing fence of such a block on its line is the rest of that line,
  not a line's start: `block` parses it through `restOfFenceLine` as
  text or one more block, so "use ```foo()``` - it works" ends in the
  text " - it works" and not in a bullet. A block that starts its line
  keeps upstream's reading of what follows it.
- **A fence on a quote's line.** A quote's line is in the quote to its
  end. "> a ```x``` b" sent the quote "a ", the code with no border
  and " b" as a paragraph, so part of what he quoted went out as his
  own words beside the quote; "> ```x``` b", whose fence starts the
  line and was a quoted block already, sent " b" the same way. Now the
  block has the quote's border and the text after its closing fence is
  a quote, at the quote's depth (`lateQuote`, `inQuoteOfItsLine`,
  `TestAQuotesLineStaysInTheQuoteToItsEnd`); a list item after a block
  that starts the line gets the border too. The code is what is
  between the fences as typed: a "> " at the start of a line inside
  the block is part of the code, as in a block that starts a quote's
  line. A choice: the block is the quote's whole, its closing line
  too, so in "> ```", "code", "``` my own reply" on three lines the
  " my own reply" after the closing fence is sent in the quote, though
  that line has no ">". The line ends at its line break: "\n", "\r",
  or the two of "\r\n" after the text (`midLine`,
  `TestALineAfterABlockAndACarriageReturnIsTheNextLine`,
  `TestAQuotesLineEndsAtBothCharactersOfItsLineBreak`). A line break
  on its own is never a quote
  (`TestALineBreakAfterAQuotesBlockIsNoQuote`). Limits: a block reads
  one character of "\r\n", as upstream's does, so the "\n" is sent as a
  line break of the sender's own after it; and the line break after the
  second block on a line starts the paragraph below, with or without a
  quote.
- **A fence that starts a list item.** "- ```x```" (and `*`, `1.`) is
  a bullet holding the code x, as upstream sends it: `itemSection`
  reads a fence that starts an item and closes on its line as code in
  the item, where `untilFence` would end the item before it and leave
  an item that holds nothing beside a block. A fence that starts an
  item and closes on a line below is a block with no item: the marker
  is sent as the text it is.
- **A name right before a fence.** "hi @owen```x```" sent the name as
  text beside the block: upstream's loop takes a name only before
  white space, a mark or the text's end (`endsMention`). The loop's
  test is `endsName`, which a fence that opens a block passes too
  (`mrkdwn.OpensBlock`, the parser's own test), so the name is a
  mention as it would be at a line's end. Ticks that open no block end
  no name.
- **A name inside a word.** `me@here.com` was sent as an `@here`
  broadcast: upstream's loop tests the character after a name, not the
  one before. Its test also asks `nameIsText`: a name is text when the
  nearest letter before it, back over the marks on that letter and the
  digits after it, is a letter of a script that puts spaces between
  its words (`café@here.com` with its accent as a mark of its own,
  `v2@owen`), and when digits and no letter come before it (`+1@owen`).
  One `_`, `+` or `-` right before the name is part of the word when a
  letter, a digit or a mark comes before it (`bob+@here.com`). A letter
  written with no space between words does not make a word (Han,
  Hiragana, Katakana, Hangul, Thai, Lao, Khmer and Myanmar by Go's
  `unicode` tables, any rune with Unicode's Ideographic property, and
  the Japanese long vowel mark ー, which is in none of them): a name
  after it is a mention, as before, with digits between or not
  (`資料2@owen`). The rule's price: `cc@owen`, `thanks@here` and
  `@owen@here`, typed with no space, pinged before and are text now.
- **A name in code or in a link.** `@channel` in a fenced block or
  between ticks was sent as the text `<!channel>`, and
  `https://social.example/@here` as a link to the site and an `@here`
  broadcast: the loop wrote the wire form before the parser read the
  text. `mrkdwn.CodeAndLinkSpans` gives where the typed text holds code
  and links, from the parser itself. The memo notes each fenced block's
  text (`notingCode`), each link (`notingLinks`, around every element of
  a section: a bare address, a mail address, `[text](address)` and
  `<address|text>`), and, when a run outside every other run is kept,
  which is never given up, the code runs and the links in it
  (`noteRun`). `hideTextMentions` swaps each `@` and `#` in
  those spans for a rune the text does not hold before upstream's loop
  runs, and puts them back in what the loop returns. A name the parser
  would take for the start of an address had it not been one
  (`@owen.so`) is a mention.
- **A name right after a link.** `medium.com/@owen` pinged owen and
  linked `medium.com/`: as typed the text holds no link (upstream's
  parser reads `medium.com/` as a user name before the `@`), and the
  token the loop wrote ended an address. A name that follows a link
  with nothing between them is text. `textTriggers` asks the parser:
  every token starts with `<`, so it reads the text once more with a
  `<` in place of each `@` and `#` that follows something other than
  white space, and one where a link then ends is hidden with those in
  code and links. This holds for every kind of link, a labelled one
  too (`[notes](https://social.example/a)@here`). With a space
  between, or a mark the link leaves out, the name is a mention
  (`https://social.example @here`, `social.com,@owen`). The text is
  sent as typed: `medium.com/@owen` is text and no link.

`MentionsForEdit` leaves a token in wire form inside a word, in code,
in a link and right after a link (`textMentions.ifMention`), since its
name would be sent as text. A link that stops at a token can go on
through a name: `https://social.example#` and a mention, written as
`https://social.example#@owen`, is one link. So `ifMention` reads what
the token touches, the text around it up to white space, with the name
written in the token's place, and asks `textTriggers` whether the name
is text there; a link that holds white space is in the spans of the
text as it stands. A group's token in wire form holds its
`@handle` as a label, which the loop took for a mention and wrapped in
a second token; `nameIsText` leaves it alone too.

Tests: `TestMarkersWithNothingBetweenStayText`,
`TestFenceOpenedAfterTextIsABlock`, `TestMentionInsideAWordIsText`,
`TestTicksInARowBeforeCodeStayText`,
`TestEditSource_CodeHoldingNothingAddsNoTicks`,
`TestMentionInCodeIsText`, `TestMentionInAFenceOpenedAfterTextIsText`,
`TestMentionInALinkIsText`, `TestMentionsForEditKeepsWhatWouldBeText`,
`TestMentionsForEditKeepsAMentionAfterALink`,
`TestGroupTokenInWireFormIsSentAsItIs`,
`TestListItemThatStartsWithAFence`,
`TestFenceAfterTextHoldsTextAndItsLineGoesOn`,
`TestMentionBeforeAFenceThatOpensABlock`,
`TestNameRightAfterALinkIsText` and
`TestUntouchedEditKeepsAMentionAfterALink`. Three tests run over
generated texts: `TestCodeAndLinkSpansAreWhatConvertMakes` compares,
text by text, the spans with the code and the links of the converted
block (ticks in a row of every length up to ten among the texts, of
which it counts that none is dropped);
`TestNoMentionIsWrittenIntoCodeOrALink` checks that each name the loop
writes as a mention has its `@` or `#` outside the spans of the text
typed, that its token lies outside the code of the text sent, and that
no link of the text sent ends where the token starts; and
`TestUntouchedEditKeepsEachMention` stores messages strung from
mentions, addresses, marks, ticks and fences, and checks that an edit
saved with nothing changed holds the same mentions.

Rejected:

- **Finding code and links in the box's package, by scanning the
  text.** It would repeat the parser's rules for which tick opens and
  which closes and for what is an address, and drift from them.
- **Cutting the text at its code and translating each piece.**
  Upstream's loop would run once per piece, from a fork wrapper every
  caller would have to call, and a name beside a tick would end at the
  cut where the loop reads the next character.
- **Testing each name against the code in the text as it stands.**
  What the loop writes moves the text after it, so the text would be
  parsed again after every name written.
- **Reading a token's whole line with its name written, in
  `ifMention`.** The line is parsed once for each token on it: 100
  mentions on one line took 0.65 s to put in the box, and 400 took
  9 s. Reading what the token touches took 13 ms and 57 ms.
- **A list of the marks a link leaves out, in `ifMention`.** It walked
  back over `,.?!:;*~_` to find a link before the token, and missed
  every other way a link takes a name in (`#`, `$`, `%`, `&`, `'`,
  `=`, `^`, a tick, `{`, `|`, `}`): an edit saved with nothing changed
  dropped the mention.

The price of the link rules, beside that of the word rule above:
`https://social.example/a,@owen`, typed with no space, is one link and
pings no one (the address goes on through the comma and the name), and
`_it_@owen` is text while `*b*@owen` pings (the `_` before a name is
part of a word).

Limits: a block opened after text in a list item ends the item, and is
drawn outside it. A name the loop writes
can still be taken into something else by the parser and mention no
one: between two colons with no space (`:@here:`) it is sent as an
emoji of that name, and after an `<address` typed with no `>` the `>`
of its wire form closes the address, so it is sent as part of that
link. A token between two colons is read the same way, which an edit
can meet: the box writes each link with its scheme, whose colon can
close an emoji a colon before the mention opened
(`TestUntouchedEditKeepsEachMention` counts these and leaves them
out).

An edit saved with nothing changed can still change the text, since
the box holds each block on lines of its own: it adds a line break
before a block that followed text on its line (upstream does the
same); text after such a block that starts with a list marker
(" - it works") becomes a list; a list marker that stood
before a fence closed on a line below becomes an item that holds
nothing; and nine ticks in a row before code come back as other text
and code.
