package foldrules

import (
	"strings"
	"testing"
)

var kiosk = Place{ChannelID: "C0KIOSK01", ThreadTS: "1765400000.000100"}

// reviewMessage is one of an app's review updates, posted from another
// channel under a name the app gives each message.
func reviewMessage() Message {
	return Message{
		Sender:  "Claude [reviewing PR 4127]",
		FromApp: true,
		Text: TextOf("From the reviewer of PR 4127, Slot conflict check on the server, for the author session; nothing needed from Sam. " +
			"Round 1 found two blocking problems.\nSent by Claude in #code-review · thread"),
	}
}

func match(t *testing.T, r Rule, p Place, m Message) (Match, bool) {
	t.Helper()
	checked, err := r.Checked()
	if err != nil {
		t.Fatalf("the rule %+v is refused: %v", r, err)
	}
	return Compile([]Rule{checked}).Match(p, m)
}

func TestMatch_EveryConditionOfTheRuleMustHold(t *testing.T) {
	person := Message{Sender: "Noor Haddad", Text: TextOf("I moved the Thursday cutover.")}
	agent := Message{Sender: "Claude", FromApp: true, Text: TextOf("Both pull requests are up.")}
	for name, tc := range map[string]struct {
		change func(*Rule)
		m      Message
		want   bool
	}{
		"the review update":                  {func(*Rule) {}, reviewMessage(), true},
		"a person":                           {func(*Rule) {}, person, false},
		"the app under its own name":         {func(*Rule) {}, agent, false},
		"the name, and not from an app":      {func(*Rule) {}, Message{Sender: "Claude [reviewing PR 4127]"}, false},
		"the name in another case":           {func(*Rule) {}, Message{Sender: "claude [reviewing PR 4127]", FromApp: true}, false},
		"the name exactly":                   {func(r *Rule) { r.SenderStarts, r.SenderIs = "", "Claude" }, agent, true},
		"the name exactly, and it is longer": {func(r *Rule) { r.SenderStarts, r.SenderIs = "", "Claude" }, reviewMessage(), false},
		"sent from another channel":          {func(r *Rule) { r.FromAnotherChannel = true }, reviewMessage(), true},
		"not sent from another channel":      {func(r *Rule) { r.SenderStarts, r.FromAnotherChannel = "", true }, agent, false},
		"the text starts with, case ignored": {func(r *Rule) { r.TextStarts = "from the REVIEWER of PR" }, reviewMessage(), true},
		"the text starts with other words":   {func(r *Rule) { r.TextStarts = "Round 1" }, reviewMessage(), false},
		"the text contains, case ignored":    {func(r *Rule) { r.TextContains = "BLOCKING problems" }, reviewMessage(), true},
		"the text does not contain":          {func(r *Rule) { r.TextContains = "approved" }, reviewMessage(), false},
		"the text matches the pattern":       {func(r *Rule) { r.TextMatches = `round \d+ found` }, reviewMessage(), true},
		"the text does not match":            {func(r *Rule) { r.TextMatches = `^round \d+ found` }, reviewMessage(), false},
		"a pattern with its case kept":       {func(r *Rule) { r.TextMatches = `(?-i)round 1` }, reviewMessage(), false},
		"only that it is from an app":        {func(r *Rule) { r.SenderStarts = "" }, agent, true},
	} {
		r := review()
		tc.change(&r)
		if _, got := match(t, r, kiosk, tc.m); got != tc.want {
			t.Errorf("%s: matched %v, want %v", name, got, tc.want)
		}
	}
}

// An app that names itself on each message ("Claude [reviewing PR
// 4127]") is matched by the name its row shows, and is from an app.
func TestMatch_AnAppsNameOfTheMessageIsTheSender(t *testing.T) {
	m, ok := match(t, review(), kiosk, reviewMessage())
	if !ok || m.Key != "PR 4127" {
		t.Errorf("matched %v with the key %q, want a match keyed PR 4127", ok, m.Key)
	}
}

func TestMatch_ARuleReachesOnlyItsPlace(t *testing.T) {
	otherThread := Place{ChannelID: kiosk.ChannelID, ThreadTS: "1765400999.000100"}
	inChannel := Place{ChannelID: kiosk.ChannelID}
	elsewhere := Place{ChannelID: "C0YARDOPS", ThreadTS: kiosk.ThreadTS}
	for name, tc := range map[string]struct {
		where string
		at    Place
		want  bool
	}{
		"a thread's rule in its thread":           {WhereThread, kiosk, true},
		"a thread's rule in the next thread":      {WhereThread, otherThread, false},
		"a thread's rule in the channel":          {WhereThread, inChannel, false},
		"a thread's rule in another channel":      {WhereThread, elsewhere, false},
		"a channel's rule in a thread of it":      {WhereChannel, otherThread, true},
		"a channel's rule in the channel":         {WhereChannel, inChannel, true},
		"a channel's rule in another channel":     {WhereChannel, elsewhere, false},
		"a rule for every channel, anywhere":      {WhereEverywhere, elsewhere, true},
		"a rule for every channel, in the thread": {WhereEverywhere, kiosk, true},
	} {
		r := review()
		r.Where, r.ThreadTS = tc.where, kiosk.ThreadTS
		if _, got := match(t, r, tc.at, reviewMessage()); got != tc.want {
			t.Errorf("%s: matched %v, want %v", name, got, tc.want)
		}
	}
}

