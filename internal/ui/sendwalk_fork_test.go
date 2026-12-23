package ui

import (
	"errors"
	"flag"
	"fmt"
	"math/rand"
	"reflect"
	"regexp"
	"runtime"
	"slices"
	"sort"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/draftmodel"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui/compose"
	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/sidebar"
)

// The walk of sends and drafts. What he types must never be lost, sent
// twice, or sent to the wrong place; this file holds that on the real
// App. A seeded run makes random moves of his (typing, Enter, Esc, a
// switch of conversation, thread or workspace, an edit, the page's box
// and its sends) between random moves of Slack's (a call taken, refused,
// or taken and answered with an error; answers and echoes in any order;
// the draft tick; a list of the drafts; slk quit and started again).
// After every move it compares the App with sendModel, a few maps that
// say where each word he typed must be. Every word he types is a new
// one ("t001", "t002", from the page "p003"), so a word can be followed:
// it is in the box of the conversation he typed it in, or in a message
// Slack took once in that conversation, or he deleted it.
//
// The sentences it holds are the check* functions of swWorld.check and
// swWorld.checkQuiet, each named for its sentence. docs/fork.md, "Sends
// and drafts, checked by a walk", says why it is built this way.
//
// A failing run prints its seed, the command that runs it again, and the
// shortest run of moves that still fails.

var (
	sendWalkSeed  = flag.Int64("sendwalk.seed", 0, "run the send walk with this one seed (0: the gate's seeds)")
	sendWalkSteps = flag.Int("sendwalk.steps", 0, "moves in each send walk (0: the gate's length)")
	sendWalkSeeds = flag.Int("sendwalk.seeds", 0, "how many seeds the send walk runs, from 1 (0: the gate's count)")
)

// sendWalkGateSeeds and sendWalkGateSteps are what the Go suite runs.
const (
	sendWalkGateSeeds = 150
	sendWalkGateSteps = 120
)

// sendWalkMustReach is the cases the walk is for. The Go suite's seeds
// must reach each one, or the walk passes without having looked there.
var sendWalkMustReach = []string{
	"post: Slack takes it", "post: Slack refuses it", "post: Slack takes it and answers with an error",
	"save: Slack takes it", "save: Slack refuses it", "save: Slack takes it and answers with an error",
	"discard: Slack takes it",
	"load: Slack takes it", "load: Slack refuses it",
	"edit: Slack takes it", "edit: Slack refuses it", "edit: Slack takes it and answers with an error",
	"an answer delivered ahead of an older one",
	"a list of the drafts that carries text he sent",
	"a send answered with an error",
	"an edit answered with an error",
	"typed in an edit after Enter",
	"a word typed that begins as the text of an earlier send from its box",
	"a send while a workspace switch is on its way", "an edit saved while a workspace switch is on its way",
	"a switch of workspace between Enter and its message",
	"a thread opened or closed while he types", "a click on the other pane while he types",
	"an edit answered while another save of it is on its way",
	"a page send slk took", "a page send slk refused", "the page's send posted twice under one id",
	"the page typed into a box that changed since it looked",
	"the page typed where the box got text since it looked",
	"a send answered with an error whose echo came first",
	"an echo that came after its send was answered with an error",
	"a send that reached Slack before a save made before it",
	"the draft tick with text in a box a send is on its way from",
	"a thread of a conversation that is not on screen",
	"a send Slack took and answered with an error whose echo the socket lost",
	"a send Slack took and answered with an error, echoed while he is in another workspace",
	"a send answered with an error whose message slk then shows",
	"a send answered with an error whose message slk shows already",
	"a box with text of a message Slack holds, opened",
	"a send answered with an error whose message Slack has, found at quit",
}

// sendWalkKnown is every breach of the sentences that the walk found and
// that is not fixed yet: with a
// row here the model expects what slk does today, and
// TestSendWalk_KnownBreachesAreStillThere fails once slk no longer does
// it, so a fixed breach cannot stay listed. docs/fork.md, "Sends and
// drafts, checked by a walk", has the evidence for each.
var sendWalkKnown = map[string]string{
	swKnownSentWithOlderText:   "a draft he typed on in one slk, saved, and then sent from another slk, or another device, that still showed its older text takes what he typed on with it: Slack marks the whole draft sent, the box he typed in holds exactly what Slack last held, and the next list of the drafts empties it. The words he typed on are then in no message, no box and no draft. Where the other device has begun a new draft by then the box is not emptied, and keeps the sent text beside those words",
	swKnownGoneDraftSavedAgain: "the text of a draft sent from another slk, or another device, that stands in a box here with what he typed after it is saved as a new draft for as long as slk has not seen the message it went out as: the socket is late, or the conversation is not on screen. Slack does not say whether a draft that is gone was sent or deleted, so slk keeps saving what the box holds. Another slk that lists the drafts meanwhile gets the sent text in its box, and Enter there sends it a second time",
}

const (
	// Both take two slks to show (sendwalk_twoslks_fork_test.go).
	swKnownSentWithOlderText   = "a draft typed on here and sent elsewhere as its older text loses what he typed on"
	swKnownGoneDraftSavedAgain = "a draft sent elsewhere is saved again here until its message shows"
)

// ---- the world's fixed parts: two workspaces, their conversations ----

const swUser = "U1"

// swTeams is the workspaces in the order the rail shows them, and
// swConvs each one's conversations. C1 is in both, as a channel shared
// across an Enterprise Grid is: only the workspace tells its two boxes
// apart.
var (
	swTeams = []string{"T1", "T2"}
	swConvs = map[string][]string{"T1": {"C1", "C2"}, "T2": {"C1", "C3"}}
)

// swParent is the message of conv in team that has a thread, and swOwn
// the user's own message there (ownReply: his reply in that thread).
func swParent(team, conv string) string   { return team[1:] + conv[1:] + "00.000001" }
func swOwn(team, conv string) string      { return team[1:] + conv[1:] + "50.000001" }
func swOwnReply(team, conv string) string { return team[1:] + conv[1:] + "60.000001" }

// swWord is the one word a message of the world's holds: "m" and the
// digits of its ts.
func swWord(ts string) string { return "m" + ts[:4] }

// A word he types may begin as the one word of an earlier send did
// (swType): two of the walk's words run together.
var swWordPattern = regexp.MustCompile(`^[tpm][0-9]{3,4}(t[0-9]{3,4})?$`)

// swWords is the words of text, sorted, each once; ok is false when it
// holds anything that is not one of the walk's words.
func swWords(text string) (words []string, ok bool) {
	ok = true
	for _, f := range strings.Fields(text) {
		if !swWordPattern.MatchString(f) {
			ok = false
		}
		if !slices.Contains(words, f) {
			words = append(words, f)
		}
	}
	sort.Strings(words)
	return words, ok
}

// swKept is the words of had that are in left.
func swKept(had, left []string) []string {
	var out []string
	for _, word := range had {
		if slices.Contains(left, word) {
			out = append(out, word)
		}
	}
	return out
}

func swSame(a, b []string) bool {
	a, b = slices.Clone(a), slices.Clone(b)
	sort.Strings(a)
	sort.Strings(b)
	return slices.Equal(a, b)
}

// ---- the fake Slack ----

// swSlack is Slack as the App's services reach it: the messages it took,
// the edits it took, and one draft per conversation. It is what
// cmd/slk's draft engine and sendWithDraft make of Slack's API for one
// account (cmd/slk/draftwalk_fork_test.go holds the engine to the same
// rules): a save makes the text the conversation's draft, a discard
// deletes it, and a message sent from a conversation whose draft this
// slk knows marks that draft sent.
type swSlack struct {
	posts []swPost
	edits []swEditCall
	// account is Slack's drafts and what each slk's engine knows of
	// them, by the rules cmd/slk's engine is held to; drafts is what it
	// holds now, with when each was saved (at).
	account *draftmodel.Slack
	drafts  map[core.DraftKey]swDraft
	at      map[core.DraftKey]time.Time
	nextTS  int
}

type swPost struct {
	team, channel, thread, text string
	broadcast                   bool
	ts                          string
	echoed                      bool
	failed                      bool     // Slack took it and answered with an error
	lost                        bool     // the socket dropped before its echo came: none ever comes
	by                          *swWorld // the slk whose call it was
	send                        *swSend  // the send of his it is
}

func (p swPost) where() string { return swPlace(p.team, p.channel, p.thread) }

type swEditCall struct{ team, channel, ts, text string }

type swDraft struct {
	id   string
	text string
	at   time.Time
}

// item is p as slk gets it, from the socket or in a load.
func (p swPost) item() messages.MessageItem {
	sub := ""
	if p.broadcast {
		sub = "thread_broadcast"
	}
	return messages.MessageItem{TS: p.ts, ThreadTS: p.thread, UserID: swUser, UserName: "you", Text: p.text, Subtype: sub}
}

// conversation is what Slack answers a load of team's conversation conv
// with, oldest first: the two messages every conversation of the world
// begins with (one with a thread, one of his own), and each message
// Slack took there, a reply sent also to the channel among them.
func (s *swSlack) conversation(team, conv string) []messages.MessageItem {
	out := []messages.MessageItem{
		{TS: swParent(team, conv), UserID: "U2", UserName: "Nadia", Text: swWord(swParent(team, conv))},
		{TS: swOwn(team, conv), UserID: swUser, UserName: "you", Text: swWord(swOwn(team, conv))},
	}
	for _, p := range s.posts {
		if p.team == team && p.channel == conv && (p.thread == "" || p.broadcast) {
			out = append(out, p.item())
		}
	}
	return out
}

// hisSince is what Slack answers a read of his messages of key's
// conversation, or of its thread, newer than since: all of them, or
// with text given the ones of that text.
func (s *swSlack) hisSince(key core.DraftKey, since, text string) []messages.MessageItem {
	var out []messages.MessageItem
	for _, p := range s.posts {
		if p.team == key.TeamID && p.channel == key.ChannelID && p.thread == key.ThreadTS && p.ts > since && (text == "" || p.text == text) {
			out = append(out, p.item())
		}
	}
	return out
}

// replies is what Slack answers a load of a thread with: his one reply
// every thread of the world begins with, and each reply Slack took.
func (s *swSlack) replies(team, conv, thread string) []messages.MessageItem {
	out := []messages.MessageItem{
		{TS: swOwnReply(team, conv), ThreadTS: thread, UserID: swUser, UserName: "you", Text: swWord(swOwnReply(team, conv))},
	}
	for _, p := range s.posts {
		if p.team == team && p.channel == conv && p.thread == thread {
			out = append(out, p.item())
		}
	}
	return out
}

func swPlace(team, channel, thread string) string {
	if thread != "" {
		return team + "/" + channel + "/" + thread
	}
	return team + "/" + channel
}

func swKeyName(k core.DraftKey) string { return swPlace(k.TeamID, k.ChannelID, k.ThreadTS) }

// swOutcome is how Slack answers a call.
type swOutcome = draftmodel.Outcome

const (
	swOK             = draftmodel.Took          // Slack takes it and says so
	swRefused        = draftmodel.Refused       // Slack does not take it and says so
	swTakenThenError = draftmodel.TookThenError // Slack takes it, and the answer slk gets is an error
)

// swCall is one call of slk's on its way to Slack, held at Slack's door
// until the walk lets it in.
type swCall struct {
	kind      string // post, edit, save, discard, load, delete
	team      string
	channel   string
	thread    string
	ts        string // an edit's message
	text      string
	broadcast bool
	id        string        // a delete's draft
	current   func() bool   // a save's, checked as the engine does once it holds the conversation
	release   chan any      // what the call answers
	job       *swJob        // the command that made it
	n         int           // the order it arrived in
	took      swOutcome     // how Slack answered it
	answered  bool          // the walk let it in
	send      *swSend       // the send of his it is (post)
	save      *swEditSave   // the edit of his it is (edit)
	slk       *swWorld      // the slk that made it
	result    any           // what it answered
	key       core.DraftKey // the conversation it is about, for the order of calls
}

func (c *swCall) String() string {
	switch c.kind {
	case "post":
		b := ""
		if c.broadcast {
			b = ", also to the channel"
		}
		return fmt.Sprintf("post %q to %s%s", c.text, swPlace(c.team, c.channel, c.thread), b)
	case "edit":
		return fmt.Sprintf("edit %s/%s/%s to %q", c.team, c.channel, c.ts, c.text)
	case "save":
		return fmt.Sprintf("save draft %q for %s", c.text, swKeyName(c.key))
	case "discard":
		return fmt.Sprintf("discard the draft of %s", swKeyName(c.key))
	case "load":
		return fmt.Sprintf("list the drafts of %s", c.team)
	}
	return fmt.Sprintf("delete draft %s of %s", c.id, c.team)
}

