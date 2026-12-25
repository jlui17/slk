// Package foldrules is Folded messages (docs/fork.md, "Folded
// messages"): the rules by which a message of a kind the reader chose is
// drawn as one line, and the one place that says whether a rule matches a
// message. The page's renderer, the dialog's count and the command line
// all ask here, so they cannot differ about a message. A rule changes how
// a message is drawn and nothing else.
//
// It imports only the standard library: a rule comes from the page or
// from a shell, both untrusted, and what reads it should be small.
package foldrules

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"
)

// Where a rule reaches.
const (
	WhereThread     = "thread"     // one thread: ChannelID and ThreadTS
	WhereChannel    = "channel"    // a channel, its threads included: ChannelID
	WhereEverywhere = "everywhere" // every conversation of the workspace
)

// What a folded message's one line shows.
const (
	ShowStart              = "start"                // the start of the message
	ShowAfterFirstSentence = "after-first-sentence" // what follows its first sentence
)

// The most a rule may hold.
const (
	MaxName    = 60  // characters of a name
	MaxWords   = 200 // characters of a condition's words
	MaxPattern = 200 // bytes of the regular expression
	// MaxRules is how many rules a workspace may have.
	MaxRules = 100
	// maxJSON is the longest rule as JSON: every field at its longest,
	// each character four bytes, fits.
	maxJSON = 8 << 10
)

// Rule is one rule: its name, where it reaches, its conditions and what
// its line shows. A message matches when every condition the rule has
// holds; a condition whose field is empty or false is not one of the
// rule's.
type Rule struct {
	// ID names the rule once it is kept: eight hex digits. "" for one
	// that is not kept yet.
	ID string `json:"id,omitempty"`
	// Created is when the rule was first kept, in Unix milliseconds: its
	// place in the list, the oldest first. 0 for one that is not kept
	// yet. slk sets it (Book.Save); a rule put back after it was removed
	// carries it, so it comes back where it was.
	Created int64  `json:"created,omitempty"`
	Name    string `json:"name"`
	// On says the rule folds. One that is off is kept and matches
	// nothing.
	On bool `json:"on"`

	Where     string `json:"where"`
	ChannelID string `json:"channel,omitempty"`
	ThreadTS  string `json:"thread,omitempty"`

	// The sender's name, as the message's row shows it, starts with
	// SenderStarts, or is exactly SenderIs. A rule has at most one.
	SenderStarts string `json:"sender_starts,omitempty"`
	SenderIs     string `json:"sender_is,omitempty"`
	// FromApp: the message is from an app.
	FromApp bool `json:"from_app,omitempty"`
	// FromAnotherChannel: the message ends with a line of the form
	// "Sent by <name> in #channel".
	FromAnotherChannel bool `json:"from_another_channel,omitempty"`
	// The message's text starts with TextStarts, contains TextContains
	// (both with case ignored), matches the regular expression
	// TextMatches (Go's regexp, case ignored).
	TextStarts   string `json:"text_starts,omitempty"`
	TextContains string `json:"text_contains,omitempty"`
	TextMatches  string `json:"text_matches,omitempty"`

	Show string `json:"show"`
}

// Refusal is why a rule is not taken: the field at fault, by its JSON
// name ("" for the rule as a whole), and a sentence for the reader.
type Refusal struct {
	Field string
	Why   string
}

func (r *Refusal) Error() string { return r.Why }

func refuse(field, format string, args ...any) *Refusal {
	return &Refusal{Field: field, Why: fmt.Sprintf(format, args...)}
}

var (
	ruleID    = regexp.MustCompile(`^[0-9a-f]{8}$`)
	slackTS   = regexp.MustCompile(`^\d{1,12}\.\d{1,9}$`)
	channelID = regexp.MustCompile(`^[A-Z0-9]{2,24}$`)
)

// ValidID reports whether id can name a rule.
func ValidID(id string) bool { return ruleID.MatchString(id) }

// Decode reads one rule from JSON as the page or a shell sent it, and
// checks it (Checked). JSON with a field a rule does not have, with
// anything after the rule, or longer than a rule can be is refused.
func Decode(data []byte) (Rule, error) {
	if len(data) > maxJSON {
		return Rule{}, refuse("", "That is longer than a rule can be.")
	}
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.DisallowUnknownFields()
	var r Rule
	if err := dec.Decode(&r); err != nil {
		return Rule{}, refuse("", "That does not read as a rule.")
	}
	// Token, not More: More says no to a stray "}" or "]".
	if _, err := dec.Token(); err != io.EOF {
		return Rule{}, refuse("", "That does not read as a rule.")
	}
	return r.Checked()
}

