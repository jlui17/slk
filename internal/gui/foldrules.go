package gui

import (
	"html"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/foldrules"
)

// Folded messages (docs/fork.md, "Folded messages"): a message one of
// the reader's rules matches is drawn as every message is, and its row
// says so in attributes, by which the page draws it as one line that
// opens in place. slk decides here, once, for the thread and the channel
// alike; the page reads the attributes and evaluates no rule. A row no
// rule matches is byte for byte what it is with no rules.

// Folds is what the renderer folds by: the rules of the workspace that
// are on, and the usergroups the reader is in, since a message that
// mentions him through one is never folded.
type Folds struct {
	Rules      foldrules.Set
	SelfGroups map[string]bool
}

// The attributes of a matched message's row.
const (
	// foldRuleAttr is the rule's id and foldNameAttr its name. A row
	// with them and no foldKeptAttr is folded.
	foldRuleAttr = "data-fold-rule"
	foldNameAttr = "data-fold-name"
	// foldLineAttr is the words of its one line (foldrules.Line), which
	// the page cuts to the row's width with an ellipsis.
	foldLineAttr = "data-fold-line"
	// foldKeyAttr is what differs in its sender's name from the rule's
	// other messages (foldrules.Key): the line of a run lists them.
	foldKeyAttr = "data-fold-key"
	// foldKeptAttr says why a matched message is shown whole:
	// foldrules.KeptMention.
	foldKeptAttr = "data-fold-kept"
	// foldWouldAttr names the rule that is off and would fold the row
	// (foldrules.Set.Would), on a row no rule that is on matches.
	foldWouldAttr = "data-fold-would"
)

// folding is where the renderer stands with the rules, in a part whose
// messages fold: the thread and the channel.
type folding struct {
	// afterFolded says the message before this one is folded: this one
	// draws its sender's name whoever sent it, since the line above it
	// is not a message it could be read as part of.
	afterFolded bool
}

// noteMention marks that the message being drawn mentions the reader,
// when target, the inside of a mention as token reads it, is him: his
// id, a broadcast (@here, @channel, @everyone), or a usergroup he is
// in. It is the rule slk's terminal highlights a message by.
func (r *renderer) noteMention(target string) {
	self := r.t.SelfID
	switch {
	case self == "":
	case target == "@"+self, target == "!here", target == "!channel", target == "!everyone":
		r.mentionsReader = true
	case strings.HasPrefix(target, "!subteam^") && r.t.Folds.SelfGroups[strings.TrimPrefix(target, "!subteam^")]:
		r.mentionsReader = true
	}
}

// foldPlace is where m is: the conversation being drawn, and the thread
// it is in. A message at the top of a channel is the first of its own
// thread.
func (r *renderer) foldPlace(m core.MessageItem) foldrules.Place {
	p := foldrules.Place{ChannelID: r.t.ChannelID, ThreadTS: r.t.ThreadTS}
	if r.channel != nil {
		p.ThreadTS = m.ThreadTS
		if p.ThreadTS == "" {
			p.ThreadTS = m.TS
		}
	}
	return p
}

// foldReading is m as the rules read it: the sender's name its row
// shows, whether its row carries the APP tag, whether a mention drawn in
// it is the reader's, and its text as its drawn body shows it.
func foldReading(m core.MessageItem, body string, mentionsReader bool) foldrules.Message {
	sender, fromApp := FoldSender(m)
	return foldrules.Message{
		Sender:         sender,
		FromApp:        fromApp,
		MentionsReader: mentionsReader,
		Text:           func() string { return plainOfBody(body) },
		Source:         body,
	}
}

// FoldSender is m's sender as the rules read it: the name m's row shows
// (for an app that names itself on each message, that name), and
// whether the row carries the APP tag.
func FoldSender(m core.MessageItem) (name string, fromApp bool) {
	return m.UserName, m.BotID != ""
}

// foldRow is the attributes m's row carries for the rule that matches
// it, "" for none, and whether the row continues the run before it,
// given that it would (cont) with no rules. body is m's drawn body. A
// matched message never continues a run, folded or shown whole: its
// line, and the message it opens to, name the sender. Nor does the
// message after a folded one. A message a rule cannot fold is not
// matched (foldable).
func (r *renderer) foldRow(m core.MessageItem, cont bool, body string) (string, bool) {
	f := r.fold
	if f == nil {
		return "", cont
	}
	cont = cont && !f.afterFolded
	f.afterFolded = false
	place := r.foldPlace(m)
	rules := r.t.Folds.Rules
	if !foldable(m) {
		return "", cont
	}
	reading := foldReading(m, body, r.mentionsReader)
	var match foldrules.Match
	ok := false
	if rules.Reaches(place) {
		match, ok = rules.Match(place, reading)
	}
	if !ok {
		// A rule that is off would fold it: the row is drawn as with no
		// rule, and names that rule for the list of the rules here.
		if rules.OffReaches(place) {
			if would, yes := rules.Would(place, reading); yes {
				return ` ` + foldWouldAttr + `="` + esc(would.ID) + `"`, cont
			}
		}
		return "", cont
	}
	attrs := ` ` + foldRuleAttr + `="` + esc(match.Rule.ID) + `" ` + foldNameAttr + `="` + esc(match.Rule.Name) + `"`
	if match.Key != "" {
		attrs += ` ` + foldKeyAttr + `="` + esc(match.Key) + `"`
	}
	if match.Kept != "" {
		return attrs + ` ` + foldKeptAttr + `="` + esc(match.Kept) + `"`, false
	}
	f.afterFolded = true
	return attrs + ` ` + foldLineAttr + `="` + esc(match.Line) + `"`, false
}