// swJob is one command of the App's, run on its own goroutine: it ends
// with a message, or stops at Slack's door.
type swJob struct{ done chan tea.Msg }

// swAnswer is an answer on its way back to slk.
type swAnswer struct {
	msg  tea.Msg
	call *swCall
}

// ---- the model ----

// sendModel says where every word he typed must be. It is the model the
// walk compares the App with after each move.
type sendModel struct {
	team   string            // the workspace he is in
	conv   map[string]string // each workspace's conversation, the one shown
	thread *swThread         // the thread open beside it, nil for none
	// boxes is each conversation's box: the words he typed there and has
	// neither sent nor deleted.
	boxes map[core.DraftKey][]string
	// limbo is, per box, words that by a known breach may be there or
	// not: slk no longer holds them, Slack's draft of the conversation
	// still does, and the next list of the drafts puts them back.
	limbo map[core.DraftKey][]string
	// forgot is the conversations whose Slack draft slk no longer
	// follows though Slack still holds it: a send of the page's from
	// there failed.
	forgot    map[core.DraftKey]bool
	broadcast bool    // "also send to the channel" is on in the thread's box
	edit      *swEdit // the edit he has open in the terminal
	sends     []*swSend
	saves     []*swEditSave
	// What shows slk that Slack has a message whose send was answered
	// with an error (sends_landed_fork.go): echoes is his messages the
	// socket brought while a send was on its way from their
	// conversation, and failed the sends answered with an error, oldest
	// first.
	echoes map[core.DraftKey][]swEchoKept
	failed []*swSend
}

// onItsWayFrom reports whether a send of his from the conversation
// conv, or a thread of it, has no answer slk has heard.
func (m *sendModel) onItsWayFrom(conv core.DraftKey) bool {
	return slices.ContainsFunc(m.sends, func(s *swSend) bool { return s.team == conv.TeamID && s.channel == conv.ChannelID && !s.heard })
}

type swThread struct{ channel, ts string }

// swEdit is an edit in the terminal: the box of panel shows the
// message's text and what he typed into it.
type swEdit struct {
	panel             Panel
	team, channel, ts string
	words             []string
	// saved is the words of his last Enter in it, nil before one.
	saved []string
	// refused: a save of its message was answered with an error since
	// that Enter.
	refused bool
}

// swSend is one send of his: what he pressed Enter on (or the page's
// Send), where he was, and what became of it.
type swSend struct {
	team, channel, thread string
	text                  string
	words                 []string
	broadcast             bool
	terminal              bool // from the terminal's box, not the page's
	call                  *swCall
	heard                 bool // its answer reached slk
	// landed is the words of his in it that an echo showed Slack to
	// have, as the message of an earlier send, while this one was on its
	// way: they do not come back with its text if Slack refuses it.
	landed []string
	// since is Slack's time when he sent: a message of his that slk
	// shows later is this send's only when it is newer.
	since string
}

// swEchoKept is a message of his the socket brought while a send was on
// its way from its conversation.
type swEchoKept struct{ thread, text, ts string }

// swEditSave is one Enter of his in an edit.
type swEditSave struct {
	team, channel, ts string
	text              string
	terminal          bool // from the terminal's edit box, not the page's
	call              *swCall
	heard             bool // slk heard Slack's answer to it, or quit before it could
}

func (m *sendModel) key(thread bool) core.DraftKey {
	if thread && m.thread != nil {
		return core.DraftKey{TeamID: m.team, ChannelID: m.thread.channel, ThreadTS: m.thread.ts}
	}
	return core.DraftKey{TeamID: m.team, ChannelID: m.conv[m.team]}
}

// ---- the page ----

// swPage is one page reading slk: what it last saw of slk's place and
// of the two boxes, and what it typed since.
type swPage struct {
	looked bool
	team   string
	conv   string
	thread *swThread
	// text is what the page's box of the thread (true) and of the
	// conversation (false) holds.
	text   map[bool]string
	lastID string
	last   gui.Action
	n      int
}

// ---- the world ----

// swWorld is one slk in the walk: the real App, its calls on their way
// to the fake Slack, the answers on their way back, and the model.
type swWorld struct {
	t     testing.TB
	name  string
	app   *App
	slack *swSlack
	clock time.Time
	// slackClockUnread says slk has heard no stamp of Slack's, and so
	// does not know Slack's time.
	slackClockUnread bool
	router           string // the workspace cmd/slk's router names as the active one

	arrive  chan *swCall
	parked  []*swCall
	answers []swAnswer
	inbox   []tea.Msg
	calls   int
	made    []*swCall // every call this slk made, in order
	// device is which drafts at Slack this slk's engine knows of: it
	// listed them, or saved them.
	device *draftmodel.Device

	model *sendModel
	page  swPage
	words int
	known map[string]bool
	// reached counts the cases the walk is for, by name.
	reached map[string]int
	fault   string // a fault found inside a move
	// paneHeld is how many messages Slack held when slk last loaded the
	// conversation its pane shows: the pane must show those, and of the
	// ones taken since each whose echo the socket did not lose.
	paneHeld int
	// threadHeld is the same for the thread's panel.
	threadHeld int
	// pageUse says how far the page is on.
	pageUse swPageUse
}

// swPageUse is how far the page is on in a world. Served: its server
// runs, as after `W`, with no browser reading it, which is how the walk
// runs. Off, for the runs of two slks, which post nothing from the
// page. Read: a browser holds the page open, as when slk gui runs; slk
// then hands the reducers every answer to a key of the terminal's
// wrapped (terminalCausedMsg), a send and its answer among them.
type swPageUse int

const (
	swPageServed swPageUse = iota
	swPageOff
	swPageRead
)

func newSendWorld(t testing.TB, slack *swSlack, known map[string]bool) *swWorld {
	return newSendWorldWith(t, slack, known, swPageServed)
}

func newSendWorldWith(t testing.TB, slack *swSlack, known map[string]bool, page swPageUse) *swWorld {
	w := &swWorld{
		pageUse: page,
		t:       t, name: "slk", slack: slack, clock: time.Unix(1_800_000_000, 0), router: "T1",
		arrive: make(chan *swCall), device: draftmodel.NewDevice(), known: known, reached: map[string]int{},
		model: &sendModel{team: "T1", conv: map[string]string{"T1": "C1", "T2": "C1"}, boxes: map[core.DraftKey][]string{}, limbo: map[core.DraftKey][]string{}, forgot: map[core.DraftKey]bool{}, echoes: map[core.DraftKey][]swEchoKept{}},
	}
	w.boot()
	return w
}

func newSendSlack() *swSlack {
	return &swSlack{account: draftmodel.New(), drafts: map[core.DraftKey]swDraft{}, at: map[core.DraftKey]time.Time{}}
}

// boot builds the App as slk starts: on the conversation the model
// names, with every service a fake of this file, and the drafts of both
// workspaces listed, as cmd/slk asks on every connect.
func (w *swWorld) boot() {
	a := newTestApp(w.t, withWindowSize(160, 40), withActiveTeam(w.model.team))
	w.app = a
	a.SetCurrentUserID(swUser)
	// The walk's Slack has a clock of its own, which moves with the
	// messages it takes and not with slk's. So slk's reading of it
	// (slack_clock_fork.go) is set here, exact, each time slk reads its
	// own clock, or to none with slackClockUnread. The arithmetic of a
	// reading has its own tests (slack_clock_fork_test.go).
	a.now = func() time.Time {
		a.draftSends.slackClock = slackClock{}
		if !w.slackClockUnread {
			a.draftSends.slackClock.spans[0] = slackClockSpanOf{began: w.clock, ahead: w.slack.now().Sub(w.clock), heard: true}
		}
		return w.clock
	}
	a.selfSend.now = a.now
	a.messageSvc = core.NewMessageService(core.MessageServiceFuncs{
		// The calls name their workspace, as cmd/slk's do (router.ByID).
		SendIn: func(team string, ch ids.ChannelID, text string) core.Msg {
			c := &swCall{kind: "post", team: team, channel: string(ch), text: text}
			res := w.call(c)
			if ts, ok := res.(string); ok {
				return MessageSentMsg{ChannelID: c.channel, Message: messages.MessageItem{TS: ts, UserID: swUser, UserName: "you", Text: text}}
			}
			return MessageSendFailedMsg{ChannelID: c.channel, Reason: res.(error).Error()}
		},
		EditIn: func(team string, ch ids.ChannelID, ts ids.MessageTS, text string) core.Msg {
			c := &swCall{kind: "edit", team: team, channel: string(ch), ts: string(ts), text: text}
			err, _ := w.call(c).(error)
			return MessageEditedMsg{ChannelID: c.channel, TS: c.ts, Err: err}
		},
	})
	// slk loads a conversation when it opens one, and a thread's replies
	// when it opens the thread. Slack answers a load at once, with what
	// it holds then: the walk has no load on its way while he types. A
	// load names no workspace (cmd/slk reads the active one when it
	// runs); here it is answered for the workspace he is in.
	a.channels = core.NewChannelService(core.ChannelServiceFuncs{
		Fetch: func(ch ids.ChannelID, _ string) core.Msg {
			w.paneHeld = len(w.slack.posts)
			return MessagesLoadedMsg{ChannelID: string(ch), Messages: w.slack.conversation(w.model.team, string(ch))}
		},
	})
	a.threads = core.NewThreadService(core.ThreadServiceFuncs{
		Fetch: func(ch ids.ChannelID, thread ids.ThreadTS) core.Msg {
			w.threadHeld = len(w.slack.posts)
			return ThreadRepliesLoadedMsg{ThreadTS: string(thread), Replies: w.slack.replies(w.model.team, string(ch), string(thread))}
		},
		SendReplyIn: func(team string, ch ids.ChannelID, thread ids.ThreadTS, text string, broadcast bool) core.Msg {
			c := &swCall{kind: "post", team: team, channel: string(ch), thread: string(thread), text: text, broadcast: broadcast}
			res := w.call(c)
			if ts, ok := res.(string); ok {
				sub := ""
				if broadcast {
					sub = "thread_broadcast"
				}
				return ThreadReplySentMsg{ChannelID: c.channel, ThreadTS: c.thread, Broadcast: broadcast,
					Message: messages.MessageItem{TS: ts, ThreadTS: c.thread, UserID: swUser, UserName: "you", Text: text, Subtype: sub}}
			}
			return ThreadReplySendFailedMsg{ChannelID: c.channel, ThreadTS: c.thread, Reason: res.(error).Error()}
		},
	})
	a.setDraftServiceForTest(core.DraftServiceFuncs{
		Load: func(team string) ([]core.Draft, error) {
			res := w.call(&swCall{kind: "load", team: team})
			if err, ok := res.(error); ok {
				return nil, err
			}
			return res.([]core.Draft), nil
		},
		Save: func(k core.DraftKey, text string, _ time.Time, current func() bool) (core.DraftSaveResult, error) {
			res := w.call(&swCall{kind: "save", team: k.TeamID, channel: k.ChannelID, thread: k.ThreadTS, text: text, current: current})
			if err, ok := res.(error); ok {
				return core.DraftSaveResult{}, err
			}
			return res.(core.DraftSaveResult), nil
		},
		Discard: func(k core.DraftKey) error {
			err, _ := w.call(&swCall{kind: "discard", team: k.TeamID, channel: k.ChannelID, thread: k.ThreadTS}).(error)
			return err
		},
		Delete: func(team, id string) error {
			err, _ := w.call(&swCall{kind: "delete", team: team, id: id}).(error)
			return err
		},
	})
	w.showWorkspace(w.model.team)
	if w.pageUse == swPageOff {
		for _, team := range swTeams {
			w.update(DraftsStaleMsg{TeamID: team})
		}
		w.letAllIn()
		return
	}
	// The page's server runs, as after `W`, with no browser reading it:
	// slk settles the page's actions only while it serves the page.
	w.t.Setenv(gui.AddrEnv, "")
	pageURL := ""
	a.SetThreadPagePane(ThreadPagePane{
		Open:    func(u string, _ bool) (string, error) { pageURL = u; return "w1:p9", nil },
		Reveal:  func(string, bool) error { return nil },
		Running: func(string) ([]string, error) { return []string{"browser"}, nil },
		Close:   func(string) error { return nil },
	})
	a.threadPage.joined = make(chan struct{})
	w.keys(keyPress('W'))
	if a.threadPage.server == nil {
		w.t.Fatal("the page's server did not start on W")
	}
	if w.pageUse == swPageRead {
		readThreadPage(w.t, a, pageURL)
	}
	for _, team := range swTeams {
		w.update(DraftsStaleMsg{TeamID: team})
	}
	w.letAllIn()
}

