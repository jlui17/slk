package foldrules

import (
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"
)

// Message is what a rule reads of one message.
type Message struct {
	// Sender is the sender's name as the message's row shows it: for an
	// app that names itself on each message, that name.
	Sender string
	// FromApp says an app sent it: its row carries the APP tag.
	FromApp bool
	// MentionsReader says the message mentions the reader: by name,
	// through @here, @channel or @everyone, or through a usergroup he
	// is in.
	MentionsReader bool
	// Text gives the message's text as the reader reads it: no markup, a
	// mention as its name, a link as its words, one "\n" between lines.
	// It is asked for only when a rule needs the text, and at most once
	// a Match. Nil reads as no text.
	Text func() string
	// Source, when it is not "", is what Text reads its text from: the
	// same Source gives the same text. A Set remembers its answers by it.
	Source string
}

// TextOf is a Message's Text for text already at hand.
func TextOf(text string) func() string { return func() string { return text } }

// Place is where a message is: its conversation, and the thread it is
// in. A thread's first message is in that thread (its own ts); a message
// in no thread has no ThreadTS.
type Place struct {
	ChannelID string
	ThreadTS  string
}

// reaches reports whether r applies at p.
func (r Rule) reaches(p Place) bool {
	switch r.Where {
	case WhereEverywhere:
		return true
	case WhereChannel:
		return r.ChannelID == p.ChannelID
	case WhereThread:
		return r.ChannelID == p.ChannelID && r.ThreadTS == p.ThreadTS
	}
	return false
}

// Why a matched message is shown whole (Match.Kept).
const KeptMention = "mention"

// Match is what a rule says of a message it matches.
type Match struct {
	Rule Rule
	// Kept says why the message is not folded all the same, "" when it
	// is: KeptMention for one that mentions the reader, which is always
	// shown whole.
	Kept string
	// Line is the words of its one line (Line), and Key what differs in
	// its sender's name from other messages of the rule (Key).
	Line string
	Key  string
}

// Set is rules ready to match: each checked, and its regular expression
// compiled once. The zero Set holds none.
type Set struct {
	rules   []*compiled
	answers *answers
	// off is the rules that are off, in the same order: they fold
	// nothing, and Would says which of them would fold a message. would
	// remembers its answers as answers does Match's.
	off   []*compiled
	would *answers
}

type compiled struct {
	Rule
	// starts and contains are TextStarts and TextContains in lower case.
	starts, contains string
	pattern          *pattern
}

// Compile is the rules of rs that are on, in rs's order, ready to
// match. A rule Checked refuses is left out: a row a newer or an older
// slk wrote is not obeyed. So is one whose pattern takes those before it
// past MaxStepsTogether, which Book.Save lets no rule do. The rules that
// are off are kept beside them for Would, under the same bound of their
// own.
func Compile(rs []Rule) Set {
	s := Set{answers: newAnswers(), would: newAnswers()}
	steps, offSteps := 0, 0
	for _, r := range rs {
		r, err := r.Checked()
		if err != nil {
			continue
		}
		to, budget := &s.rules, &steps
		if !r.On {
			to, budget = &s.off, &offSteps
		}
		pattern, _ := compilePattern(r.TextMatches)
		if *budget += r.patternSteps(); *budget > MaxStepsTogether && pattern != nil {
			continue
		}
		*to = append(*to, &compiled{Rule: r, starts: strings.ToLower(r.TextStarts), contains: strings.ToLower(r.TextContains), pattern: pattern})
	}
	return s
}

// Reaches reports whether any rule of s applies at p: with none, no
// message there is worth asking about.
func (s Set) Reaches(p Place) bool {
	for _, r := range s.rules {
		if r.reaches(p) {
			return true
		}
	}
	return false
}

// Match is the first rule of s that applies at p and matches m. A
// message folds when any rule that is on matches it; the first one names
// it.
func (s Set) Match(p Place, m Message) (Match, bool) {
	for i, r := range s.rules {
		if !r.reaches(p) || !r.sentAs(m) {
			continue
		}
		// From here the text is needed, for r's conditions or its line.
		if m.Source == "" {
			return decide(s.rules[i:], p, m)
		}
		k := s.answers.keyOf(p, m)
		given, ok := s.answers.get(k)
		if !ok {
			given.match, given.matched = decide(s.rules[i:], p, m)
			s.answers.keep(k, given)
		}
		return given.match, given.matched
	}
	return Match{}, false
}

// Would is the first rule of s that is off and would fold m at p if it
// were on: it applies there, matches m, and m does not mention the
// reader. It is asked of a message no rule that is on matches, so the
// page can say what a rule that is off would fold where the reader is.
// As Match, it reads the text only when a rule that is off applies at p
// and takes m's sender, and remembers its answer by m's Source: a draw
// after the first asks about new messages alone.
func (s Set) Would(p Place, m Message) (Rule, bool) {
	if m.MentionsReader {
		return Rule{}, false
	}
	for i, r := range s.off {
		if !r.reaches(p) || !r.sentAs(m) {
			continue
		}
		if m.Source == "" {
			return wouldBe(s.off[i:], p, m)
		}
		k := s.would.keyOf(p, m)
		given, ok := s.would.get(k)
		if !ok {
			given.match.Rule, given.matched = wouldBe(s.off[i:], p, m)
			s.would.keep(k, given)
		}
		return given.match.Rule, given.matched
	}
	return Rule{}, false
}

// wouldBe is the first of rules, which are off, that applies at p and
// matches m.
func wouldBe(rules []*compiled, p Place, m Message) (Rule, bool) {
	text := reading{of: m.Text}
	if r := first(rules, p, m, &text); r != nil {
		return r.Rule, true
	}
	return Rule{}, false
}

