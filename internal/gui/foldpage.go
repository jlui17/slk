package gui

import (
	"bytes"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/foldrules"
)

// Folded messages on the page (docs/fork.md, "Folded messages"): the
// dialog that makes and edits a rule, the rules' list in Settings, and
// the words More says of the rule that folded a message. The page keeps
// no rule and evaluates none: it sends what the reader chose, and slk
// checks it, counts what it matches with the matcher that folds, and
// says each rule as a sentence.

// The actions of Folded messages. Each names as its target the
// workspace it is for: the one the dialog was opened in, or the one the
// rules' list was drawn for, which slk refuses once it shows another.
// The rule's own channel and thread are in the rule.
const (
	// ActionSaveFoldRule keeps a rule: a new one, or the one of its id
	// as the dialog changed it. The target's channel and thread name the
	// column the dialog stands over, which the outcome's count is of.
	ActionSaveFoldRule = "save-fold-rule"
	// ActionSetFoldRuleOn turns a rule on or off.
	ActionSetFoldRuleOn = "set-fold-rule-on"
	// ActionRemoveFoldRule forgets a rule.
	ActionRemoveFoldRule = "remove-fold-rule"
	// ActionMoveFoldRule gives a rule another place among the
	// workspace's rules.
	ActionMoveFoldRule = "move-fold-rule"
	// ActionUndoFoldRule takes back the last of those four, which the
	// outcome of that one numbered.
	ActionUndoFoldRule = "undo-fold-rule"
	// ActionFoldRulePreview asks what a rule would match in the column
	// the target names. It changes nothing; its answer is the
	// fold-rule-preview part.
	ActionFoldRulePreview = "fold-rule-preview"
)

// SaveFoldRule is the rule to keep.
type SaveFoldRule struct {
	Rule foldrules.Rule `json:"rule"`
}

// A rule from the page with a field a rule does not have is not read,
// as foldrules.Decode refuses one from the command line: a condition
// under a name slk does not know would else be dropped and the rest of
// the rule kept, which folds more than was asked for.

// pageFoldRule is the rule of an action's body, nil when the body has
// none.
func pageFoldRule(body []byte) (*foldrules.Rule, error) {
	var in struct {
		Rule json.RawMessage `json:"rule"`
	}
	if err := json.Unmarshal(body, &in); err != nil {
		return nil, err
	}
	if len(in.Rule) == 0 || string(in.Rule) == "null" {
		return nil, nil
	}
	dec := json.NewDecoder(bytes.NewReader(in.Rule))
	dec.DisallowUnknownFields()
	rule := new(foldrules.Rule)
	if err := dec.Decode(rule); err != nil {
		return nil, err
	}
	return rule, nil
}

// A save with no rule keeps the empty one, which the rule check
// refuses.
func (s *SaveFoldRule) UnmarshalJSON(body []byte) error {
	rule, err := pageFoldRule(body)
	if rule != nil {
		s.Rule = *rule
	}
	return err
}

// SetFoldRuleOn is the rule to turn on or off, by its id.
type SetFoldRuleOn struct {
	RuleID string `json:"rule_id"`
	On     bool   `json:"on"`
}

// RemoveFoldRule is the rule to forget, by its id.
type RemoveFoldRule struct {
	RuleID string `json:"rule_id"`
}

// MoveFoldRule is the rule to move, by its id, and the rule it goes
// right before, "" for the end of the list. The page names rules, not
// places: of a list that shows some of the rules, it names the rule
// that keeps the others where they are (foldrules.js, moveBefore).
type MoveFoldRule struct {
	RuleID string `json:"rule_id"`
	Before string `json:"before"`
}

// UndoFoldRule is the change to take back, by the number its outcome
// gave it.
type UndoFoldRule struct {
	Change uint64 `json:"change"`
}

// FoldRulePreviewAsk is the dialog's ask: the page's count of its asks,
// which the answer carries back, and either the rule as the dialog
// stands or, with Like, none: slk fills one in from the target's
// message and answers with it.
type FoldRulePreviewAsk struct {
	Seq  uint64          `json:"seq"`
	Rule *foldrules.Rule `json:"rule"`
	Like bool            `json:"like"`
}

func (a *FoldRulePreviewAsk) UnmarshalJSON(body []byte) error {
	var in struct {
		Seq  uint64 `json:"seq"`
		Like bool   `json:"like"`
	}
	if err := json.Unmarshal(body, &in); err != nil {
		return err
	}
	rule, err := pageFoldRule(body)
	*a = FoldRulePreviewAsk{Seq: in.Seq, Rule: rule, Like: in.Like}
	return err
}