// showWorkspace puts the App on team's conversation as the model names
// it: at boot, its first; the App's own switch does the rest.
func (w *swWorld) showWorkspace(team string) {
	a := w.app
	a.SetChannels(swSidebar(team))
	conv := w.model.conv[team]
	a.SetInitialChannel(conv, conv, nil)
	w.update(ChannelSelectedMsg{ID: conv, Name: conv, Type: "channel"})
}

func swSidebar(team string) []sidebar.ChannelItem {
	var out []sidebar.ChannelItem
	for _, c := range swConvs[team] {
		out = append(out, sidebar.ChannelItem{ID: c, Name: c, Type: "channel"})
	}
	return out
}

// call is a service's call to Slack, on the command's goroutine: it
// stops at Slack's door until the walk lets it in, and returns what
// Slack answered.
func (w *swWorld) call(c *swCall) any {
	c.release = make(chan any, 1)
	c.key = core.DraftKey{TeamID: c.team, ChannelID: c.channel, ThreadTS: c.thread}
	c.slk = w
	w.arrive <- c
	return <-c.release
}

// swSkipped is the commands the walk does not run: timers, which it
// stands in for with its own moves (the draft tick) or needs none of
// (toasts, the cursor), and the page's listener.
func swSkipped(cmd tea.Cmd) bool {
	name := runtime.FuncForPC(reflect.ValueOf(cmd).Pointer()).Name()
	for _, p := range []string{"charm.land/bubbletea/v2.Tick", "charm.land/bubbletea/v2.Every", "charm.land/bubbles/v2/cursor.", "charm.land/bubbles/v2/spinner."} {
		if strings.HasPrefix(name, p) {
			return true
		}
	}
	return strings.Contains(name, "listenThreadPage")
}

// start runs cmd until it ends or stops at Slack's door. answer says its
// message is Slack's answer to a call, kept until the walk delivers it;
// any other message goes to the App at once, in order.
func (w *swWorld) start(cmd tea.Cmd, answer *swCall) {
	if cmd == nil || swSkipped(cmd) {
		return
	}
	j := &swJob{done: make(chan tea.Msg, 1)}
	go func() { j.done <- cmd() }()
	w.await(j, answer, cmd)
}

func (w *swWorld) await(j *swJob, answer *swCall, cmd tea.Cmd) {
	select {
	case m := <-j.done:
		w.took(m, answer)
	case c := <-w.arrive:
		w.calls++
		c.job, c.n = j, w.calls
		w.parked = append(w.parked, c)
		w.made = append(w.made, c)
		w.noteCall(c)
	case <-time.After(10 * time.Second):
		name := "an answered call"
		if cmd != nil {
			name = runtime.FuncForPC(reflect.ValueOf(cmd).Pointer()).Name()
		}
		w.t.Fatalf("a command neither ended nor called Slack: %s. If it is a timer, name it in swSkipped (internal/ui/sendwalk_fork_test.go)", name)
	}
}

func (w *swWorld) took(m tea.Msg, answer *swCall) {
	if m == nil {
		return
	}
	if cmds, ok := cmdListOf(m); ok {
		for _, c := range cmds {
			w.start(c, answer)
		}
		return
	}
	if _, ok := m.(threadPageReaderMsg); ok {
		return
	}
	if answer != nil {
		w.answers = append(w.answers, swAnswer{msg: m, call: answer})
		return
	}
	w.inbox = append(w.inbox, m)
}

// update hands the App one message and everything that follows from it
// inside slk, up to Slack's door.
func (w *swWorld) update(m tea.Msg) {
	_, cmd := w.app.Update(m)
	w.start(cmd, nil)
	w.settle()
}

func (w *swWorld) settle() {
	for n := 0; len(w.inbox) > 0; n++ {
		if n > 5000 {
			w.t.Fatalf("the App never settled: %T keeps coming", w.inbox[0])
		}
		m := w.inbox[0]
		w.inbox = w.inbox[1:]
		_, cmd := w.app.Update(m)
		w.start(cmd, nil)
	}
	w.modelShown()
}

// shows is the lists of messages slk shows of key's conversation: its
// pane, and the thread panel when its thread is of that conversation.
func (w *swWorld) shows(key core.DraftKey) (lists [][]messages.MessageItem) {
	a := w.app
	if a.activeTeamID != key.TeamID {
		return nil
	}
	if a.activeChannelID == key.ChannelID {
		lists = append(lists, a.messagepane.Messages())
	}
	if a.threadVisible && a.threadPanel.ChannelID() == key.ChannelID {
		lists = append(lists, a.threadPanel.Replies())
	}
	return lists
}

// stamp is Slack's clock as the ts of a message made now.
func (s *swSlack) stamp() string {
	now := s.now()
	return fmt.Sprintf("%d.%06d", now.Unix(), now.Nanosecond()/1000)
}

// shownPost is the message slk shows that tells it Slack has s: his, in
// the conversation and thread of s, with its text, and made after he
// sent, by Slack's clock. nil when it shows none.
func (w *swWorld) shownPost(s *swSend) *swPost {
	if s.call == nil {
		return nil
	}
	lists := w.shows(core.DraftKey{TeamID: s.team, ChannelID: s.channel})
	for i := len(w.slack.posts) - 1; i >= 0; i-- {
		p := &w.slack.posts[i]
		if p.team != s.team || p.channel != s.channel || p.thread != s.thread || p.text != s.call.text || p.ts <= s.since {
			continue
		}
		for _, list := range lists {
			if slices.ContainsFunc(list, func(msg messages.MessageItem) bool { return msg.TS == p.ts }) {
				return p
			}
		}
	}
	return nil
}

// modelShown is slk showing a message that a send from the terminal,
// answered with an error, turns out to be: the send landed, as when its
// echo comes (modelLanded). slk shows such a message when it loads the
// conversation or the thread, also where the socket never brought the
// echo, or brought it while he was in another workspace.
func (w *swWorld) modelShown() {
	m := w.model
	for i := 0; i < len(m.failed); {
		s := m.failed[i]
		if !s.terminal || w.shownPost(s) == nil {
			i++
			continue
		}
		m.failed = slices.Delete(m.failed, i, i+1)
		w.reached["a send answered with an error whose message slk then shows"]++
		w.modelLanded(s)
	}
}

// called runs what slk does after every update. The walk calls a few
// functions of the App's directly, where slk calls them from the
// handler of a key or a click, inside an update: a message that means
// nothing goes through Update, so the steps after it run as they do
// there.
func (w *swWorld) called() { w.update(struct{}{}) }

// run runs a command the walk got from a function of the App's it
// called directly, as the key handler that calls it returns it.
func (w *swWorld) run(cmd tea.Cmd) {
	w.start(cmd, nil)
	w.settle()
}

// noteCall ties a call that reached Slack's door to the send or edit of
// his it is: the newest one with no call yet. A call no send of his
// explains is a fault (checkCalls), and so is a save of a conversation
// a send is on its way from.
func (w *swWorld) noteCall(c *swCall) {
	switch c.kind {
	case "post":
		for _, s := range w.model.sends {
			if s.call == nil {
				s.call, c.send = c, s
				return
			}
		}
	case "edit":
		for _, s := range w.model.saves {
			if s.call == nil {
				s.call, c.save = c, s
				return
			}
		}
	case "save":
		// The send marks the conversation's draft sent when Slack takes
		// the message. A save that reaches Slack first is that draft, so
		// what he typed after Enter is marked sent and no draft holds it.
		if w.fault == "" && slices.ContainsFunc(w.parked, func(o *swCall) bool { return o.kind == "post" && o.key == c.key }) {
			w.fault = fmt.Sprintf("slk saves a draft of %s while a send from it is on its way: the save can reach Slack first, and the send then marks what he typed since as sent", swKeyName(c.key))
		}
	}
}

// mayEnter says whether Slack can take c now. The engine makes one call
// at a time for a conversation, in the order the calls reach it: his
// sends keep their order, and the saves and discards keep theirs (the
// App has one on its way at a time). Nothing orders a save and a send:
// each is its own command, on its own goroutine, and the one that
// reaches the engine's lock first goes first. A send that passes a save
// made before it is harmless: the save then finds the conversation
// changed and does nothing (its current()). A save that passes a send
// made before it is not, so slk makes none (noteCall). A list waits for
// none.
func (w *swWorld) mayEnter(c *swCall) bool {
	class := func(kind string) int {
		switch kind {
		case "post":
			return 1
		case "save", "discard":
			return 2
		}
		return 0
	}
	if class(c.kind) == 0 {
		return true
	}
	for _, o := range w.parked {
		if o == c || o.n > c.n || o.key != c.key || class(o.kind) == 0 {
			continue
		}
		if class(o.kind) == class(c.kind) {
			return false
		}
	}
	return true
}

// letIn lets c in: Slack takes it or not, and its answer starts back.
func (w *swWorld) letIn(c *swCall, how swOutcome) {
	i := slices.Index(w.parked, c)
	w.parked = slices.Delete(w.parked, i, i+1)
	c.took, c.answered = how, true
	c.result = w.slack.take(w, c, how)
	c.release <- c.result
	w.await(c.job, c, nil)
	w.settle()
}

// deliver hands slk the answer at i.
//
// An edit that an answer closes held text Slack took. This sentence asks
// the model nothing: it reads the edit box before the answer and the
// edits Slack took. An edit closed over other text loses that text.
func (w *swWorld) deliver(i int) {
	ans := w.answers[i]
	w.answers = slices.Delete(w.answers, i, i+1)
	a := w.app
	open, channel, ts, text := a.editing.IsActive(), a.editing.ChannelID(), a.editing.TS(), ""
	if open {
		text = a.compose.Value()
		if a.editing.Panel() == PanelThread {
			text = a.threadCompose.Value()
		}
	}
	w.modelAnswer(ans)
	w.update(ans.msg)
	if open && !a.editing.IsActive() && w.fault == "" && !slices.ContainsFunc(w.slack.edits, func(e swEditCall) bool {
		return e.channel == channel && e.ts == ts && e.text == text
	}) {
		w.fault = fmt.Sprintf("an answer closed his edit of %s, whose box held %q, and Slack has not taken that text: what he typed is gone", ts, text)
	}
}

// letAllIn lets every call in, in order, and delivers every answer,
// until slk waits for nothing.
func (w *swWorld) letAllIn() {
	for n := 0; len(w.parked) > 0 || len(w.answers) > 0; n++ {
		if n > 2000 {
			w.t.Fatal("slk never stopped calling Slack")
		}
		if len(w.answers) > 0 {
			w.deliver(0)
			continue
		}
		slices.SortFunc(w.parked, func(x, y *swCall) int { return x.n - y.n })
		w.letIn(w.parked[0], swOK)
	}
}

var errSlack = errors.New("slack_said_no")

// take is what Slack makes of c.
func (s *swSlack) take(w *swWorld, c *swCall, how swOutcome) any {
	key := c.key
	defer s.view()
	switch c.kind {
	case "post":
		s.account.Send(w.device, key, c.text, how)
		if how == swRefused {
			return errSlack
		}
		s.nextTS++
		ts := fmt.Sprintf("9%03d.000001", s.nextTS)
		s.posts = append(s.posts, swPost{team: c.team, channel: c.channel, thread: c.thread, text: c.text, broadcast: c.broadcast, ts: ts, by: w, failed: how == swTakenThenError, send: c.send})
		if how == swTakenThenError {
			return errSlack
		}
		return ts
	case "edit":
		if how == swRefused {
			return errSlack
		}
		s.edits = append(s.edits, swEditCall{c.team, c.channel, c.ts, c.text})
		if how == swTakenThenError {
			return errSlack
		}
		return nil
	case "save":
		if c.current != nil && !c.current() {
			return core.ErrDraftStale
		}
		saved := s.account.Save(w.device, key, c.text, how)
		switch saved {
		case draftmodel.SaveSent:
			return core.ErrDraftSent
		case draftmodel.SaveFailed:
			if how == swTakenThenError {
				s.at[key] = s.now()
				delete(w.model.forgot, key)
			}
			return errSlack
		}
		s.at[key] = s.now()
		delete(w.model.forgot, key)
		d := s.account.Drafts[key]
		return core.DraftSaveResult{Draft: core.Draft{ID: swDraftID(d.ID), Key: key, Text: d.Text, Updated: s.at[key]}, Replaced: saved == draftmodel.SaveWroteOver}
	case "discard":
		if !s.account.Discard(w.device, key, how) {
			return errSlack
		}
		return nil
	case "load":
		if how != swOK {
			return errSlack
		}
		var out []core.Draft
		for _, k := range s.account.List(w.device, c.team) {
			d := s.account.Drafts[k]
			out = append(out, core.Draft{ID: swDraftID(d.ID), Key: k, Text: d.Text, Updated: s.at[k]})
		}
		slices.SortFunc(out, func(x, y core.Draft) int { return strings.Compare(x.ID, y.ID) })
		return out
	}
	// delete, by id
	if how == swRefused {
		return errSlack
	}
	for k, d := range s.account.Drafts {
		if swDraftID(d.ID) == c.id {
			delete(s.account.Drafts, k)
			delete(w.device.Knows, k)
		}
	}
	if how == swTakenThenError {
		return errSlack
	}
	return nil
}