func TestMatch_AMessageThatMentionsTheReaderIsKeptWhole(t *testing.T) {
	m := reviewMessage()
	m.MentionsReader = true
	got, ok := match(t, review(), kiosk, m)
	if !ok || got.Kept != KeptMention || got.Line != "" {
		t.Errorf("got %+v (matched %v), want a match kept whole for its mention, with no line", got, ok)
	}
	if got.Rule.Name != "Review updates" {
		t.Errorf("the match names the rule %q, want Review updates: the note on the message names it", got.Rule.Name)
	}
}

func TestMatch_TheLineIsTheRulesChoice(t *testing.T) {
	r := review()
	got, _ := match(t, r, kiosk, reviewMessage())
	if want := "Round 1 found two blocking problems."; got.Line != want {
		t.Errorf("after the first sentence the line is %q, want %q", got.Line, want)
	}
	r.Show = ShowStart
	got, _ = match(t, r, kiosk, reviewMessage())
	if !strings.HasPrefix(got.Line, "From the reviewer of PR 4127,") {
		t.Errorf("from the start the line is %q", got.Line)
	}
}

func TestCompile_ARuleThatIsOffOrRefusedMatchesNothing(t *testing.T) {
	off := review()
	off.On = false
	refused := review()
	refused.TextMatches = "("
	noCondition := Rule{Name: "Everything", On: true, Where: WhereEverywhere, Show: ShowStart}
	s := Compile([]Rule{off, refused, noCondition})
	if _, ok := s.Match(kiosk, reviewMessage()); ok || s.Reaches(kiosk) {
		t.Error("a rule that is off, one Checked refuses and one with no condition matched or reached a place")
	}
	if _, ok := (Set{}).Match(kiosk, reviewMessage()); ok {
		t.Error("no rules matched a message")
	}
}

// A rule that is off folds nothing, and Would names it for a message it
// would fold: one it reaches and matches, which does not mention the
// reader. A rule Checked refuses is never named.
func TestWould_NamesTheFirstRuleThatIsOffAndWouldFoldTheMessage(t *testing.T) {
	off := review()
	off.ID, off.On = "0ff00001", false
	apps := Rule{ID: "0ff00002", Name: "Apps", Where: WhereEverywhere, FromApp: true, Show: ShowStart}
	refused := review()
	refused.ID, refused.On, refused.TextMatches = "0ff00003", false, "("
	s := Compile([]Rule{refused, off, apps})

	if _, ok := s.Match(kiosk, reviewMessage()); ok {
		t.Fatal("a rule that is off folded a message")
	}
	if r, ok := s.Would(kiosk, reviewMessage()); !ok || r.ID != "0ff00001" {
		t.Errorf("in its channel the review update would be folded by %q (%v), want the first rule that is off", r.ID, ok)
	}
	yard := Place{ChannelID: "C0YARDOPS"}
	if r, ok := s.Would(yard, reviewMessage()); !ok || r.ID != "0ff00002" {
		t.Errorf("in another channel it would be folded by %q (%v), want the rule for every channel", r.ID, ok)
	}
	mention := reviewMessage()
	mention.MentionsReader = true
	if r, ok := s.Would(kiosk, mention); ok {
		t.Errorf("a message that mentions the reader would be folded by %q, want none: it stays whole", r.ID)
	}
	person := Message{Sender: "Sam", Text: TextOf("looks right to me")}
	if r, ok := s.Would(kiosk, person); ok {
		t.Errorf("a person's message would be folded by %q, want none", r.ID)
	}

	if !s.OffReaches(kiosk) || !s.OffReaches(yard) || s.Reaches(kiosk) {
		t.Error("the rules that are off do not reach the places they are for, or count as rules that are on")
	}
	only := Compile([]Rule{off})
	if only.OffReaches(yard) {
		t.Error("a rule that is off for one channel reaches another")
	}
	on := Compile([]Rule{review()})
	if _, ok := on.Would(kiosk, reviewMessage()); ok || on.OffReaches(kiosk) {
		t.Error("a rule that is on is named as one that is off")
	}
}

func TestMatch_TheFirstRuleThatMatchesNamesTheMessage(t *testing.T) {
	apps := Rule{Name: "Apps", On: true, Where: WhereEverywhere, FromApp: true, Show: ShowStart}
	s := Compile([]Rule{review(), apps})
	if m, _ := s.Match(kiosk, reviewMessage()); m.Rule.Name != "Review updates" {
		t.Errorf("the review update is named by %q, want the first rule", m.Rule.Name)
	}
	if m, _ := s.Match(Place{ChannelID: "C0YARDOPS"}, reviewMessage()); m.Rule.Name != "Apps" {
		t.Errorf("in another channel it is named by %q, want Apps", m.Rule.Name)
	}
}