// FoldRuleMade is what a write of a rule tells the page, in its
// outcome: what to say, and the number an Undo of it names (0 for a
// write that changed nothing). A refused save names the field at fault
// instead, "" when it is none of the dialog's.
//
// Rule is the id of the rule a save kept: the page puts its cursor on
// that rule's row.
type FoldRuleMade struct {
	Said  string `json:"said,omitempty"`
	Undo  uint64 `json:"undo,omitempty"`
	Field string `json:"field,omitempty"`
	Rule  string `json:"rule,omitempty"`
}

// FoldRuleMadeJSON is m as an outcome carries it.
func FoldRuleMadeJSON(m FoldRuleMade) string {
	data, _ := json.Marshal(m)
	return string(data)
}

// FoldRuleSaved is what the page says of a rule just kept: its name,
// and how many messages it folds in the column the dialog stood over
// (shown false for none: no column, or a rule that is off).
func FoldRuleSaved(name string, folded int, shown bool) string {
	if !shown {
		return name + " saved"
	}
	return fmt.Sprintf("%s saved · %d folded", name, folded)
}

// FoldRuleTurned is what the page says of a rule turned on or off, with
// how far that reaches (foldrules.Reach): "Review updates is off in
// #dock-scheduler".
func FoldRuleTurned(name string, on bool, reach string) string {
	if on {
		return name + " is on in " + reach
	}
	return name + " is off in " + reach
}

// FoldRuleRemoved is what the page says of a rule removed.
func FoldRuleRemoved(name string) string { return name + " removed" }

// FoldRuleMoved is what the page says of a rule moved.
func FoldRuleMoved(name string) string { return name + " moved" }

// FoldRuleUndone is the refusal of an Undo whose change is no longer
// the last one.
const FoldRuleUndone = "There is nothing to undo: the rules have changed since."

// FoldRuleRow is one rule as the page lists it: the rule, what it says
// as a sentence (foldrules.Sentence), and its conversation as slk names
// it, "" for a rule on every channel. Thread is the title slk has for
// the thread of a rule for one thread (a pinned thread's), "" when it
// has none. Reach is where the rule applies as the page says it after
// "in" and "for" (foldrules.Reach).
type FoldRuleRow struct {
	Rule         foldrules.Rule
	Says         string
	Conversation string
	Thread       string
	Reach        string
}

const partFoldRules = "fold-rules"

// SetFoldRules renders the rules of the workspace team, in the reader's
// order (foldrules.Book.Rules), into the fold-rules part: the list of the rules here and all
// rules list them, the dialog edits one from its row, and More reads a
// rule's sentence from it.
func (s *Store) SetFoldRules(team string, rows []FoldRuleRow) {
	emptied := s.since()
	s.keep(emptied, s.render(partFoldRules, "the rules of Folded messages", func() (string, map[string]imageRef) { return renderFoldRules(team, rows), nil }))
}

// renderFoldRules is the fold-rules part: a row per rule, with the rule
// itself as JSON for the dialog to start from.
func renderFoldRules(team string, rows []FoldRuleRow) string {
	if team == "" {
		return ""
	}
	var b strings.Builder
	fmt.Fprintf(&b, `<div class="frs" data-team="%s">`, esc(team))
	for _, row := range rows {
		data, _ := json.Marshal(row.Rule)
		on := ""
		if row.Rule.On {
			on = ` data-on="1"`
		}
		fmt.Fprintf(&b, `<div class="fr" data-id="%s" data-name="%s"%s data-conversation="%s" data-thread-title="%s" data-reach="%s" data-short="%s" data-rule="%s">%s</div>`,
			esc(row.Rule.ID), esc(row.Rule.Name), on, esc(row.Conversation), esc(row.Thread), esc(row.Reach), esc(foldrules.Short(row.Rule)), esc(string(data)), esc(row.Says))
	}
	b.WriteString(`</div>`)
	return b.String()
}

// FoldShown is the messages of one column that a rule may fold, each as
// the rules read it and where it is, in the column's order: a thread's,
// the parent first, or a conversation's, as many as slk holds.
type FoldShown struct {
	// Thread says the column is a thread.
	Thread bool
	// Partial says slk holds fewer of the thread's replies than its
	// parent counts: the count is then of the messages loaded.
	Partial bool
	// ChannelID is the column's conversation, and ThreadTS its thread
	// ("" for a conversation's column).
	ChannelID, ThreadTS string
	Placed              []foldrules.Placed
	// items are the messages Placed reads, one each.
	items   []core.MessageItem
	loc     *time.Location
	clock24 bool
}