func swDraftID(n int) string { return fmt.Sprintf("Dr%d", n) }

// now is Slack's clock, which the ts of a message is read from: later
// than the last message Slack took, and earlier than the next.
func (s *swSlack) now() time.Time { return time.Unix(int64(9001+s.nextTS), 0) }

// view makes drafts what the account holds now.
func (s *swSlack) view() {
	s.drafts = map[core.DraftKey]swDraft{}
	for k, d := range s.account.Drafts {
		s.drafts[k] = swDraft{id: swDraftID(d.ID), text: d.Text, at: s.at[k]}
	}
}

// ---- the moves ----

// swMove is one move of a run: its kind and two numbers that pick among
// what the world offers when it is made. A move the world has no place
// for does nothing and is left out of the run.
type swMove struct {
	kind swKind
	a, b int
	// call is the kind of call a scripted move of Slack's is about (post,
	// edit, save, discard, load): the oldest such call at Slack's door,
	// or the oldest such answer. The walk leaves it empty and picks by a.
	call string
}

type swKind int

const (
	swInsert swKind = iota
	swType
	swEnter
	swAltEnter
	swEsc
	swClear
	swAlsoToChannel
	swOpenConv
	swOpenThread
	swCloseThread
	swFocus
	swSwitchAsk
	swSwitchLand
	swBeginEdit
	swTick
	swList
	swLetIn
	swDeliver
	swEcho
	swReconnect
	swRestart
	swPageLook
	swPageType
	swPageSend
	swPageResend
	swPageEdit
	swKinds // the count
)

// swWeights is how often the walk draws each move.
var swWeights = [swKinds]int{
	swInsert: 8, swType: 14, swEnter: 10, swAltEnter: 2, swEsc: 3, swClear: 3, swAlsoToChannel: 2,
	swOpenConv: 5, swOpenThread: 5, swCloseThread: 2, swFocus: 3, swSwitchAsk: 2, swSwitchLand: 3,
	swBeginEdit: 4, swTick: 10, swList: 5, swLetIn: 14, swDeliver: 14, swEcho: 4, swReconnect: 2, swRestart: 1,
	swPageLook: 5, swPageType: 6, swPageSend: 6, swPageResend: 2, swPageEdit: 2,
}

func swDraw(rng *rand.Rand) swMove {
	total := 0
	for _, wt := range swWeights {
		total += wt
	}
	n := rng.Intn(total)
	for k, wt := range swWeights {
		if n < wt {
			return swMove{kind: swKind(k), a: rng.Intn(1 << 16), b: rng.Intn(1 << 16)}
		}
		n -= wt
	}
	panic("unreachable")
}

func (w *swWorld) knowsOf(name string) bool { return w.known[name] }

// newWord is the next word he types: prefix "t" in the terminal, "p" in
// the page.
func (w *swWorld) newWord(prefix string) string {
	w.words++
	return fmt.Sprintf("%s%03d", prefix, w.words)
}

func (w *swWorld) threadFocused() bool {
	return w.app.focusedPanel == PanelThread && w.app.threadVisible
}

// box is the composer he types in: the thread's when the thread has
// focus, else the conversation's.
func (w *swWorld) box() *composeBox {
	if w.threadFocused() {
		return &composeBox{&w.app.threadCompose, true, PanelThread}
	}
	return &composeBox{&w.app.compose, false, PanelMessages}
}

type composeBox struct {
	c      interface{ Value() string }
	thread bool
	panel  Panel
}

func (w *swWorld) keys(ks ...tea.KeyMsg) {
	for _, k := range ks {
		w.update(k)
	}
}

// editingIn says whether the model has an edit open in panel.
func (m *sendModel) editingIn(p Panel) bool { return m.edit != nil && m.edit.panel == p }

// callTeam is the workspace a call made now must go to: the one he is
// in, whatever workspace cmd/slk's router names.
func (w *swWorld) callTeam() string { return w.model.team }