// OffReaches reports whether any rule of s that is off applies at p.
func (s Set) OffReaches(p Place) bool {
	for _, r := range s.off {
		if r.reaches(p) {
			return true
		}
	}
	return false
}

// decide is the first of rules that applies at p and matches m, and what
// it says of m.
func decide(rules []*compiled, p Place, m Message) (Match, bool) {
	text := reading{of: m.Text}
	r := first(rules, p, m, &text)
	if r == nil {
		return Match{}, false
	}
	return r.says(m, &text), true
}

// first is the first of rules that applies at p and matches m, nil for
// none.
func first(rules []*compiled, p Place, m Message, text *reading) *compiled {
	for _, r := range rules {
		if r.reaches(p) && r.sentAs(m) && r.matchesText(text) {
			return r
		}
	}
	return nil
}

// says is what r says of m, which it matches.
func (r *compiled) says(m Message, text *reading) Match {
	match := Match{Rule: r.Rule, Key: Key(r.Rule, m.Sender)}
	if m.MentionsReader {
		match.Kept = KeptMention
	} else {
		match.Line = Line(text.Text(), r.Show)
	}
	return match
}

// reading is a message while rules are asked about it: its text, and its
// text with case ignored, each worked out when a rule first needs it and
// once for all of them.
type reading struct {
	of             func() string
	text, lower    string
	asked, lowered bool
	longS          bool // lower holds "ſ" (holdsOne)
}

func (t *reading) Text() string {
	if !t.asked && t.of != nil {
		t.text = t.of()
	}
	t.asked = true
	return t.text
}

func (t *reading) Lower() string {
	if !t.lowered {
		t.lower = strings.ToLower(t.Text())
		t.longS = strings.Contains(t.lower, "ſ")
	}
	t.lowered = true
	return t.lower
}

// sentAs reports whether the conditions r has on the sender hold for m.
// They are asked before those on the text, so a rule on the sender asks
// for the text only of that sender's messages.
func (r *compiled) sentAs(m Message) bool {
	return (r.SenderStarts == "" || strings.HasPrefix(m.Sender, r.SenderStarts)) &&
		(r.SenderIs == "" || m.Sender == r.SenderIs) &&
		(!r.FromApp || m.FromApp)
}

// matchesText reports whether the conditions r has on the text hold for
// it, the cheapest asked first.
func (r *compiled) matchesText(text *reading) bool {
	if r.starts != "" && !startsLower(strings.TrimSpace(text.Text()), r.starts) {
		return false
	}
	if r.contains != "" && !strings.Contains(text.Lower(), r.contains) {
		return false
	}
	if r.FromAnotherChannel && !SentFromAnotherChannel(text.Text()) {
		return false
	}
	if r.pattern != nil && !r.pattern.matches(text) {
		return false
	}
	return true
}

// startsLower reports whether text in lower case starts with words, which
// are in lower case. It reads no further into text than words go.
func startsLower(text, words string) bool {
	for _, c := range text {
		if words == "" {
			return true
		}
		want, size := utf8.DecodeRuneInString(words)
		if unicode.ToLower(c) != want {
			return false
		}
		words = words[size:]
	}
	return words == ""
}

// sentBy is the line an app ends a message with when it posts it from
// another channel: "Sent by <name> in #channel", and after it, at most,
// a middle dot and a link's words ("· thread").
var sentBy = regexp.MustCompile(`^Sent by \S.* in #[^\s#·]+(\s*·\s*\S.*)?$`)

// SentFromAnotherChannel reports whether text, a message's text as the
// reader reads it, ends with that line.
func SentFromAnotherChannel(text string) bool {
	text = strings.TrimSpace(text)
	if i := strings.LastIndexByte(text, '\n'); i >= 0 {
		text = strings.TrimSpace(text[i+1:])
	}
	return sentBy.MatchString(text)
}

// Count is what the dialog and the command line say of a rule before it
// is kept: of msgs, the messages of the place slk shows, how many r
// matches where it applies, how many of those mention the reader and
// stay whole, and the first one that folds, as its line will read. It
// reads r as on, whatever r.On says: the count is of what the rule
// would fold.
type Count struct {
	Of       int // the messages counted over
	Matches  int // those r matches, the ones that stay whole included
	Mentions int // those of them that mention the reader
	// Sample is the first match that folds; nil when none does.
	Sample *Match
}

// Placed is a message and where it is. CountOf keeps in it what it read
// of the message, so a caller that holds the messages between two counts,
// as the dialog's keys ask for, has each read and put in lower case once.
type Placed struct {
	Place   Place
	Message Message
	read    *reading
}

func (pm *Placed) reading() *reading {
	if pm.read == nil {
		pm.read = &reading{of: pm.Message.Text}
	}
	return pm.read
}

// MatchPlaced is Match for a message its caller holds, by what a count
// before it read of the message.
func (s Set) MatchPlaced(pm *Placed) (Match, bool) {
	r := first(s.rules, pm.Place, pm.Message, pm.reading())
	if r == nil {
		return Match{}, false
	}
	return r.says(pm.Message, pm.read), true
}

// CountOf counts r over msgs. r must be one Checked took. Two counts of
// the same msgs may not run at once.
func CountOf(r Rule, msgs []Placed) Count {
	r.On = true
	rules := Compile([]Rule{r}).rules
	c := Count{Of: len(msgs)}
	for i := range msgs {
		pm := &msgs[i]
		matched := first(rules, pm.Place, pm.Message, pm.reading())
		if matched == nil {
			continue
		}
		c.Matches++
		switch {
		case pm.Message.MentionsReader:
			c.Mentions++
		case c.Sample == nil:
			sample := matched.says(pm.Message, pm.read)
			c.Sample = &sample
		}
	}
	return c
}