// FoldShownThread is t's messages a rule may fold.
func FoldShownThread(t Thread) FoldShown {
	shown := FoldShown{Thread: true, Partial: t.Parent.ReplyCount > len(t.Replies), ChannelID: t.ChannelID, ThreadTS: t.ThreadTS, loc: t.Now.Location(), clock24: t.Clock24}
	if t.ThreadTS == "" {
		return shown
	}
	shown.read(func() *renderer { return &renderer{t: t, images: map[string]imageRef{}} }, append([]core.MessageItem{t.Parent}, t.Replies...))
	return shown
}

// FoldShownChannel is c's messages a rule may fold: each is in the
// thread it heads or answers, as the channel's renderer places it.
func FoldShownChannel(c Channel) FoldShown {
	shown := FoldShown{ChannelID: c.ChannelID, loc: c.Now.Location(), clock24: c.Clock24}
	t := Thread{
		TeamID: c.TeamID, ChannelID: c.ChannelID,
		UserNames: c.UserNames, ChannelNames: c.ChannelNames, UserGroups: c.UserGroups, EmojiCustoms: c.EmojiCustoms,
		Now: c.Now, Clock24: c.Clock24, SelfID: c.SelfID, Folds: c.Folds,
	}
	shown.read(func() *renderer { return &renderer{t: t, images: map[string]imageRef{}, channel: &c} }, c.Messages)
	return shown
}

// read takes in msgs, each read by a renderer of its own, as a draw
// reads it.
func (s *FoldShown) read(renderer func() *renderer, msgs []core.MessageItem) {
	for _, m := range msgs {
		if !foldable(m) {
			continue
		}
		r := renderer()
		s.items = append(s.items, m)
		s.Placed = append(s.Placed, foldrules.Placed{Place: r.foldPlace(m), Message: r.foldReadingOf(m)})
	}
}

// at is where the message ts is among s's, -1 for none.
func (s FoldShown) at(ts string) int {
	for i, m := range s.items {
		if m.TS == ts {
			return i
		}
	}
	return -1
}

// ThreadOf is the thread a rule for "this thread" names: the column's,
// or in a conversation's column the one the message ts heads or
// answers; "" for none.
func (s FoldShown) ThreadOf(ts string) string {
	if s.Thread {
		return s.ThreadTS
	}
	if i := s.at(ts); i >= 0 {
		return s.Placed[i].Place.ThreadTS
	}
	return ""
}

// clockOf is a message's time as its row shows it ("3:02 PM").
func (s FoldShown) clockOf(m core.MessageItem) string {
	hm, ampm := clock(m, s.loc, s.clock24)
	return strings.TrimSpace(hm + " " + ampm)
}

// FoldLike is the rule "Fold messages like this…" starts from, for the
// message ts of s: the conditions foldrules.Like gives for its sender,
// reaching the column's conversation, with what the dialog offers
// beside them and does not tick: the words its text starts with, up to
// its first number. The line shows what follows the first sentence when
// the messages the rule folds here open with the same words, since the
// start would then be the same on every line. ok is false for a message
// s does not hold.
type FoldLike struct {
	Rule foldrules.Rule
	// From names the message: its sender and its time.
	From string
	// TextStarts is the words offered for "The text starts with".
	TextStarts string
}

// likeWords is how many of a text's first words the dialog offers.
const likeWords = 6

// Like is the FoldLike of the message ts.
func (s FoldShown) Like(ts string) (FoldLike, bool) {
	i := s.at(ts)
	if i < 0 {
		return FoldLike{}, false
	}
	m := s.items[i]
	sender, fromApp := FoldSender(m)
	rule := foldrules.Like(sender, fromApp)
	rule.Where, rule.ChannelID = foldrules.WhereChannel, s.ChannelID
	rule.Name = likeName(rule)
	like := FoldLike{Rule: rule, From: sender + ", " + s.clockOf(m)}
	if text := s.Placed[i].Message.Text; text != nil {
		like.TextStarts = likeTextStarts(text())
	}
	if rule.HasCondition() && s.sameOpening(rule) {
		like.Rule.Show = foldrules.ShowAfterFirstSentence
	}
	return like, true
}

// likeName is the name the dialog offers for r: the words its sender
// condition holds, without brackets.
func likeName(r foldrules.Rule) string {
	name := strings.Join(strings.Fields(strings.Map(func(c rune) rune {
		if strings.ContainsRune("[](){}", c) {
			return ' '
		}
		return c
	}, r.SenderStarts+r.SenderIs)), " ")
	if n := []rune(name); len(n) > foldrules.MaxName {
		name = strings.TrimSpace(string(n[:foldrules.MaxName]))
	}
	return name
}