// Checked is r as slk keeps it, or why it is refused: the name and the
// words trimmed, what "where" does not use emptied, an empty Show made
// the start. It is the one check, run on every way in (the page, the
// command line) and on every rule read back from the store. Checking a
// checked rule changes nothing.
func (r Rule) Checked() (Rule, error) {
	if r.ID != "" && !ValidID(r.ID) {
		return Rule{}, refuse("id", "That is not a rule's id.")
	}
	if r.Created < 0 || (r.Created != 0 && r.ID == "") {
		return Rule{}, refuse("created", "That is not when a rule was made.")
	}
	var err *Refusal
	if r.Name, err = oneLine("name", "The name", r.Name, MaxName); err != nil {
		return Rule{}, err
	}
	if r.Name == "" {
		return Rule{}, refuse("name", "The rule needs a name.")
	}
	switch r.Where {
	case WhereThread:
		if !channelID.MatchString(r.ChannelID) || !slackTS.MatchString(r.ThreadTS) {
			return Rule{}, refuse("where", "A rule for one thread needs that thread.")
		}
	case WhereChannel:
		if !channelID.MatchString(r.ChannelID) {
			return Rule{}, refuse("where", "A rule for one channel needs that channel.")
		}
		r.ThreadTS = ""
	case WhereEverywhere:
		r.ChannelID, r.ThreadTS = "", ""
	default:
		return Rule{}, refuse("where", "Where the rule applies is one of: %s, %s, %s.", WhereThread, WhereChannel, WhereEverywhere)
	}
	switch r.Show {
	case "":
		r.Show = ShowStart
	case ShowStart, ShowAfterFirstSentence:
	default:
		return Rule{}, refuse("show", "What the line shows is one of: %s, %s.", ShowStart, ShowAfterFirstSentence)
	}
	for _, w := range []struct {
		field, what string
		at          *string
	}{
		{"sender_starts", "What the sender's name starts with", &r.SenderStarts},
		{"sender_is", "The sender's name", &r.SenderIs},
		{"text_starts", "What the text starts with", &r.TextStarts},
		{"text_contains", "What the text contains", &r.TextContains},
	} {
		if *w.at, err = oneLine(w.field, w.what, *w.at, MaxWords); err != nil {
			return Rule{}, err
		}
	}
	if r.SenderStarts != "" && r.SenderIs != "" {
		return Rule{}, refuse("sender_is", "The sender's name either starts with some words or is exactly a name, not both.")
	}
	r.TextMatches = strings.TrimSpace(r.TextMatches)
	if !plain(r.TextMatches) {
		return Rule{}, refuse("text_matches", `The regular expression must be plain text on one line: a tab is written \t there, a line break \n.`)
	}
	if _, err := compilePattern(r.TextMatches); err != nil {
		return Rule{}, err
	}
	if !r.HasCondition() {
		return Rule{}, refuse("", "The rule needs a condition: with none it would say nothing about which messages to fold.")
	}
	return r, nil
}

// HasCondition reports whether r has a condition at all.
func (r Rule) HasCondition() bool {
	return r.SenderStarts != "" || r.SenderIs != "" || r.FromApp || r.FromAnotherChannel ||
		r.TextStarts != "" || r.TextContains != "" || r.TextMatches != ""
}

// oneLine is s trimmed, as a rule keeps a name or a condition's words,
// or why not: it is longer than most characters, or holds a character
// that is not text on one line (a line break, a tab, a control
// character, one that draws nothing or turns the order of the text
// around it).
func oneLine(field, what, s string, most int) (string, *Refusal) {
	s = strings.TrimSpace(s)
	if !utf8.ValidString(s) {
		return "", refuse(field, "%s is not text.", what)
	}
	if !plain(s) {
		return "", refuse(field, "%s must be plain text on one line.", what)
	}
	if n := utf8.RuneCountInString(s); n > most {
		return "", refuse(field, "%s is %d characters; the most is %d.", what, n, most)
	}
	return s, nil
}

// plain reports whether s is text on one line: no character of it is
// one a rule's words may not hold (notPlain). What a rule keeps is said
// back to the reader in a sentence (Sentence), so none of it may break
// the line, draw nothing, or turn the order of the text around it.
func plain(s string) bool {
	return strings.IndexFunc(s, notPlain) < 0
}

// notPlain reports whether c is a character a rule's words may not
// hold: a line break, a tab or any space but " ", a control character,
// one that draws nothing, or one that turns the order of the text
// around it.
func notPlain(c rune) bool {
	return c != ' ' && (unicode.IsSpace(c) || unicode.IsControl(c) ||
		unicode.In(c, unicode.Cf, unicode.Bidi_Control, unicode.Variation_Selector, unicode.Other_Default_Ignorable_Code_Point))
}
