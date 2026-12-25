package foldrules

import (
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"
)

// MaxLine is the most characters of a message's one line slk hands the
// page, which cuts it to the row's width with an ellipsis.
const MaxLine = 300

// Line is the words of a folded message's one line: text, a message's
// text as the reader reads it, on one line; from its start, or, for
// ShowAfterFirstSentence, from after its first sentence. Messages of one
// kind tend to open with the same sentence, so the start would be the
// same on every line. A sentence ends at the first ".", "!" or "?" that
// a space follows; a text of one sentence shows from its start.
//
// The line is the message's own words: the "Sent by <name> in #channel"
// an app ends a message with when it posts it from another channel
// (SentFromAnotherChannel) is no part of it, unless the text is that
// line alone.
func Line(text, show string) string {
	text = beforeSentBy(text)
	if show == ShowAfterFirstSentence {
		if rest := afterFirstSentence(text); rest != "" {
			text = rest
		}
	}
	return firstWords(text)
}

// beforeSentBy is text without the "Sent by" line that ends it, when
// words stand over that line; text as it is otherwise.
func beforeSentBy(text string) string {
	end := strings.TrimRightFunc(text, unicode.IsSpace)
	i := strings.LastIndexByte(end, '\n')
	if i < 0 || !sentBy.MatchString(strings.TrimSpace(end[i+1:])) || strings.TrimSpace(end[:i]) == "" {
		return text
	}
	return end[:i]
}

// afterFirstSentence is text from the word after its first sentence, ""
// when it has no more than one.
func afterFirstSentence(text string) string {
	for from := 0; ; {
		i := strings.IndexAny(text[from:], ".!?")
		if i < 0 {
			return ""
		}
		from += i + 1
		if next, _ := utf8.DecodeRuneInString(text[from:]); unicode.IsSpace(next) {
			return strings.TrimLeftFunc(text[from:], unicode.IsSpace)
		}
	}
}

// firstWords is the first MaxLine characters of text on one line, with
// one space between its words. It reads no further into text than that.
func firstWords(text string) string {
	var b strings.Builder
	chars, cut, space := 0, 0, false
	put := func(piece string) {
		b.WriteString(piece)
		if chars++; chars == MaxLine {
			cut = b.Len()
		}
	}
	for i := 0; i < len(text); {
		c, size := utf8.DecodeRuneInString(text[i:])
		if unicode.IsSpace(c) {
			space = b.Len() > 0
		} else {
			if space {
				put(" ")
			}
			space = false
			put(text[i : i+size])
		}
		if chars > MaxLine {
			// The runes, and not the bytes, so that what is no text in
			// a line that is cut reads as the character for it.
			return string([]rune(b.String()[:cut]))
		}
		i += size
	}
	return b.String()
}

// Key is what differs in a sender's name from one message of r to the
// next: what follows the words r's SenderStarts names, without brackets
// ("Claude [reviewing PR 4127]" under "Claude [reviewing" gives
// "PR 4127"). A line that stands for several messages lists them. "" for
// a rule on anything else, and for a name that is those words and no
// more.
func Key(r Rule, sender string) string {
	if r.SenderStarts == "" || !strings.HasPrefix(sender, r.SenderStarts) {
		return ""
	}
	rest := strings.TrimSpace(strings.Map(func(c rune) rune {
		if strings.ContainsRune("[](){}", c) {
			return -1
		}
		return c
	}, sender[len(r.SenderStarts):]))
	return rest
}

// numberInName is where a sender's name starts to differ from one
// message to the next: its first number, with the short capital label
// before it ("PR 4127", "MR-12", "#7") and the space before that.
var numberInName = regexp.MustCompile(`\s*([A-Z]{1,6}[-#]?\s*)?#?[0-9]`)

// Like is the conditions "Fold messages like this…" starts from, for a
// message from sender, the name its row shows: the sender's name up to
// its first number, and that it is from an app when it is. A name with
// no number, or one that starts with its number, is taken whole. The
// sender is the steadiest sign of a kind of message: a bot's name with a
// number in it changes only in the number. The caller says where the
// rule applies and names it.
//
// The condition it gives always holds for sender, whatever the name: a
// name is cut before the first character a rule's words may not hold
// (notPlain: an emoji's variation selector or joiner, a space that is
// not " ") and at the most a rule's words may be, and what is left is
// what the name starts with. A name none of which can be kept gives no
// condition on the sender.
func Like(sender string, fromApp bool) Rule {
	r := Rule{On: true, FromApp: fromApp, Show: ShowStart}
	kept := sender
	if at := numberInName.FindStringIndex(kept); at != nil && strings.TrimSpace(kept[:at[0]]) != "" {
		kept = kept[:at[0]]
	}
	kept = PlainStart(kept)
	// A rule keeps its words trimmed (Checked), and the name is matched
	// as it is.
	switch words := strings.TrimSpace(kept); {
	case words == "":
	case words == sender:
		r.SenderIs = words
	case strings.HasPrefix(sender, words):
		r.SenderStarts = words
	}
	return r
}