// do makes one move. said is what it did, in a line; ok is false when
// the world had no place for it.
func (w *swWorld) do(mv swMove) (said string, ok bool) {
	a, m := w.app, w.model
	switch mv.kind {
	case swInsert:
		if a.mode != ModeNormal || (a.focusedPanel != PanelMessages && a.focusedPanel != PanelThread) {
			return "", false
		}
		w.keys(keyPress('i'))
		return "he presses i", true

	case swType:
		if a.mode != ModeInsert {
			return "", false
		}
		b := w.box()
		word := w.newWord("t")
		if !m.editingIn(b.panel) && mv.b%4 == 1 {
			// A word that begins as the text of an earlier send from
			// this box did: a line of his can begin as text that came
			// back does, and is still his.
			key := m.key(b.thread)
			for _, s := range m.sends {
				if s.terminal && len(s.words) == 1 && s.team == key.TeamID && s.channel == key.ChannelID && s.thread == key.ThreadTS {
					word = s.words[0] + word
					w.reached["a word typed that begins as the text of an earlier send from its box"]++
					break
				}
			}
		}
		for _, r := range " " + word {
			w.keys(keyPress(r))
		}
		if m.editingIn(b.panel) {
			m.edit.words = append(m.edit.words, word)
			if m.edit.saved != nil {
				w.reached["typed in an edit after Enter"]++
			}
			return fmt.Sprintf("he types %s into the edit of %s", word, m.edit.ts), true
		}
		key := m.key(b.thread)
		m.boxes[key] = append(m.boxes[key], word)
		return fmt.Sprintf("he types %s in the box of %s", word, swKeyName(key)), true

	case swEnter, swAltEnter:
		if a.mode != ModeInsert {
			return "", false
		}
		b := w.box()
		text := b.c.Value()
		k := tea.KeyPressMsg{Code: tea.KeyEnter}
		name := "Enter"
		if mv.kind == swAltEnter {
			k.Mod, name = tea.ModAlt, "Alt+Enter"
		}
		said = fmt.Sprintf("he presses %s", name)
		switch {
		case m.editingIn(b.panel):
			if strings.TrimSpace(text) != "" {
				m.saves = append(m.saves, &swEditSave{team: w.callTeam(), channel: m.edit.channel, ts: m.edit.ts, text: text, terminal: true})
				if w.router != m.team {
					w.reached["an edit saved while a workspace switch is on its way"]++
				}
				m.edit.saved, m.edit.refused = slices.Clone(m.edit.words), false
				said += fmt.Sprintf(" in the edit of %s, which holds %q", m.edit.ts, text)
			}
		case text != "":
			key := m.key(b.thread)
			s := &swSend{team: w.callTeam(), channel: key.ChannelID, thread: key.ThreadTS, text: text, words: m.boxes[key], terminal: true}
			s.broadcast = b.thread && (m.broadcast || mv.kind == swAltEnter)
			s.since = w.slack.stamp()
			m.sends = append(m.sends, s)
			w.leaves(key)
			if b.thread {
				m.broadcast = false
			}
			said += fmt.Sprintf(" in the box of %s, which holds %q", swKeyName(key), text)
			if w.router != m.team {
				w.reached["a send while a workspace switch is on its way"]++
			}
		}
		if w.router != m.team && mv.b%2 == 1 {
			// The key returns the command that carries its message, and
			// the switch reaches slk before that message does.
			_, cmd := a.Update(k)
			w.switchTo(w.router)
			w.run(cmd)
			w.reached["a switch of workspace between Enter and its message"]++
			return said + fmt.Sprintf(", and the switch to %s reaches slk before the key's message does", m.team), true
		}
		w.keys(k)
		return said, true

	case swEsc:
		if a.mode != ModeInsert {
			return "", false
		}
		w.keys(tea.KeyPressMsg{Code: tea.KeyEscape})
		if m.edit != nil {
			m.edit = nil // he gave the edit up
			return "he presses Esc, which ends the edit", true
		}
		return "he presses Esc", true

	case swClear:
		// Ctrl+U deletes from the cursor back to the start of its line:
		// all of a box of one line, and the last line of a box the page's
		// typing made two of. The model takes what is left from the box,
		// and holds only that deleting adds nothing.
		if a.mode != ModeInsert {
			return "", false
		}
		b := w.box()
		w.keys(tea.KeyPressMsg{Code: 'u', Mod: tea.ModCtrl})
		left, _ := swWords(b.c.Value())
		if m.editingIn(b.panel) {
			m.edit.words = swKept(m.edit.words, left)
			return fmt.Sprintf("he deletes the line of the edit he is on, which leaves %v", left), true
		}
		key := m.key(b.thread)
		kept := swKept(m.boxes[key], left)
		w.leaves(key)
		if len(kept) > 0 {
			m.boxes[key] = kept
		}
		return fmt.Sprintf("he deletes the line he is on in the box of %s, which leaves %v", swKeyName(key), left), true

	case swAlsoToChannel:
		if a.mode != ModeInsert || !w.threadFocused() {
			return "", false
		}
		w.keys(tea.KeyPressMsg{Code: 'o', Mod: tea.ModCtrl})
		m.broadcast = !m.broadcast
		return fmt.Sprintf("he presses Ctrl+O: also send to the channel is %v", m.broadcast), true

	case swOpenConv:
		convs := swConvs[m.team]
		conv := convs[mv.a%len(convs)]
		if a.activeTeamID != m.team {
			return "", false
		}
		m.conv[m.team] = conv
		w.update(ChannelSelectedMsg{ID: conv, Name: conv, Type: "channel"})
		w.observePlace()
		return fmt.Sprintf("he opens the conversation %s", conv), true

	case swOpenThread:
		// With Enter on a message in normal mode, and with a click while
		// he types: the cursor then goes to the thread's box.
		// One time in three it is a thread of another conversation of the
		// workspace, as a permalink, a notification or the Threads view
		// opens one: the thread's box then sends to a conversation other
		// than the one on screen.
		conv, how := m.conv[m.team], ""
		if mv.a%3 == 2 {
			others := slices.DeleteFunc(slices.Clone(swConvs[m.team]), func(c string) bool { return c == conv })
			conv, how = others[mv.b%len(others)], ", which is not the conversation on screen"
		}
		ts := swParent(m.team, conv)
		parent := messages.MessageItem{TS: ts, UserID: "U2", UserName: "Nadia", Text: swWord(ts)}
		typing := a.mode == ModeInsert
		w.run(a.openThreadPanel(parent, conv, ts))
		w.called()
		if typing {
			w.reached["a thread opened or closed while he types"]++
		}
		m.thread = &swThread{conv, ts}
		m.broadcast = false
		w.observePlace()
		if how != "" {
			w.reached["a thread of a conversation that is not on screen"]++
		}
		return fmt.Sprintf("he opens the thread %s of %s%s", ts, conv, how), true

	case swCloseThread:
		// With q in normal mode, and from the page while he types: the
		// cursor then goes to the conversation's box.
		if m.thread == nil {
			return "", false
		}
		if a.mode == ModeInsert {
			w.reached["a thread opened or closed while he types"]++
		}
		a.closeThreadByUser()
		w.called()
		w.observePlace()
		return "he closes the thread", true

	case swFocus:
		if a.mode == ModeInsert && a.threadVisible && !a.editing.IsActive() {
			// A click on the other pane while he types moves the focus
			// there, as the click's handler does first (reduceMouse), and
			// the cursor follows to that pane's box.
			a.focusedPanel = map[Panel]Panel{PanelMessages: PanelThread, PanelThread: PanelMessages}[a.focusedPanel]
			w.called()
			w.reached["a click on the other pane while he types"]++
			return fmt.Sprintf("he clicks %s while he types", swPanelName(a.focusedPanel)), true
		}
		if a.mode != ModeNormal {
			return "", false
		}
		a.FocusNext()
		w.called()
		w.observePlace()
		return fmt.Sprintf("he moves the focus on, to %s", swPanelName(a.focusedPanel)), true

	case swSwitchAsk:
		// cmd/slk's router names the new workspace before slk hears of
		// the switch. A send or an edit made in between still goes to
		// the workspace he is in.
		if w.router != m.team {
			return "", false
		}
		w.router = swTeams[(slices.Index(swTeams, m.team)+1)%len(swTeams)]
		return fmt.Sprintf("he asks for the workspace %s: cmd/slk's router names it at once", w.router), true

	case swSwitchLand:
		if w.router == m.team {
			// Asked for and heard of with no move between.
			w.switchTo(swTeams[(slices.Index(swTeams, m.team)+1)%len(swTeams)])
			return fmt.Sprintf("he switches to the workspace %s, which shows %s", m.team, m.conv[m.team]), true
		}
		w.switchTo(w.router)
		return fmt.Sprintf("the switch to %s reaches slk, which shows %s", m.team, m.conv[m.team]), true

	case swBeginEdit:
		if a.mode != ModeNormal || m.edit != nil {
			return "", false
		}
		conv := m.conv[m.team]
		var ts string
		switch a.focusedPanel {
		case PanelMessages:
			ts = swOwn(m.team, conv)
			if !a.messagepane.SelectByTS(ts) {
				return "", false
			}
		case PanelThread:
			if m.thread == nil {
				return "", false
			}
			ts = swOwnReply(m.team, m.thread.channel)
			i := slices.IndexFunc(a.threadPanel.Replies(), func(x messages.MessageItem) bool { return x.TS == ts })
			if i < 0 {
				return "", false
			}
			a.threadPanel.SelectByIndex(i)
			if sel, ok := a.threadPanel.SelectedMessage(); !ok || sel.TS != ts {
				return "", false
			}
		default:
			return "", false
		}
		w.keys(keyPress('E'))
		if !a.editing.IsActive() {
			return "", false
		}
		channel := conv
		if a.focusedPanel == PanelThread {
			channel = m.thread.channel
		}
		m.edit = &swEdit{panel: a.focusedPanel, team: m.team, channel: channel, ts: ts, words: []string{swWord(ts)}}
		return fmt.Sprintf("he presses E on his message %s", ts), true

	case swTick:
		dt := []time.Duration{2 * time.Second, 2 * time.Second, 5 * time.Second, 70 * time.Second}[mv.a%4]
		w.clock = w.clock.Add(dt)
		if slices.ContainsFunc(w.parked, func(o *swCall) bool { return o.kind == "post" && len(w.model.boxes[o.key]) > 0 }) {
			w.reached["the draft tick with text in a box a send is on its way from"]++
		}
		w.update(draftTickMsg{})
		return fmt.Sprintf("%s pass and the draft tick runs", dt), true

	case swList:
		team := swTeams[mv.a%len(swTeams)]
		w.update(DraftsStaleMsg{TeamID: team})
		return fmt.Sprintf("slk asks for the drafts of %s", team), true

	case swLetIn:
		var may []*swCall
		for _, c := range w.parked {
			if w.mayEnter(c) {
				may = append(may, c)
			}
		}
		if len(may) == 0 {
			return "", false
		}
		c := may[mv.a%len(may)]
		if mv.call != "" {
			i := slices.IndexFunc(may, func(c *swCall) bool { return c.kind == mv.call })
			if i < 0 {
				return "", false
			}
			c = may[i]
		}
		how := []swOutcome{swOK, swOK, swOK, swRefused, swTakenThenError}[mv.b%5]
		if c.kind == "load" && how == swTakenThenError {
			how = swRefused
		}
		if c.kind == "post" && slices.ContainsFunc(w.parked, func(o *swCall) bool {
			return o.n < c.n && o.key == c.key && (o.kind == "save" || o.kind == "discard")
		}) {
			w.reached["a send that reached Slack before a save made before it"]++
		}
		w.letIn(c, how)
		w.reached[c.kind+": Slack "+how.String()]++
		return fmt.Sprintf("Slack %s: %s", how, c), true

	case swDeliver:
		if len(w.answers) == 0 {
			return "", false
		}
		i := mv.a % len(w.answers)
		if mv.call != "" {
			if i = slices.IndexFunc(w.answers, func(x swAnswer) bool { return x.call.kind == mv.call }); i < 0 {
				return "", false
			}
		}
		if i > 0 {
			w.reached["an answer delivered ahead of an older one"]++
		}
		ans := w.answers[i]
		if ans.call.kind == "load" && w.carriesSentText(ans.call) {
			w.reached["a list of the drafts that carries text he sent"]++
		}
		w.deliver(i)
		return fmt.Sprintf("slk hears Slack's answer to: %s", ans.call), true

	case swEcho:
		var waiting []int
		for i, p := range w.slack.posts {
			if !p.echoed {
				waiting = append(waiting, i)
			}
		}
		if len(waiting) == 0 {
			return "", false
		}
		i := waiting[mv.a%len(waiting)]
		p := &w.slack.posts[i]
		p.echoed = true
		if p.failed && p.by == w && p.team != w.model.team {
			w.reached["a send Slack took and answered with an error, echoed while he is in another workspace"]++
		}
		w.modelEcho(p)
		w.update(NewMessageMsg{TeamID: p.team, ChannelID: p.channel, Message: p.item()})
		return fmt.Sprintf("the socket brings the message %q of %s", p.text, p.where()), true

	case swReconnect:
		// The socket of a workspace drops and comes back. It brings
		// nothing it missed, so the echo of a message Slack took
		// meanwhile never comes. slk marks what it cached of the workspace
		// as stale and, in the workspace he is in, loads the conversation
		// on screen again (cmd/slk's reconnectSync); it loads no thread.
		if w.router != m.team {
			return "", false
		}
		team := swTeams[mv.a%len(swTeams)]
		for i := range w.slack.posts {
			if p := &w.slack.posts[i]; p.team == team && !p.echoed {
				p.echoed, p.lost = true, true
				w.reached["an echo the socket lost"]++
				if p.failed && p.by == w {
					w.reached["a send Slack took and answered with an error whose echo the socket lost"]++
				}
			}
		}
		w.update(CacheStaleBeforeMsg{WorkspaceID: team, Before: w.clock})
		if team != m.team {
			return fmt.Sprintf("the socket of %s drops and comes back: it brings none of the messages Slack took meanwhile", team), true
		}
		conv := m.conv[team]
		w.paneHeld = len(w.slack.posts)
		w.update(MessagesLoadedMsg{ChannelID: conv, Messages: w.slack.conversation(team, conv), KeepLastRead: true})
		return fmt.Sprintf("the socket of %s drops and comes back: it brings none of the messages Slack took meanwhile, and slk loads %s again", team, conv), true

	case swRestart:
		w.restart()
		return "he quits slk and starts it again", true

	case swPageLook:
		p := &w.page
		p.looked, p.team, p.conv, p.thread = true, a.activeTeamID, a.activeChannelID, nil
		p.text = map[bool]string{}
		p.text[false], _ = a.pageDraftText(core.DraftKey{TeamID: p.team, ChannelID: p.conv})
		if a.threadVisible && !a.threadPanel.IsEmpty() {
			p.thread = &swThread{a.threadPanel.ChannelID(), a.threadPanel.ThreadTS()}
			p.text[true], _ = a.pageDraftText(core.DraftKey{TeamID: p.team, ChannelID: p.thread.channel, ThreadTS: p.thread.ts})
		}
		return "the page shows what slk shows now", true

	case swPageType:
		key, thread, ok := w.pageBox(mv.a)
		if !ok {
			return "", false
		}
		p := &w.page
		word := w.newWord("p")
		base := p.text[thread]
		p.text[thread] = base + " " + word
		// The box got text at its end since the page looked, and the page
		// types at that same place: both stay, the box's first and then
		// the page's, on one line, or on two where the place begins a
		// line (compose.MergeText). Nothing the box held stands twice.
		want, twoTyped := "", false
		if held, _ := a.pageDraftText(key); held != base && strings.HasPrefix(held, base) {
			twoTyped, want = true, held+" "+word
			if (base == "" || strings.HasSuffix(base, "\n")) && !strings.HasSuffix(held, "\n") {
				want = held + "\n " + word
			}
		}
		seq := a.threadPage.drafts.ack("page", key).Taken + 1
		w.update(threadPageActionMsg{act: gui.Action{
			Type: gui.ActionDraft, ID: "d-page", PlaceCounter: a.threadPage.placeCounter(),
			Target: gui.Target{TeamID: key.TeamID, ChannelID: key.ChannelID, ThreadTS: key.ThreadTS},
			Args:   &gui.Draft{Page: "page", Seq: seq, Base: base, Text: p.text[thread], Typed: true},
		}})
		m.boxes[key] = append(m.boxes[key], word)
		now, _ := a.pageDraftText(key)
		if now != p.text[thread] {
			w.reached["the page typed into a box that changed since it looked"]++
		}
		if twoTyped {
			w.reached["the page typed where the box got text since it looked"]++
			if now != want && w.fault == "" {
				w.fault = fmt.Sprintf("the page typed %s at the end of %q, where the box of %s had got text since the page looked: the box holds %q, want %q, what the box got and then what the page typed", word, base, swKeyName(key), now, want)
			}
		}
		return fmt.Sprintf("in the page he types %s in the box of %s", word, swKeyName(key)), true

	case swPageSend:
		key, thread, ok := w.pageBox(mv.a)
		if !ok {
			return "", false
		}
		p := &w.page
		p.n++
		act := gui.Action{ID: fmt.Sprintf("send-%d", p.n), PlaceCounter: a.threadPage.placeCounter(),
			Target: gui.Target{TeamID: key.TeamID, ChannelID: key.ChannelID, ThreadTS: key.ThreadTS}}
		if thread {
			act.Type, act.Args = gui.ActionReply, &gui.Reply{Text: p.text[thread], Broadcast: mv.b%4 == 0}
		} else {
			act.Type, act.Args = gui.ActionSend, &gui.ChannelMessage{Text: p.text[thread]}
		}
		p.last, p.lastID = act, act.ID
		return w.pageSend(act, key, thread, false), true

	case swPageResend:
		p := &w.page
		if p.lastID == "" {
			return "", false
		}
		key := core.DraftKey{TeamID: p.last.TeamID, ChannelID: p.last.ChannelID, ThreadTS: p.last.ThreadTS}
		return w.pageSend(p.last, key, key.ThreadTS != "", true), true

	case swPageEdit:
		p := &w.page
		if !p.looked {
			return "", false
		}
		p.n++
		t := gui.Target{TeamID: p.team, ChannelID: p.conv, MessageTS: swOwn(p.team, p.conv)}
		if p.thread != nil && mv.a%2 == 0 {
			t = gui.Target{TeamID: p.team, ChannelID: p.thread.channel, ThreadTS: p.thread.ts, MessageTS: swOwnReply(p.team, p.thread.channel)}
		}
		text := swWord(t.MessageTS) + " " + w.newWord("p")
		act := gui.Action{Type: gui.ActionEdit, ID: fmt.Sprintf("edit-%d", p.n), PlaceCounter: a.threadPage.placeCounter(), Target: t, Args: &gui.Edit{Text: text}}
		shown := t.TeamID == m.team && t.ChannelID == m.conv[m.team] && t.ThreadTS == "" ||
			t.TeamID == m.team && m.thread != nil && t.ChannelID == m.thread.channel && t.ThreadTS == m.thread.ts
		before := len(a.threadPage.outcomes)
		// The save is slk's from the moment it takes the action: the
		// model names it first, so the call it makes finds it.
		save := &swEditSave{team: w.callTeam(), channel: t.ChannelID, ts: t.MessageTS, text: text}
		m.saves = append(m.saves, save)
		w.update(threadPageActionMsg{act: act})
		state := w.outcomeOf(act.ID, before)
		if state != gui.Pending {
			m.saves = slices.DeleteFunc(m.saves, func(s *swEditSave) bool { return s == save })
		} else if !shown {
			w.fault = fmt.Sprintf("slk took the page's edit of %s/%s/%s, a message of a place slk does not show (he is in %s)", t.TeamID, t.ChannelID, t.MessageTS, w.placeName())
		}
		return fmt.Sprintf("in the page he saves an edit of %s as %q: slk says %s", t.MessageTS, text, state), true
	}
	return "", false
}

func swPanelName(p Panel) string {
	switch p {
	case PanelMessages:
		return "the conversation"
	case PanelThread:
		return "the thread"
	case PanelSidebar:
		return "the sidebar"
	}
	return "the rail"
}

func (w *swWorld) placeName() string {
	m := w.model
	if m.thread != nil {
		return swPlace(m.team, m.conv[m.team], "") + " with the thread " + m.thread.ts
	}
	return swPlace(m.team, m.conv[m.team], "")
}

// pageBox is the box of the page's the move types in or sends from: the
// thread's or the conversation's, of the place the page last saw.
func (w *swWorld) pageBox(pick int) (key core.DraftKey, thread, ok bool) {
	p := &w.page
	if !p.looked {
		return key, false, false
	}
	if p.thread != nil && pick%2 == 0 {
		return core.DraftKey{TeamID: p.team, ChannelID: p.thread.channel, ThreadTS: p.thread.ts}, true, true
	}
	return core.DraftKey{TeamID: p.team, ChannelID: p.conv}, false, true
}