// editedMarkHTML is the edited mark as bodyText draws it, alone in a
// paragraph or at the end of one: it is slk's word, not the message's.
const editedMarkHTML = `<span class="edited">(edited)</span>`

// plainOfBody is a drawn body (bodyText) as the reader reads it: its
// text without markup, a mention as its name, a link as its words, an
// emoji image as its name, and one "\n" where the body breaks a line (a
// paragraph, a list item, a line of code, a block). The body's tags are
// the renderer's own, their attributes escaped, so the first ">" ends a
// tag.
func plainOfBody(body string) string {
	body = strings.ReplaceAll(body, editedMarkHTML, "")
	var text plainText
	text.Grow(len(body) / 2)
	for body != "" {
		i := strings.IndexByte(body, '<')
		if i < 0 {
			i = len(body)
		}
		text.add(html.UnescapeString(body[:i]))
		body = body[i:]
		if body == "" {
			break
		}
		j := strings.IndexByte(body, '>')
		if j < 0 {
			break
		}
		tag := body[:j+1]
		body = body[j+1:]
		switch name := tagName(tag); {
		case tag == `<span class="l">`, lineBreakTags[name]:
			text.gap = max(text.gap, gapLine)
		case name == "img":
			if m := altAttr.FindStringSubmatch(tag); m != nil {
				text.add(html.UnescapeString(m[1]))
			}
		}
	}
	return text.String()
}

// plainText is text as it is put together: the spaces between two words
// are one " ", or one "\n" when a line ends among them, and there are
// none at the start or the end.
type plainText struct {
	strings.Builder
	gap int // what stands between the last word and the next
}

const (
	gapNone = iota
	gapSpace
	gapLine
)

func (t *plainText) add(s string) {
	from := 0 // where the words not written yet start
	for i := 0; i < len(s); {
		// Most of a text is ASCII words with one space between them,
		// which stand as they are.
		if plainASCII(s[i]) {
			i++
			continue
		}
		if s[i] == ' ' && i > from && i+1 < len(s) && plainASCII(s[i+1]) {
			i += 2
			continue
		}
		c, size := utf8.DecodeRuneInString(s[i:])
		if unicode.IsSpace(c) {
			t.words(s[from:i])
			if t.gap = max(t.gap, gapSpace); c == '\n' {
				t.gap = gapLine
			}
			from = i + size
		}
		i += size
	}
	t.words(s[from:])
}

// words writes s, words with one space between them, after what stands
// before it.
func (t *plainText) words(s string) {
	if s == "" {
		return
	}
	if t.gap != gapNone && t.Len() > 0 {
		t.WriteByte(" \n"[t.gap-gapSpace])
	}
	t.gap = gapNone
	t.WriteString(s)
}

func plainASCII(c byte) bool { return c > ' ' && c < utf8.RuneSelf }

// lineBreakTags is the tags a line of the body ends at, opening or
// closing.
var lineBreakTags = map[string]bool{
	"br": true, "p": true, "div": true, "li": true, "blockquote": true, "pre": true,
	"tr": true, "hr": true, "ul": true, "ol": true, "table": true, "h1": true, "h2": true, "h3": true,
}

// tagName is the name of an HTML tag, opening or closing.
func tagName(tag string) string {
	name := strings.TrimPrefix(strings.TrimLeft(tag, "<"), "/")
	for i := range len(name) {
		if c := name[i]; c == ' ' || c == '/' || c == '>' {
			return name[:i]
		}
	}
	return name
}

// foldable reports whether a rule may fold m at all. A message still
// being sent is not one yet: the page draws it before slk has it
// (box.js), and the message that takes its place is matched then. A
// message only the reader sees is slk's or Slack's word to him, in no
// one else's thread, and is always shown whole.
func foldable(m core.MessageItem) bool {
	return !strings.HasPrefix(m.TS, pendingPrefix) && !m.Ephemeral
}

// FoldMessages is t's messages that a rule may fold, the parent first,
// each as the rules read it and where it is: what the renderer reads as
// it draws t. The dialog's count and the command line count over it
// (foldrules.CountOf), so a count is of what the page folds.
func FoldMessages(t Thread) []foldrules.Placed {
	return FoldShownThread(t).Placed
}

// foldReadingOf draws m as message does, as far as the rules read it,
// and answers what they read.
func (r *renderer) foldReadingOf(m core.MessageItem) foldrules.Message {
	r.press = pressingOf(m)
	r.mentionsReader = false
	body := r.bodyText(m, false)
	for _, la := range m.LegacyAttachments {
		r.legacyAttachment(la)
	}
	return foldReading(m, body, r.mentionsReader)
}