// PlainStart is s before the first character a rule's words may not
// hold (notPlain), and the most a rule's words may be: what of the start
// of s a condition's words can be, so that the condition holds for s.
func PlainStart(s string) string {
	if at := strings.IndexFunc(s, notPlain); at >= 0 {
		s = s[:at]
	}
	if utf8.RuneCountInString(s) > MaxWords {
		s = string([]rune(s)[:MaxWords])
	}
	return s
}

// WithLike is r with the conditions Like gives for a message from
// sender added to its own: a condition r has on the sender's name
// stays, and r is for a message from an app when either says so. It is
// what the command line's --like does to the conditions given beside
// it.
func (r Rule) WithLike(sender string, fromApp bool) Rule {
	like := Like(sender, fromApp)
	if r.SenderStarts == "" && r.SenderIs == "" {
		r.SenderStarts, r.SenderIs = like.SenderStarts, like.SenderIs
	}
	r.FromApp = r.FromApp || like.FromApp
	return r
}

// Sentence says r as one sentence, the same wherever a rule is shown:
// `The sender's name starts with “Claude [reviewing” and it is from an
// app, in #dock-scheduler.` conversation is r's channel as slk names it
// (a channel with its "#", a direct message by its name), for a rule
// that has one.
func Sentence(r Rule, conversation string) string {
	var parts []string
	if r.SenderStarts != "" {
		parts = append(parts, "the sender's name starts with “"+r.SenderStarts+"”")
	}
	if r.SenderIs != "" {
		parts = append(parts, "the sender's name is exactly “"+r.SenderIs+"”")
	}
	if r.FromApp {
		parts = append(parts, "it is from an app")
	}
	if r.FromAnotherChannel {
		parts = append(parts, "it was sent from another channel")
	}
	if r.TextStarts != "" {
		parts = append(parts, "the text starts with “"+r.TextStarts+"”")
	}
	if r.TextContains != "" {
		parts = append(parts, "the text contains “"+r.TextContains+"”")
	}
	if r.TextMatches != "" {
		parts = append(parts, "the text matches “"+r.TextMatches+"”")
	}
	if len(parts) == 0 {
		return "No condition is chosen yet."
	}
	says := parts[0]
	if n := len(parts); n > 1 {
		says = strings.Join(parts[:n-1], ", ") + " and " + parts[n-1]
	}
	return strings.ToUpper(says[:1]) + says[1:] + ", " + whereWords(r, conversation) + "."
}

// Short says what r matches in a few words, for a list of many rules:
// `sender is “Customs feed” · text starts with “Holds today” · from an
// app`. The sender is first, then what the text must be, then what most
// rules share, so two rules that differ do so early in the line. It
// says nothing of where r applies: a list groups its rules by that.
func Short(r Rule) string {
	var parts []string
	if r.SenderStarts != "" {
		parts = append(parts, "sender starts with “"+r.SenderStarts+"”")
	}
	if r.SenderIs != "" {
		parts = append(parts, "sender is “"+r.SenderIs+"”")
	}
	if r.TextStarts != "" {
		parts = append(parts, "text starts with “"+r.TextStarts+"”")
	}
	if r.TextContains != "" {
		parts = append(parts, "text contains “"+r.TextContains+"”")
	}
	if r.TextMatches != "" {
		parts = append(parts, "text matches “"+r.TextMatches+"”")
	}
	if r.FromApp {
		parts = append(parts, "from an app")
	}
	if r.FromAnotherChannel {
		parts = append(parts, "sent from another channel")
	}
	return strings.Join(parts, " · ")
}

// reachTitle is the most characters of a thread's title that Reach
// shows.
const reachTitle = 26

// Reach says where r applies as the page says it after "in" and "for":
// "#dock-scheduler", "every channel", "this thread", "the thread
// “Planner database: nightly…”", "one thread of #deploys". conversation
// is r's as slk names it. For a rule of one thread, here says the
// reader has that thread open, and title is the title slk has for it,
// "" for none: cut at a word, it names a thread that is not open.
func Reach(r Rule, conversation, title string, here bool) string {
	if conversation == "" {
		conversation = r.ChannelID
	}
	switch {
	case r.Where == WhereEverywhere:
		return "every channel"
	case r.Where != WhereThread:
		return conversation
	case here:
		return "this thread"
	case title != "":
		return "the thread “" + cutAtWord(title, reachTitle) + "”"
	}
	return "one thread of " + conversation
}

// cutAtWord is s when it has at most most characters, else its words
// that fit in most, then "…": the last word that does not fit goes
// whole, and a first word longer than most is cut inside.
func cutAtWord(s string, most int) string {
	chars := []rune(s)
	if len(chars) <= most {
		return s
	}
	cut := string(chars[:most+1])
	if at := strings.LastIndex(cut, " "); at > 0 {
		return strings.TrimRight(cut[:at], " ") + "…"
	}
	return string(chars[:most]) + "…"
}

// whereWords says where r applies.
func whereWords(r Rule, conversation string) string {
	if conversation == "" {
		conversation = r.ChannelID
	}
	switch r.Where {
	case WhereThread:
		return "in one thread of " + conversation
	case WhereChannel:
		return "in " + conversation
	}
	return "in every channel"
}