// outcomeOf is where slk says the page's action id stands, "" when it
// kept no outcome for it since before.
func (w *swWorld) outcomeOf(id string, before int) gui.OutcomeState {
	out := w.app.threadPage.outcomes
	for i := len(out) - 1; i >= 0; i-- {
		if out[i].ID == id {
			return out[i].State
		}
	}
	_ = before
	return ""
}

// pageSend posts the page's send of key's box and says what the model
// makes of slk's answer: slk may take it only when the page sends, from
// the place slk shows, exactly what slk's box holds; then it is a send
// of his like the Enter key's.
func (w *swWorld) pageSend(act gui.Action, key core.DraftKey, thread, again bool) string {
	a, m := w.app, w.model
	text := ""
	broadcast := false
	switch args := act.Args.(type) {
	case *gui.Reply:
		text, broadcast = args.Text, args.Broadcast
	case *gui.ChannelMessage:
		text = args.Text
	}
	held, _ := a.pageDraftText(key)
	here := key == m.key(thread) && (!thread || m.thread != nil)
	took := a.threadPage.took(act.ID)
	// As with the page's edit, the model names the send first, so the
	// call slk makes for it finds it; it is taken back when slk refuses.
	s := &swSend{team: w.callTeam(), channel: key.ChannelID, thread: key.ThreadTS, text: text, words: m.boxes[key], broadcast: broadcast}
	s.since = w.slack.stamp()
	m.sends = append(m.sends, s)
	before := len(m.sends)
	w.update(threadPageActionMsg{act: act})
	state := w.outcomeOf(act.ID, 0)
	_ = before
	said := fmt.Sprintf("in the page he sends %q from the box of %s", text, swKeyName(key))
	if again {
		said = fmt.Sprintf("the page posts its last send again, under the same id %s", act.ID)
	}
	if took || state != gui.Pending {
		m.sends = slices.DeleteFunc(m.sends, func(x *swSend) bool { return x == s })
		if took {
			w.reached["the page's send posted twice under one id"]++
			return said + ": slk took that id already"
		}
		w.reached["a page send slk refused"]++
		return said + fmt.Sprintf(": slk says %q", w.reasonOf(act.ID))
	}
	switch {
	case !here:
		w.fault = fmt.Sprintf("slk took the page's send to %s while he is in %s: a send from the page goes only to the place slk shows", swKeyName(key), w.placeName())
	case held != text:
		w.fault = fmt.Sprintf("slk took the page's send of %q while its own box for %s held %q: slk sends only what its box holds", text, swKeyName(key), held)
	case m.editingIn(PanelThread) && thread, m.editingIn(PanelMessages) && !thread:
		w.fault = fmt.Sprintf("slk took the page's send to %s while the terminal edits a message in that box", swKeyName(key))
	}
	w.leaves(key)
	if thread {
		m.broadcast = false
	}
	w.reached["a page send slk took"]++
	return said + ": slk takes it"
}

func (w *swWorld) reasonOf(id string) string {
	out := w.app.threadPage.outcomes
	for i := len(out) - 1; i >= 0; i-- {
		if out[i].ID == id {
			return out[i].Reason
		}
	}
	return ""
}

// carriesSentText says whether the list of the drafts that load answered
// holds, for some conversation, a word he has sent since: the list that
// must not put it back in the box.
func (w *swWorld) carriesSentText(load *swCall) bool {
	drafts, _ := load.result.([]core.Draft)
	for _, d := range drafts {
		words, _ := swWords(d.Text)
		for _, s := range w.model.sends {
			if s.terminal && s.team == d.Key.TeamID && s.channel == d.Key.ChannelID && s.thread == d.Key.ThreadTS &&
				slices.ContainsFunc(words, func(word string) bool { return slices.Contains(s.words, word) }) {
				return true
			}
		}
	}
	return false
}

// carriedByLists is the words of key's draft in the lists of the drafts
// Slack has answered and slk has not heard yet.
func (w *swWorld) carriedByLists(key core.DraftKey) (words []string) {
	for _, ans := range w.answers {
		drafts, _ := ans.call.result.([]core.Draft)
		for _, d := range drafts {
			if ans.call.kind == "load" && d.Key == key {
				more, _ := swWords(d.Text)
				words = append(words, more...)
			}
		}
	}
	return words
}

// leaves empties key's box in the model: he sent its words or deleted
// them.
func (w *swWorld) leaves(key core.DraftKey) { delete(w.model.boxes, key) }

// observePlace takes from the App what a move of his did to the thread
// and the edit, which the model does not predict: a switch of
// conversation closes the thread, and a move away ends an edit, which
// he sees. Where he is (workspace, conversation, which thread) the
// model predicts, and checkPlace compares.
func (w *swWorld) observePlace() {
	a, m := w.app, w.model
	if !a.threadVisible {
		m.thread = nil
		m.broadcast = false
	}
	if !a.editing.IsActive() {
		m.edit = nil
	}
}

// switchTo is the switch to team reaching slk: WorkspaceSwitchedMsg,
// then the conversation it restores.
func (w *swWorld) switchTo(team string) {
	m := w.model
	m.team = team
	w.router = team
	w.update(WorkspaceSwitchedMsg{TeamID: team, TeamName: team, UserID: swUser, Channels: swSidebar(team)})
	w.observePlace()
	w.page.looked = false // the page reloads on a switch of workspace
}

// modelAnswer is what an answer reaching slk does to where his words
// must be.
func (w *swWorld) modelAnswer(ans swAnswer) {
	m, c := w.model, ans.call
	switch c.kind {
	case "post":
		if c.send == nil {
			return
		}
		c.send.heard = true
		conv := core.DraftKey{TeamID: c.send.team, ChannelID: c.send.channel}
		defer func() {
			if !m.onItsWayFrom(conv) {
				// None is the echo of a send still to be answered: slk
				// hears each again, as a message the socket brings.
				kept := m.echoes[conv]
				delete(m.echoes, conv)
				for _, e := range kept {
					w.modelOwnMessage(conv, e)
				}
			}
		}()
		if c.took == swOK {
			ts, _ := c.result.(string)
			m.echoes[conv] = slices.DeleteFunc(m.echoes[conv], func(e swEchoKept) bool { return e.ts == ts })
			return
		}
		w.reached["a send answered with an error"]++
		if c.took == swTakenThenError {
			w.reached["a send Slack took and answered with an error"]++
		}
		if i := slices.IndexFunc(m.echoes[conv], func(e swEchoKept) bool { return e.thread == c.send.thread && e.text == c.text }); i >= 0 {
			// The echo showed that Slack has the message: slk hears the
			// error as Slack's answer that it took it.
			m.echoes[conv] = slices.Delete(m.echoes[conv], i, i+1)
			w.reached["a send answered with an error whose echo came first"]++
			return
		}
		if w.shownPost(c.send) != nil {
			// slk shows the message already: the same.
			w.reached["a send answered with an error whose message slk shows already"]++
			return
		}
		m.failed = append(m.failed, c.send)
		key := core.DraftKey{TeamID: c.send.team, ChannelID: c.send.channel, ThreadTS: c.send.thread}
		if c.send.terminal {
			// Reported as failed, with his text kept: back in its box.
			for _, word := range c.send.words {
				if !slices.Contains(c.send.landed, word) {
					m.boxes[key] = append(m.boxes[key], word)
				}
			}
			return
		}
		// The page's box gets the text back in the page, which this walk
		// does not run. slk stopped following Slack's draft of the
		// conversation when the page sent, and Slack still holds it as
		// it last was saved: the next list of the drafts puts that text
		// in slk's box, the sent text or an older one.
		m.forgot[key] = true
	case "edit":
		if c.save != nil {
			c.save.heard = true
		}
		// The answer to a save from the page leaves the terminal's edit
		// of the same message alone.
		if m.edit == nil || m.edit.channel != c.channel || m.edit.ts != c.ts || c.save == nil || !c.save.terminal {
			return
		}
		failed := c.took != swOK
		if failed {
			w.reached["an edit answered with an error"]++
		}
		// An answer names the message, not the save: while another save
		// of the message is on its way slk cannot tell whose it is.
		others := slices.ContainsFunc(m.saves, func(s *swEditSave) bool {
			return s.terminal && !s.heard && s.channel == c.channel && s.ts == c.ts
		})
		if others {
			w.reached["an edit answered while another save of it is on its way"]++
		}
		// The edit closes when Slack took a save and the box holds what
		// this edit last saved. Otherwise it stays open with his text:
		// refused, typed on after Enter, or begun again since the save.
		// An answer names the message and not the save, so after an
		// error slk cannot tell which save Slack took, and the edit
		// stays open until he presses Enter again.
		if failed {
			m.edit.refused = true
		}
		if failed || others || m.edit.refused || m.edit.saved == nil || !swSame(m.edit.words, m.edit.saved) {
			return
		}
		m.edit = nil
	}
}

// modelEcho is what a message of his coming in on the socket does to
// where his words must be. slk hears it only for the workspace he is
// in, and not once Slack's answer named the message. The text of a
// failed send of another workspace stays in its box until he is back
// there and slk shows the message (modelShown).
func (w *swWorld) modelEcho(p *swPost) {
	m := w.model
	if p.by != w || m.team != p.team || (p.send != nil && p.send.heard && !p.failed) {
		return
	}
	w.modelOwnMessage(core.DraftKey{TeamID: p.team, ChannelID: p.channel}, swEchoKept{p.thread, p.text, p.ts})
}

// modelOwnMessage is slk hearing a message of his in the conversation
// conv. It shows slk that Slack has the message. While a send that reads
// as it does is on its way from its conversation and thread, it is that
// send's: slk keeps it for the send's answer. Otherwise a send of the
// same text from the same place that was answered with an error landed
// after all, and the text that was put back leaves the box again; what
// he typed there since stays. Nor does it come back with a send made
// from the box since, if Slack refuses that. Otherwise, while any send is on its way
// from the conversation, slk keeps the message for that send's answer.
func (w *swWorld) modelOwnMessage(conv core.DraftKey, e swEchoKept) {
	m := w.model
	same := func(s *swSend) bool {
		return s.team == conv.TeamID && s.channel == conv.ChannelID && s.thread == e.thread && s.call != nil && s.call.text == e.text
	}
	i := slices.IndexFunc(m.failed, same)
	if slices.ContainsFunc(m.sends, func(s *swSend) bool { return !s.heard && same(s) }) || (i < 0 && m.onItsWayFrom(conv)) {
		m.echoes[conv] = append(m.echoes[conv], e)
		return
	}
	if i < 0 {
		return
	}
	s := m.failed[i]
	m.failed = slices.Delete(m.failed, i, i+1)
	w.reached["an echo that came after its send was answered with an error"]++
	w.modelLanded(s)
}

// modelLanded is slk learning that Slack has the message of s, a send
// answered with an error: the text that was put back leaves the box
// again, and what he typed there since stays. Nor does it come back
// with a send made from the box since, if Slack refuses that.
func (w *swWorld) modelLanded(s *swSend) {
	m := w.model
	if !s.terminal {
		return
	}
	key := core.DraftKey{TeamID: s.team, ChannelID: s.channel, ThreadTS: s.thread}
	m.boxes[key] = slices.DeleteFunc(m.boxes[key], func(word string) bool { return slices.Contains(s.words, word) })
	for _, later := range m.sends {
		if !later.heard && later.terminal && later.team == s.team && later.channel == s.channel && later.thread == s.thread {
			later.landed = append(later.landed, s.words...)
		}
	}
}