// likeTextStarts is the first words of text's first line, up to the
// first word with a number in it and likeWords at most, as the text has
// them: words a rule takes that the text starts with. So they stop
// before the first character a rule's words may not hold
// (foldrules.PlainStart), and a text that starts with a space offers
// none, since a rule keeps its words trimmed.
func likeTextStarts(text string) string {
	line, _, _ := strings.Cut(text, "\n")
	line = foldrules.PlainStart(line)
	end := 0
	for words := 0; words < likeWords; words++ {
		// The next word runs from the spaces after the last one to the
		// space after it.
		start := end + len(line[end:]) - len(strings.TrimLeft(line[end:], " "))
		stop := start + strings.IndexByte(line[start:]+" ", ' ')
		if start == stop || (words == 0 && start > 0) || strings.ContainsAny(line[start:stop], "0123456789") {
			break
		}
		end = stop
	}
	return line[:end]
}

// sameOpening reports whether the first two messages r folds in s open
// with the same three words and have more than one sentence.
func (s FoldShown) sameOpening(r foldrules.Rule) bool {
	r.On = true
	set := foldrules.Compile([]foldrules.Rule{r})
	var openings []string
	for _, pm := range s.Placed {
		m, ok := set.Match(pm.Place, pm.Message)
		if !ok || m.Kept != "" || pm.Message.Text == nil {
			continue
		}
		text := pm.Message.Text()
		if foldrules.Line(text, foldrules.ShowAfterFirstSentence) == foldrules.Line(text, foldrules.ShowStart) {
			return false
		}
		words := strings.Fields(text)
		if len(words) < 3 {
			return false
		}
		openings = append(openings, strings.Join(words[:3], " "))
		if len(openings) == 2 {
			return openings[0] == openings[1]
		}
	}
	return false
}

// FoldSample is a message as its folded line will read: the dialog
// shows one under its count.
type FoldSample struct {
	Who, Line, Time string
}

// Count counts r, a rule Checked took, over s (foldrules.CountOf), and
// answers the first message it folds as its line will read: the message
// first, when it is one r folds, since the reader started from it.
func (s FoldShown) Count(r foldrules.Rule, first string) (foldrules.Count, *FoldSample) {
	c := foldrules.CountOf(r, s.Placed)
	if c.Sample == nil {
		return c, nil
	}
	r.On = true
	set := foldrules.Compile([]foldrules.Rule{r})
	order := make([]int, 0, len(s.Placed)+1)
	if i := s.at(first); i >= 0 {
		order = append(order, i)
	}
	for i := range s.Placed {
		order = append(order, i)
	}
	for _, i := range order {
		pm := s.Placed[i]
		if m, ok := set.MatchPlaced(&s.Placed[i]); ok && m.Kept == "" {
			return c, &FoldSample{Who: pm.Message.Sender, Line: m.Line, Time: s.clockOf(s.items[i])}
		}
	}
	return c, nil
}

// FoldPreview is the dialog's answer: the ask it answers, and what the
// dialog shows for it.
type FoldPreview struct {
	TeamID string
	Seq    uint64
	// Like is the rule slk filled in, for an ask with Like.
	Like *FoldLike
	// ChannelID and ThreadTS are the column the ask named, as a rule
	// made over it would name them: its conversation, and the thread
	// the column is or the asked message is in ("" for none).
	// Conversation is the conversation as slk names it.
	ChannelID, ThreadTS, Conversation string
	// Refused is why the rule as it stands is none slk keeps.
	Refused *foldrules.Refusal
	// Says is the count in words: Says[0] the part in bold.
	Says   [2]string
	Sample *FoldSample
}