// A rule on the sender reads the text only of that sender's messages,
// and a message's text is read once however many rules ask.
func TestMatch_ReadsTheTextOnlyWhenARuleNeedsItAndOnce(t *testing.T) {
	asked := 0
	text := func() string { asked++; return "Round 1 found two blocking problems. Nothing else." }
	r := review()
	r.TextContains, r.TextMatches = "round", "found"
	s := Compile([]Rule{r, r, r})
	if _, ok := s.Match(kiosk, Message{Sender: "Noor Haddad", Text: text}); ok || asked != 0 {
		t.Errorf("another sender's message: matched %v and its text was read %d times, want no match and no read", ok, asked)
	}
	if _, ok := s.Match(kiosk, Message{Sender: "Claude [reviewing PR 4131]", FromApp: true, Text: text}); !ok || asked != 1 {
		t.Errorf("the sender's message: matched %v and its text was read %d times, want a match and one read", ok, asked)
	}
	if _, ok := s.Match(kiosk, Message{Sender: "Claude [reviewing PR 4131]", FromApp: true}); ok {
		t.Error("a message with no text matched a rule on the text")
	}
}

// The line an app ends a message with when it posts it from another
// channel, as the reader reads it: the channel's link is its name, and
// the link after the dot is its words.
func TestSentFromAnotherChannel(t *testing.T) {
	for text, want := range map[string]bool{
		"Round 1 is clean.\nSent by Claude in #code-review · thread":       true,
		"Round 1 is clean.\nSent by Claude in #code-review":                true,
		"Round 1 is clean.\n\nSent by Claude in #code-review · thread\n\n": true,
		"Sent by Claude in #code-review · thread":                          true,
		"Sent by Review Bot 2 in #kiosk-app":                               true,
		"Sent by Claude in #code-review · thread\nRound 1 is clean.":       false, // not its last line
		"Round 1 is clean. Sent by Claude in #code-review":                 false, // not a line of its own
		"Sent by Claude in code-review":                                    false,
		"Sent by Claude":                                                   false,
		"sent by Claude in #code-review":                                   false,
		"Sent by  in #code-review":                                         false,
		"Sent by Claude in #code-review and more words":                    false,
		"": false,
	} {
		if got := SentFromAnotherChannel(text); got != want {
			t.Errorf("%q: %v, want %v", text, got, want)
		}
	}
}

func TestCountOf_SaysHowManyMatchAndHowManyStayWhole(t *testing.T) {
	mention := reviewMessage()
	mention.MentionsReader = true
	other := reviewMessage()
	other.Sender = "Claude [reviewing PR 4131]"
	msgs := []Placed{
		{Place: kiosk, Message: Message{Sender: "Noor Haddad", Text: TextOf("I moved the Thursday cutover.")}},
		{Place: kiosk, Message: mention},
		{Place: kiosk, Message: reviewMessage()},
		{Place: kiosk, Message: other},
		{Place: Place{ChannelID: "C0YARDOPS"}, Message: reviewMessage()}, // where the rule does not reach
	}
	r := review()
	r.On = false // the count is of what the rule would fold
	c := CountOf(r, msgs)
	if c.Of != 5 || c.Matches != 3 || c.Mentions != 1 {
		t.Errorf("counted %d of %d with %d mentions, want 3 of 5 with 1", c.Matches, c.Of, c.Mentions)
	}
	if c.Sample == nil || c.Sample.Key != "PR 4127" || c.Sample.Kept != "" {
		t.Errorf("the sample is %+v, want the first message that folds", c.Sample)
	}
	if none := CountOf(r, msgs[:1]); none.Matches != 0 || none.Sample != nil {
		t.Errorf("counted %+v over one person's message, want nothing", none)
	}
}

// A draw asks Would about every message no rule folds, and the page
// draws a conversation whole after any change in it: asked again about
// a message whose text it has read (the same Source), Would answers the
// same and reads no text.
func TestWould_RemembersItsAnswerByTheSource(t *testing.T) {
	off := Rule{ID: "0ff00001", Name: "Staging", Where: WhereEverywhere, TextContains: "to staging", Show: ShowStart}
	s := Compile([]Rule{off})
	read := 0
	say := func(text string) Message {
		return Message{Sender: "Sam", Source: text, Text: func() string { read++; return text }}
	}
	for _, c := range []struct {
		text string
		want bool
	}{{"deployed to staging", true}, {"looks right to me", false}} {
		read = 0
		for _, time := range []string{"first", "second", "third"} {
			if r, ok := s.Would(kiosk, say(c.text)); ok != c.want || (ok && r.ID != off.ID) {
				t.Errorf("%q, asked the %s time: would be folded by %q (%v), want %v", c.text, time, r.ID, ok, c.want)
			}
		}
		if read != 1 {
			t.Errorf("%q: its text was read %d times over three asks, want once", c.text, read)
		}
	}
	// With no Source nothing is remembered: the text is read each time.
	read = 0
	for range 2 {
		s.Would(kiosk, Message{Sender: "Sam", Text: func() string { read++; return "deployed to staging" }})
	}
	if read != 2 {
		t.Errorf("a message with no Source was read %d times over two asks, want twice", read)
	}
}