// restart is slk quit and started again: the calls on their way land,
// the drafts slk had not saved are saved as cmd/slk's quit does
// (shutdown: flushDrafts, then takeSentTextOutOfDrafts), and a new App
// lists the drafts of each workspace, the active one's first and the
// other's when he switches to it.
//
// A send answered with an error whose message Slack has, and nothing
// showed slk yet, is found at quit: slk asks Slack for his messages
// since the send, and the text leaves the box before the new slk gets
// it as a draft. Slack answers every such read here; a read that fails
// or is late keeps the text (TestQuit_AReadThatFailsKeepsTheText and
// TestQuit_AReadThatIsLateKeepsTheText).
func (w *swWorld) restart() {
	w.letAllIn()
	m := w.model
	// A save Slack refuses because the draft was sent is made again at
	// once, and the App is told (cmd/slk's saveAtQuit).
	var sent []core.DraftKey
	flush := func(changes []core.DraftChange) {
		for _, ch := range changes {
			c := &swCall{kind: "save", key: ch.Key, team: ch.Key.TeamID, text: ch.Text}
			if ch.Text == "" {
				c.kind = "discard"
			}
			if err, _ := w.slack.take(w, c, swOK).(error); errors.Is(err, core.ErrDraftSent) {
				sent = append(sent, ch.Key)
				w.slack.take(w, c, swOK)
			}
		}
	}
	flush(w.app.UnsyncedDrafts())
	w.app.DraftsSentBeforeQuit(sent)
	for _, s := range slices.Clone(m.failed) {
		if s.terminal && s.call != nil && len(w.slack.hisSince(core.DraftKey{TeamID: s.team, ChannelID: s.channel, ThreadTS: s.thread}, s.since, s.call.text)) > 0 {
			w.reached["a send answered with an error whose message Slack has, found at quit"]++
			w.modelLanded(s)
		}
	}
	flush(w.app.DraftsLessSentText(time.Minute, func(key core.DraftKey, since string) ([]messages.MessageItem, error) {
		return w.slack.hisSince(key, since, ""), nil
	}))
	m.thread, m.edit, m.broadcast = nil, nil, false
	m.echoes, m.failed = map[core.DraftKey][]swEchoKept{}, nil // the new slk holds no echo and no failed send
	for _, save := range m.saves {
		save.heard = true // the new slk waits for no answer
	}
	w.page = swPage{}
	w.device = draftmodel.NewDevice()
	w.router = m.team
	w.stopPage()
	w.boot()
	home := m.team
	for _, team := range swTeams {
		if team != home {
			m.conv[team] = swConvs[team][0] // a new slk shows a workspace's first conversation

			w.switchTo(team)
			w.letAllIn()
		}
	}
	w.switchTo(home)
	w.letAllIn()
}

// ---- the sentences ----

// check is every sentence that must hold after each move, "" when all
// do.
func (w *swWorld) check() string {
	if w.fault != "" {
		return w.fault
	}
	for _, c := range []func() string{w.checkPlace, w.checkBoxes, w.checkEdit, w.checkCalls} {
		if why := c(); why != "" {
			return why
		}
	}
	return ""
}

// checkPlace: the box he sees is the box of the place he is in. slk
// shows the workspace, the conversation and the thread he opened, and
// each of its two boxes is bound to that conversation and that thread,
// so what Enter would send goes where he looks.
func (w *swWorld) checkPlace() string {
	a, m := w.app, w.model
	if a.activeTeamID != m.team || a.activeChannelID != m.conv[m.team] {
		return fmt.Sprintf("he is in %s and slk shows %s", swPlace(m.team, m.conv[m.team], ""), swPlace(a.activeTeamID, a.activeChannelID, ""))
	}
	if (m.thread != nil) != a.threadVisible {
		return fmt.Sprintf("the model's thread is %v and slk's thread panel is open: %v", m.thread, a.threadVisible)
	}
	if m.thread != nil && (a.threadPanel.ChannelID() != m.thread.channel || a.threadPanel.ThreadTS() != m.thread.ts) {
		return fmt.Sprintf("he opened the thread %s/%s and slk's panel shows %s/%s", m.thread.channel, m.thread.ts, a.threadPanel.ChannelID(), a.threadPanel.ThreadTS())
	}
	want := m.key(false)
	if got, ok := swBound(a.compose.Slots()); !ok || got != want {
		return fmt.Sprintf("he is in %s and the conversation's box is the box of %s (bound: %v): Enter there would send to a place he does not see", swKeyName(want), swKeyName(got), ok)
	}
	got, ok := swBound(a.threadCompose.Slots())
	if m.thread == nil {
		if ok {
			return fmt.Sprintf("no thread is open and the thread's box is still the box of %s", swKeyName(got))
		}
		return ""
	}
	if want := m.key(true); !ok || got != want {
		return fmt.Sprintf("he has the thread %s open and the thread's box is the box of %s (bound: %v)", swKeyName(want), swKeyName(got), ok)
	}
	return ""
}

// swBound is the conversation a composer's visible box belongs to.
func swBound(slots []compose.Slot) (core.DraftKey, bool) {
	for _, s := range slots {
		if s.Visible {
			return core.DraftKey{TeamID: s.TeamID, ChannelID: s.ChannelID, ThreadTS: s.ThreadTS}, true
		}
	}
	return core.DraftKey{}, false
}

// checkBoxes: text he typed and did not send is in exactly one place,
// the box of the conversation he typed it in. No word is lost, none
// shows in another conversation's box, and no sent word comes back.
func (w *swWorld) checkBoxes() string {
	a, m := w.app, w.model
	got := map[core.DraftKey]string{}
	for thread, c := range map[bool][]compose.Slot{false: a.compose.Slots(), true: a.threadCompose.Slots()} {
		for _, s := range c {
			key := core.DraftKey{TeamID: s.TeamID, ChannelID: s.ChannelID, ThreadTS: s.ThreadTS}
			if (key.ThreadTS != "") != thread {
				return fmt.Sprintf("the box of %s is held by the wrong composer (thread composer: %v)", swKeyName(key), thread)
			}
			text := s.Text
			if s.Visible && a.editing.IsActive() && (s.ThreadTS != "") == (a.editing.Panel() == PanelThread) {
				text = a.editing.StashedDraft() // the draft the edit put aside
			}
			got[key] = text
		}
	}
	keys := map[core.DraftKey]bool{}
	for k := range got {
		keys[k] = true
	}
	for k := range m.boxes {
		keys[k] = true
	}
	for k := range w.slack.drafts {
		keys[k] = true
	}
	var names []core.DraftKey
	for k := range keys {
		names = append(names, k)
	}
	slices.SortFunc(names, func(x, y core.DraftKey) int { return strings.Compare(swKeyName(x), swKeyName(y)) })
	for _, k := range names {
		words, ok := swWords(got[k])
		if !ok {
			return fmt.Sprintf("the box of %s holds %q, which is not only words he typed", swKeyName(k), got[k])
		}
		// A word in limbo that is in the box came back, and is his text
		// again; one Slack's draft no longer holds cannot come back.
		atSlack, _ := swWords(w.slack.drafts[k].text)
		if _, held := w.slack.drafts[k]; held && m.forgot[k] {
			// A draft slk stopped following for a send of the page's that
			// then failed stays at Slack, and its words may come back.
			for _, word := range atSlack {
				if !slices.Contains(m.boxes[k], word) && !slices.Contains(m.limbo[k], word) {
					m.limbo[k] = append(m.limbo[k], word)
					w.reached["Slack holds a draft slk does not know, of text he sent or deleted"]++
				}
			}
		}
		// The same for a list Slack answered before the send that then
		// failed, which slk has yet to hear: it carries the draft as it
		// was.
		carried := w.carriedByLists(k)
		if m.forgot[k] {
			for _, word := range carried {
				if !slices.Contains(m.boxes[k], word) && !slices.Contains(m.limbo[k], word) {
					m.limbo[k] = append(m.limbo[k], word)
				}
			}
		}
		var limbo []string
		for _, word := range m.limbo[k] {
			switch {
			case slices.Contains(words, word):
				if !slices.Contains(m.boxes[k], word) {
					m.boxes[k] = append(m.boxes[k], word)
					w.reached["a word in limbo came back to its box"]++
				}
			case slices.Contains(atSlack, word), slices.Contains(carried, word):
				limbo = append(limbo, word)
			}
		}
		m.limbo[k] = limbo
		if !swSame(words, m.boxes[k]) {
			return fmt.Sprintf("the box of %s holds %v, and what he typed there and neither sent nor deleted is %v%s", swKeyName(k), words, swSorted(m.boxes[k]), w.whereAre(words, m.boxes[k]))
		}
	}
	return ""
}

func swSorted(s []string) []string {
	s = slices.Clone(s)
	sort.Strings(s)
	if s == nil {
		s = []string{}
	}
	return s
}

// whereAre says, for the words a box has too many or too few of, what
// became of each.
func (w *swWorld) whereAre(got, want []string) string {
	var out []string
	for _, word := range got {
		if !slices.Contains(want, word) {
			out = append(out, fmt.Sprintf("%s should not be there (%s)", word, w.fate(word)))
		}
	}
	for _, word := range want {
		if !slices.Contains(got, word) {
			out = append(out, fmt.Sprintf("%s is gone", word))
		}
	}
	return ": " + strings.Join(out, "; ")
}

// fate is what the model knows became of word.
func (w *swWorld) fate(word string) string {
	for _, s := range w.model.sends {
		if slices.Contains(s.words, word) {
			return "he sent it to " + swPlace(s.team, s.channel, s.thread)
		}
	}
	for k, words := range w.model.boxes {
		if slices.Contains(words, word) {
			return "it belongs in the box of " + swKeyName(k)
		}
	}
	return "he deleted it"
}

// checkEdit: an edit stays the edit of the message he began it on, and
// its box holds that message's text and what he typed into it.
func (w *swWorld) checkEdit() string {
	a, m := w.app, w.model
	if a.editing.IsActive() != (m.edit != nil) {
		if m.edit != nil {
			return fmt.Sprintf("his edit of %s, which holds %v, is no longer open in slk", m.edit.ts, m.edit.words)
		}
		return fmt.Sprintf("slk has an edit of %s open that he did not begin", a.editing.TS())
	}
	if m.edit == nil {
		return ""
	}
	if a.editing.ChannelID() != m.edit.channel || a.editing.TS() != m.edit.ts || a.editing.Panel() != m.edit.panel {
		return fmt.Sprintf("he edits %s/%s and slk's edit is of %s/%s", m.edit.channel, m.edit.ts, a.editing.ChannelID(), a.editing.TS())
	}
	c := &a.compose
	if m.edit.panel == PanelThread {
		c = &a.threadCompose
	}
	if words, ok := swWords(c.Value()); !ok || !swSame(words, m.edit.words) {
		return fmt.Sprintf("the edit of %s holds %q, and he made it %v", m.edit.ts, c.Value(), swSorted(m.edit.words))
	}
	return ""
}

// checkCalls: a send reaches Slack exactly once, in the conversation or
// thread he was in when he pressed, with the text his box held; an edit
// goes to the message he began it on and never becomes a new message.
// Every call slk has made is one send or one save of his, and each of
// those has made its one call.
func (w *swWorld) checkCalls() string {
	m := w.model
	made := 0
	for _, s := range m.sends {
		c := s.call
		if c == nil {
			return fmt.Sprintf("he sent %q to %s and slk made no call for it", s.text, swPlace(s.team, s.channel, s.thread))
		}
		made++
		if c.team != s.team || c.channel != s.channel || c.thread != s.thread || c.text != s.text || c.broadcast != s.broadcast {
			return fmt.Sprintf("he sent %q to %s (also to the channel: %v) and slk's call is: %s", s.text, swPlace(s.team, s.channel, s.thread), s.broadcast, c)
		}
	}
	edits := 0
	for _, s := range m.saves {
		c := s.call
		if c == nil {
			return fmt.Sprintf("he saved an edit of %s/%s/%s as %q and slk made no call for it", s.team, s.channel, s.ts, s.text)
		}
		edits++
		if c.team != s.team || c.channel != s.channel || c.ts != s.ts || c.text != s.text {
			return fmt.Sprintf("he saved an edit of %s/%s/%s as %q and slk's call is: %s", s.team, s.channel, s.ts, s.text, c)
		}
	}
	var posts, saves []string
	for _, c := range w.made {
		switch {
		case c.kind == "post" && c.send == nil:
			posts = append(posts, c.String())
		case c.kind == "edit" && c.save == nil:
			saves = append(saves, c.String())
		}
	}
	if len(posts) > 0 {
		return fmt.Sprintf("slk made a call no send of his explains (he made %d sends): %s", made, strings.Join(posts, "; "))
	}
	if len(saves) > 0 {
		return fmt.Sprintf("slk made an edit call no save of his explains (he made %d): %s", edits, strings.Join(saves, "; "))
	}
	// What Slack took is what the calls it let in say, once each.
	took := 0
	for _, s := range m.sends {
		if s.call.answered && s.call.took != swRefused {
			took++
		}
	}
	mine := 0
	for _, p := range w.slack.posts {
		if p.by == w {
			mine++
		}
	}
	if mine != took {
		return fmt.Sprintf("Slack holds %d messages of this slk's and took %d of his sends", mine, took)
	}
	return ""
}