// FoldCountSays is a count in words, the first the part the dialog
// shows in bold. r is the rule counted, shown the column counted over
// and reach where r applies (foldrules.Reach). A rule that does not
// reach the column has no count: the dialog says where it applies. A
// thread's rule reaches its thread's column, and its channel's, where
// the thread's first message stands.
func FoldCountSays(r foldrules.Rule, c foldrules.Count, shown FoldShown, reach string) [2]string {
	here := r.ChannelID == shown.ChannelID
	if (r.Where == foldrules.WhereThread && !(here && (!shown.Thread || r.ThreadTS == shown.ThreadTS))) || (r.Where == foldrules.WhereChannel && !here) {
		column := "this thread"
		if !shown.Thread {
			column = "this channel"
		}
		return [2]string{"This rule is for " + reach + ", so it folds nothing in " + column + ".", ""}
	}
	// A channel's column, and a thread slk holds part of, are counted as
	// what is loaded: the whole is not read from Slack for a count, which
	// the dialog asks for as he types.
	var head string
	switch {
	case !shown.Thread:
		head = fmt.Sprintf("Matches %d of the %s loaded in this channel.", c.Matches, cliCount(c.Of, "message"))
	case shown.Partial:
		head = fmt.Sprintf("Matches %d of the %s loaded in this thread.", c.Matches, cliCount(c.Of, "message"))
	default:
		head = fmt.Sprintf("Matches %d of %s in this thread.", c.Matches, cliCount(c.Of, "message"))
	}
	var rest []string
	if c.Matches == 0 {
		switch {
		case r.Where == foldrules.WhereThread && !shown.Thread:
			rest = append(rest, "Nothing changes here. The rule still applies to the replies in "+reach+".")
		case r.Where == foldrules.WhereThread && shown.Partial:
			rest = append(rest, "Nothing changes in the messages loaded.")
		case r.Where == foldrules.WhereThread:
			rest = append(rest, "Nothing would change.")
		case r.Where == foldrules.WhereChannel && shown.Thread:
			rest = append(rest, "Nothing changes here. The rule still applies to other threads in "+reach+".")
		case r.Where == foldrules.WhereChannel:
			rest = append(rest, "Nothing changes here. The rule still applies to messages that come to "+reach+".")
		default:
			rest = append(rest, "Nothing changes here. The rule still applies in every other channel and thread.")
		}
	}
	switch {
	case c.Mentions == 1:
		rest = append(rest, "1 of them mentions you and stays whole.")
	case c.Mentions > 1:
		rest = append(rest, fmt.Sprintf("%d of them mention you and stay whole.", c.Mentions))
	}
	switch folds := c.Matches - c.Mentions; {
	case c.Sample != nil && folds == 1:
		rest = append(rest, "It shows like this:")
	case c.Sample != nil:
		rest = append(rest, "Each shows like this:")
	}
	return [2]string{head, strings.Join(rest, " ")}
}

// What the dialog says in place of a count.
const (
	FoldPreviewNoCondition = "Tick a condition to see what it matches here."
	FoldPreviewNoColumn    = "slk shows no thread or channel to count in. The rule applies where it says once it is saved."
	FoldPreviewNoMessage   = "That message is no longer here, so slk filled nothing in."
)

const partFoldPreview = "fold-rule-preview"

// SetFoldPreview renders p into the fold-rule-preview part.
func (s *Store) SetFoldPreview(p FoldPreview) {
	emptied := s.since()
	s.keep(emptied, s.render(partFoldPreview, "the count of a rule of Folded messages", func() (string, map[string]imageRef) { return renderFoldPreview(p), nil }))
}

// renderFoldPreview is the fold-rule-preview part: the count's box as
// the dialog shows it, under a root that names the ask and carries what
// the dialog fills its fields from.
func renderFoldPreview(p FoldPreview) string {
	var b strings.Builder
	fmt.Fprintf(&b, `<div data-team="%s" data-seq="%d" data-channel="%s" data-thread="%s" data-conversation="%s"`,
		esc(p.TeamID), p.Seq, esc(p.ChannelID), esc(p.ThreadTS), esc(p.Conversation))
	if p.Like != nil {
		data, _ := json.Marshal(p.Like.Rule)
		fmt.Fprintf(&b, ` data-like="%s" data-from="%s" data-text-starts="%s"`, esc(string(data)), esc(p.Like.From), esc(p.Like.TextStarts))
	}
	if p.Refused != nil {
		fmt.Fprintf(&b, ` data-field="%s"`, esc(p.Refused.Field))
	}
	b.WriteString(`>`)
	switch {
	case p.Refused != nil:
		fmt.Fprintf(&b, `<p class="fd-count fd-refused">%s</p>`, esc(p.Refused.Why))
	case p.Says[1] == "":
		fmt.Fprintf(&b, `<p class="fd-count">%s</p>`, esc(p.Says[0]))
	default:
		fmt.Fprintf(&b, `<p class="fd-count"><b>%s</b> %s</p>`, esc(p.Says[0]), esc(p.Says[1]))
	}
	if s := p.Sample; s != nil {
		fmt.Fprintf(&b, `<div class="fd-sample"><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3.5 4.5 4.5L6 12.5"/></svg><span class="fm-who">%s</span><span class="fm-words">%s</span><span class="time">%s</span></div>`,
			esc(s.Who), esc(s.Line), esc(s.Time))
	}
	b.WriteString(`</div>`)
	return b.String()
}