// checkQuiet is what must hold once slk waits for nothing and the draft
// tick has run its course: Slack's draft of every conversation is what
// its box holds, so a restart or another slk finds his text and none he
// sent; no message still shows as sending; and the page was told where
// every send of its own stands.
func (w *swWorld) checkQuiet() string {
	a, m := w.app, w.model
	keys := map[core.DraftKey]bool{}
	for k := range m.boxes {
		keys[k] = true
	}
	for k := range w.slack.drafts {
		keys[k] = true
	}
	var names []core.DraftKey
	for k := range keys {
		names = append(names, k)
	}
	slices.SortFunc(names, func(x, y core.DraftKey) int { return strings.Compare(swKeyName(x), swKeyName(y)) })
	for _, k := range names {
		if m.forgot[k] {
			// A send from here failed and slk stopped following Slack's
			// draft of it (the known breach of a failed send): the two
			// may differ until he types there again.
			continue
		}
		words, ok := swWords(w.slack.drafts[k].text)
		words = slices.DeleteFunc(words, func(word string) bool { return slices.Contains(m.limbo[k], word) })
		if !ok || !swSame(words, m.boxes[k]) {
			return fmt.Sprintf("with slk at rest, Slack's draft of %s holds %v and its box holds %v%s", swKeyName(k), words, swSorted(m.boxes[k]), w.whereAre(words, m.boxes[k]))
		}
	}
	for _, msg := range a.messagepane.Messages() {
		if strings.HasPrefix(msg.TS, "local:") {
			return fmt.Sprintf("with slk at rest, the conversation still shows %q as sending", msg.Text)
		}
	}
	for _, msg := range a.threadPanel.Replies() {
		if a.threadVisible && strings.HasPrefix(msg.TS, "local:") {
			return fmt.Sprintf("with slk at rest, the thread still shows %q as sending", msg.Text)
		}
	}
	for _, o := range a.threadPage.outcomes {
		if o.State == gui.Pending {
			return fmt.Sprintf("with slk at rest, the page's action %s still waits for its answer", o.ID)
		}
	}
	return ""
}

// checkShown: a message Slack took shows in its conversation once. It
// is checked when every answer and every echo has come. A message whose
// echo the socket lost shows once slk has loaded its conversation or
// thread again.
func (w *swWorld) checkShown() string {
	a, m := w.app, w.model
	times := func(list []messages.MessageItem, ts string) (n int) {
		for _, msg := range list {
			if msg.TS == ts {
				n++
			}
		}
		return n
	}
	for i, p := range w.slack.posts {
		if p.by != w || p.team != m.team {
			continue
		}
		type pane struct {
			name string
			n    int
			held int
		}
		var panes []pane
		if p.channel == m.conv[m.team] && (p.thread == "" || p.broadcast) {
			panes = append(panes, pane{"the conversation " + swPlace(m.team, p.channel, ""), times(a.messagepane.Messages(), p.ts), w.paneHeld})
		}
		if m.thread != nil && p.channel == m.thread.channel && p.thread == m.thread.ts {
			panes = append(panes, pane{"the thread " + swPlace(m.team, p.channel, p.thread), times(a.threadPanel.Replies(), p.ts), w.threadHeld})
		}
		for _, in := range panes {
			if in.n > 1 || (in.n == 0 && (!p.lost || i < in.held)) {
				return fmt.Sprintf("with every answer and echo heard, %s shows the message %q, which Slack took, %d times", in.name, p.text, in.n)
			}
		}
	}
	return ""
}

// checkSentOnce: a message Slack holds is not also text in a box he can
// press Enter in. It is checked with slk at rest, and asks the model
// nothing: it reads the messages Slack took and the boxes slk has. Text
// that is in both goes out a second time when he presses Enter. A box
// that is not on screen may hold such text, when nothing has shown slk
// that Slack has the message; to press Enter there he opens its
// conversation or its thread first, so the walk does, and looks then.
func (w *swWorld) checkSentOnce() string {
	a := w.app
	holds := func() (p swPost, box core.DraftKey, word string, ok bool) {
		for _, p := range w.slack.posts {
			if p.by != w {
				continue
			}
			sent, _ := swWords(p.text)
			for _, slots := range [][]compose.Slot{a.compose.Slots(), a.threadCompose.Slots()} {
				for _, s := range slots {
					held, _ := swWords(s.Text)
					for _, word := range sent {
						if slices.Contains(held, word) {
							return p, core.DraftKey{TeamID: s.TeamID, ChannelID: s.ChannelID, ThreadTS: s.ThreadTS}, word, true
						}
					}
				}
			}
		}
		return p, box, "", false
	}
	for range 16 {
		p, box, word, ok := holds()
		if !ok {
			return ""
		}
		if box == w.model.key(box.ThreadTS != "") && (box.ThreadTS == "" || w.model.thread != nil) {
			return fmt.Sprintf("with slk at rest, Slack holds the message %q of %s, and the box of %s holds %s: Enter there sends it a second time", p.text, p.where(), swKeyName(box), word)
		}
		w.goTo(box)
		w.reached["a box with text of a message Slack holds, opened"]++
		if why := w.check(); why != "" {
			return fmt.Sprintf("after he opens %s: %s", swKeyName(box), why)
		}
	}
	return "the walk could not open every box that holds text of a message Slack holds"
}

// goTo opens the conversation, and the thread, of box, as he does to
// type there, and lets slk come to rest.
func (w *swWorld) goTo(box core.DraftKey) {
	m := w.model
	if w.router != m.team {
		w.switchTo(w.router)
	}
	if m.team != box.TeamID {
		w.switchTo(box.TeamID)
	}
	if m.conv[m.team] != box.ChannelID {
		w.do(swMove{kind: swOpenConv, a: slices.Index(swConvs[m.team], box.ChannelID)})
	}
	if box.ThreadTS != "" {
		w.do(swMove{kind: swOpenThread})
	}
	w.letAllIn()
}

// rest brings slk to rest: every call lands, every answer and echo is
// heard, and in each workspace the draft tick runs until it saves
// nothing more. He ends where he was.
func (w *swWorld) rest() {
	w.letAllIn()
	for i := range w.slack.posts {
		if p := &w.slack.posts[i]; !p.echoed {
			w.do(swMove{kind: swEcho})
		}
	}
	if why := w.checkShown(); why != "" && w.fault == "" {
		w.fault = why
	}
	if w.router != w.model.team {
		w.switchTo(w.router)
	}
	home := w.model.team
	teams := append(slices.DeleteFunc(slices.Clone(swTeams), func(t string) bool { return t == home }), home)
	for _, team := range teams {
		if team != w.model.team {
			w.switchTo(team)
		}
		for range 4 {
			w.letAllIn()
			w.clock = w.clock.Add(2 * time.Minute)
			w.update(draftTickMsg{})
		}
		w.letAllIn()
	}
}

// ---- the run ----

// swRun is one run's result.
type swRun struct {
	said    []string // what each move did
	failed  string   // the sentence that broke, "" when none did
	at      int      // the move it broke at
	reached map[string]int
}

// sendWalkRun makes moves on a new world and checks the sentences after
// each; with every move made it brings slk to rest and checks what must
// hold then.
func sendWalkRun(t testing.TB, moves []swMove, known map[string]bool) swRun {
	return sendWalkRunWith(t, moves, known, swPageServed)
}

func sendWalkRunWith(t testing.TB, moves []swMove, known map[string]bool, page swPageUse) swRun {
	w := newSendWorldWith(t, newSendSlack(), known, page)
	defer w.close()
	run := swRun{reached: w.reached, at: -1}
	if why := w.check(); why != "" {
		run.failed = "before any move: " + why
		return run
	}
	for i, mv := range moves {
		said, ok := w.do(mv)
		if !ok {
			continue
		}
		run.said = append(run.said, said)
		if why := w.check(); why != "" {
			run.failed, run.at = why, i
			return run
		}
	}
	w.rest()
	run.said = append(run.said, "slk comes to rest: every call lands, every answer is heard, the draft tick runs in each workspace")
	if why := w.check(); why != "" {
		run.failed, run.at = why, len(moves)
		return run
	}
	if why := w.checkQuiet(); why != "" {
		run.failed, run.at = why, len(moves)
		return run
	}
	if why := w.checkSentOnce(); why != "" {
		run.failed, run.at = why, len(moves)
	}
	return run
}

// close lets the commands still at Slack's door end, so no goroutine
// outlives the run.
func (w *swWorld) close() {
	for _, c := range w.parked {
		c.release <- errSlack
	}
	w.parked = nil
	w.stopPage()
}

func (w *swWorld) stopPage() {
	if s := w.app.threadPage.server; s != nil {
		s.Close()
	}
}

func swMoves(seed int64, steps int) []swMove {
	rng := rand.New(rand.NewSource(seed))
	var moves []swMove
	if seed%2 == 0 {
		moves = slices.Clone(swSceneSavedDraft)
	}
	for len(moves) < steps {
		moves = append(moves, swDraw(rng))
	}
	return moves
}

// swSceneSavedDraft is how every second run begins: a draft of the first
// conversation that Slack holds, and him typing on. The cases that need
// one (a list that carries text he sent, a draft discarded) are rare
// from an empty start.
var swSceneSavedDraft = []swMove{
	{kind: swInsert}, {kind: swType}, {kind: swTick}, {kind: swTick},
	{kind: swLetIn, call: "save"}, {kind: swDeliver, call: "save"},
}

// swShrink is the shortest run of moves that still breaks a sentence:
// it drops ever smaller runs of moves while the rest still fails.
func swShrink(t testing.TB, moves []swMove, known map[string]bool) []swMove {
	fails := func(ms []swMove) bool { return sendWalkRun(t, ms, known).failed != "" }
	for chunk := len(moves) / 2; chunk >= 1; chunk /= 2 {
		for i := 0; i+chunk <= len(moves); {
			without := slices.Concat(moves[:i], moves[i+chunk:])
			if fails(without) {
				moves = without
			} else {
				i += chunk
			}
		}
	}
	return moves
}

// sendWalkFailure is a failed run as a person reads it: the seed, the
// command, the shortest run, and the sentence.
func sendWalkFailure(t testing.TB, seed int64, steps int, moves []swMove, known map[string]bool) string {
	first := sendWalkRun(t, moves, known)
	if first.failed == "" {
		return ""
	}
	if first.at >= 0 && first.at < len(moves) {
		moves = moves[:first.at+1]
	}
	short := swShrink(t, moves, known)
	run := sendWalkRun(t, short, known)
	var b strings.Builder
	fmt.Fprintf(&b, "send walk, seed %d, failed at move %d of %d. Run it again with: tools/go.sh test ./internal/ui/ -run TestSendWalk_HisWordsAreWhereTheModelSays -sendwalk.seed=%d -sendwalk.steps=%d\n", seed, first.at+1, steps, seed, steps)
	fmt.Fprintf(&b, "The shortest run that still fails (%d moves):\n", len(run.said))
	for i, s := range run.said {
		fmt.Fprintf(&b, "  %2d. %s\n", i+1, s)
	}
	fmt.Fprintf(&b, "Then: %s\n", run.failed)
	return b.String()
}

func sendWalkKnownAll() map[string]bool {
	known := map[string]bool{}
	for name := range sendWalkKnown {
		known[name] = true
	}
	return known
}

// TestSendWalk_HisWordsAreWhereTheModelSays is the walk: for each seed,
// random moves of his and of Slack's on the real App, with the
// sentences checked after each.
func TestSendWalk_HisWordsAreWhereTheModelSays(t *testing.T) {
	seeds, steps, count := []int64{}, sendWalkGateSteps, sendWalkGateSeeds
	if *sendWalkSeeds != 0 {
		count = *sendWalkSeeds
	}
	for s := int64(1); s <= int64(count); s++ {
		seeds = append(seeds, s)
	}
	if *sendWalkSeed != 0 {
		seeds = []int64{*sendWalkSeed}
	}
	if *sendWalkSteps != 0 {
		steps = *sendWalkSteps
	}
	reached := map[string]int{}
	for _, seed := range seeds {
		moves := swMoves(seed, steps)
		run := sendWalkRun(t, moves, sendWalkKnownAll())
		if run.failed != "" {
			t.Fatal(sendWalkFailure(t, seed, steps, moves, sendWalkKnownAll()))
		}
		for k, n := range run.reached {
			reached[k] += n
		}
	}
	if *sendWalkSeed == 0 && *sendWalkSeeds == 0 && *sendWalkSteps == 0 {
		for _, name := range sendWalkMustReach {
			if reached[name] == 0 {
				t.Errorf("the send walk's %d seeds never reached: %s. A breach there would pass. Raise the weight of the move that leads to it (swWeights in internal/ui/sendwalk_fork_test.go) or sendWalkGateSeeds; if slk can no longer get there, take the name out of sendWalkMustReach.", count, name)
			}
		}
	}
	if testing.Verbose() {
		var names []string
		for k := range reached {
			names = append(names, k)
		}
		sort.Strings(names)
		for _, k := range names {
			t.Logf("reached %5d times: %s", reached[k], k)
		}
	}
}
