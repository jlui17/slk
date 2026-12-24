package claudesession

import (
	"encoding/json"
	"slices"
	"strings"
	"time"

	"github.com/gammons/slk/internal/pinned"
)

// ItemKind is what a transcript item shows.
type ItemKind int

const (
	// ItemPrompt is the reader's prompt (the first message included).
	ItemPrompt ItemKind = iota + 1
	// ItemText is the assistant's text.
	ItemText
	// ItemTool is one tool call, in one line: Tool and Detail.
	ItemTool
	// ItemTurnEnd closes a turn: Text says how it ended.
	ItemTurnEnd
	// ItemError is an error claude reported: an API error, a failed turn.
	ItemError
	// ItemNote is a line claude wrote that is not a JSON object.
	ItemNote
	// ItemAnswer is the reader's answer to a permission ask: Tool and
	// Detail are the ask's, Text "Allowed" or "Denied" and the reader's
	// words.
	ItemAnswer
	// ItemInfo is slk's word on the session: a change claude took late.
	ItemInfo
	// ItemWorkEnd is the end of work in the background (work.go): Text
	// says what ended and how, Detail what it was, WorkKind which kind of
	// work it was, Failed that it failed.
	ItemWorkEnd
	// ItemLost is where slk lost the session's process, in the middle of a
	// turn or at a question (lost.go).
	ItemLost
)

// Item is one entry of the transcript.
type Item struct {
	Kind   ItemKind
	Text   string
	Tool   string // ItemTool: the tool's name, "Bash", "Read", "slack send_message"
	Detail string // ItemTool: what it acts on, one line
	Failed bool   // ItemTool: its result was an error
	// ItemText: a text that is still coming (partial.go): claude is
	// writing it, and Text is what it has written so far. It is never
	// kept (EncodeItems).
	Coming bool `json:"-"`
	// ItemTool: it ran when the reader interrupted the turn, and was
	// stopped; it did not fail.
	Stopped bool `json:",omitempty"`
	// ItemWorkEnd: the kind of the work that ended.
	WorkKind WorkKind
	// BySlk marks an ItemPrompt slk sent by itself: the message that
	// continues a session whose turn was lost (lost.go).
	BySlk  bool
	At     time.Time
	toolID string
	// ItemTool: Claude went on after its failure (a line of its own came
	// after the call's result): no later interrupt stopped it
	// (stoppedCalls).
	settled bool
	// ItemTool, past its line (toolfacts.go): Bash's output, an edit's
	// lines and counts, TodoWrite's list.
	Output         string
	HasOutput      bool
	Added, Removed int
	Diff           string
	Todos          []Todo
	// ItemTool: the command whole, when Detail's one line is not all of
	// it (toolfacts.go).
	Whole string `json:",omitempty"`
	// ItemTurnEnd: how many items before it its turn's first item
	// stands (turn.go), 0 when slk did not see the turn start.
	Span int `json:",omitempty"`
	// ItemLost: the work the session ran in the background when slk lost
	// it, and whether slk had missed lines of it (lostwork.go).
	Work        []Work `json:",omitempty"`
	WorkUnknown bool   `json:",omitempty"`
	// ItemPrompt: what slk added to the message, as the session got it
	// after the message's own text (lostwork.go, RestartNote).
	Note string `json:",omitempty"`
}

// Ask is a permission ask claude waits on: May it run Tool on Detail?
type Ask struct {
	RequestID string
	Tool      string
	Detail    string
	At        time.Time
}

// Transcript is what slk keeps of one session, built from the host's
// events in order. Its State is the session's: Working while a turn
// runs, Asks while a permission ask is open, Following between turns,
// Stopped once no process runs it: claude exited, or slk lost it (Lost).
type Transcript struct {
	Key       string
	Folder    string
	StartedAt time.Time
	State     pinned.SessionState
	Since     time.Time
	Items     []Item
	Dropped   int // items dropped from the start, past maxItems
	// Prompts counts the reader's prompts it has had, the dropped ones
	// too: the page tells by it that a message he just sent is in the
	// transcript slk drew (session.js, placeSent). slk keeps it with the
	// items and a restored transcript counts on from it (EncodeItems): a
	// page outlives a slk that starts again, and a count that began again
	// at 0 never passed what the page had when he sent.
	Prompts int
	Asks    []Ask // open, oldest first
	Exit    *Exit // set once claude exited
	// Lost says how the session went when its process is gone and nobody
	// ended it (lost.go): State is Stopped, and Session shows it Following
	// (lost between turns) or Halted. LostQuestion is what it asked when
	// it went at a question; HaltWhy why slk does not continue it by
	// itself, "" when the loss is the reason.
	Lost         Lost
	LostQuestion string
	HaltWhy      string
	// AwaitsHost says slk restored it from its record and the claude host
	// has not yet said whether it still runs: Session shows it as the
	// record left it until the host's welcome says.
	AwaitsHost bool
	// Options is what the session runs with, as the host and claude said:
	// the names the host started it with, then claude's own words (the
	// init's model and permission mode, each turn's model, a change it
	// took). A model may be a full name, "claude-opus-5-5".
	Options Options
	// Worktree is the worktree the host started it in, "" for none.
	Worktree string
	// Unconfirmed holds the options whose change claude has not
	// answered: the panel does not show a value for them as fact.
	Unconfirmed map[Option]bool
	// Init says claude's init line came; Chrome is its claude-in-chrome
	// server's status there ("" when it lists none): Claude in Chrome is
	// on only when claude offers it.
	Init   bool
	Chrome string
	// Fast is what claude last said of fast mode, in its answer to the
	// host's initialize request and then on every init and result line
	// (a model set to one without it turns it off, a rate limit pauses
	// it): "on", "off", "cooldown", or "" before it said any.
	Fast string
	// Seen is the N of the last host event applied in the run Run: an
	// event the transcript has already seen (a replay) changes nothing.
	Seen  uint64
	Run   string
	Gen   uint64         // moves with every change
	tools map[string]int // tool_use id -> index in Items
	// echo is this slk's own prompts that the host has not yet said went
	// in (its prompt event), oldest first: their items are here already.
	echo []string
	// keptEcho is the prompt a restored transcript's kept items end
	// with, or have before the call that ran when he sent it: slk kept
	// it at the press, before its prompt event came, so the replay's
	// next event may be that prompt's (Restored).
	keptEcho string
	// What it runs in the background (work.go).
	workTrack
	// The turn that runs (turn.go).
	turnTrack
	// The text claude is writing (partial.go).
	comingTrack
}

const (
	// maxItems bounds a transcript; the oldest go first, dropKeep at a time.
	maxItems  = 1500
	dropKeep  = 100
	maxText   = 20000
	maxDetail = 160
	maxOption = 80
)

// NewTranscript is a session slk just asked the host to start, with the
// first message as its first prompt.
func NewTranscript(key, folder, first string, now time.Time) *Transcript {
	t := &Transcript{Key: key, Folder: folder, StartedAt: now, tools: map[string]int{}}
	t.turnKnown()
	t.setState(pinned.StateWorking, now)
	t.add(Item{Kind: ItemPrompt, Text: cut(first, maxText), At: now})
	t.echo = append(t.echo, first)
	return t
}

// Session is the transcript's state as the pinned thread's session.
func (t *Transcript) Session() pinned.Session {
	s := pinned.Session{State: t.State, Since: t.Since, Folder: t.Folder, StartedAt: t.StartedAt}
	switch {
	case t.ComesBack() && t.AwaitsHost:
		s.State = map[Lost]pinned.SessionState{LostIdle: pinned.StateFollowing, LostWork: pinned.StateFollowing, LostTurn: pinned.StateWorking, LostAsk: pinned.StateAsks}[t.Lost]
		s.Question, s.Connecting = t.LostQuestion, true
	case t.Asleep():
		s.State = pinned.StateFollowing
	case t.Halted():
		s.State, s.HaltSentence = pinned.StateHalted, haltSentence(t.Lost)
	}
	if a := t.OpenAsk(); a != nil {
		s.Question = "May it run " + a.Tool + ": " + a.Detail + "?"
		if a.Detail == "" {
			s.Question = "May it run " + a.Tool + "?"
		}
	}
	return s
}

// OpenAsk is the ask the reader answers next, the oldest open one; nil
// with none.
func (t *Transcript) OpenAsk() *Ask {
	if len(t.Asks) == 0 {
		return nil
	}
	return &t.Asks[0]
}

// Prompted records the reader's prompt, sent to the session. One sent
// while a call runs stands before that call: the call is the
// transcript's last item while it runs (the panel's line that says what
// runs now), so the prompt has from the start the place it keeps, and
// nothing moves it when the call is done.
func (t *Transcript) Prompted(text string, now time.Time) {
	if t.State == pinned.StateStopped {
		return
	}
	t.turnKnown()
	it := Item{Kind: ItemPrompt, Text: cut(text, maxText), At: now}
	if n := len(t.Items); t.State == pinned.StateWorking && n > 0 && t.Items[n-1].Kind == ItemTool && !t.Items[n-1].Failed {
		call := t.Items[n-1]
		t.Items[n-1] = it
		t.Prompts++
		t.add(call)
		if _, ok := t.tools[call.toolID]; ok {
			t.tools[call.toolID] = len(t.Items) - 1
		}
	} else {
		t.add(it)
	}
	t.echo = append(t.echo, text)
	t.settle(now, true)
}

// Unsent takes back the echo of a prompt of this slk's that the host
// did not take.
func (t *Transcript) Unsent(text string) {
	if i := slices.Index(t.echo, text); i >= 0 {
		t.echo = slices.Delete(t.echo, i, i+1)
	}
}

// Answered records that the host took the reader's answer to the open
// ask requestID: allow, or deny with the reader's words.
func (t *Transcript) Answered(requestID string, allow bool, words string, now time.Time) {
	for _, a := range t.Asks {
		if a.RequestID != requestID {
			continue
		}
		text := "Allowed"
		if !allow {
			text = "Denied"
			if w := strings.TrimSpace(words); w != "" {
				text += ": " + cut(w, maxText)
			}
		}
		t.add(Item{Kind: ItemAnswer, Text: text, Tool: a.Tool, Detail: a.Detail, At: now})
	}
	t.dropAsk(requestID)
	t.settle(now, true)
}

// Ended records that the session ended for a reason slk knows and the
// host did not say: it refused to start it, or slk lost the host. A
// session that has already stopped keeps its exit.
func (t *Transcript) Ended(reason string, now time.Time) {
	if t.State == pinned.StateStopped {
		return
	}
	t.Exit = &Exit{Reason: reason}
	t.Asks = nil
	t.workTrack = workTrack{} // its work ends with it
	t.setState(pinned.StateStopped, now)
}

// Failed records an act of the reader's that did not reach the session,
// in slk's words.
func (t *Transcript) Failed(words string, now time.Time) {
	t.add(Item{Kind: ItemError, Text: cut(words, maxText), At: now})
}

// Apply records one event of this session from the host.
func (t *Transcript) Apply(e Event, now time.Time) {
	if t.State == pinned.StateStopped && e.Exit == nil {
		return
	}
	if e.N != 0 {
		if e.N <= t.Seen {
			return
		}
		t.Seen = e.N
	}
	t.live = e.N == 0 || e.N > t.replayTo
	if t.live {
		t.turnKnown()
	} else {
		t.turnTakenUp() // a turn the replay begins began while slk was away
	}
	kept := t.keptEcho
	t.keptEcho = "" // only the next event can be the kept prompt's
	if e.Prompt != nil && kept != "" && e.Prompt.Text == kept {
		return
	}
	switch {
	case e.Note != nil:
		t.add(Item{Kind: ItemInfo, Text: cut(*e.Note, maxText), At: now})
	case e.Prompt != nil:
		// This slk's own prompt shows already; another slk's comes here.
		if i := slices.Index(t.echo, e.Prompt.Text); i >= 0 {
			t.echo = slices.Delete(t.echo, i, i+1)
			return
		}
		t.add(Item{Kind: ItemPrompt, Text: cut(e.Prompt.Text, maxText), At: now})
		t.settle(now, true)
	case e.Answered != nil:
		// An ask another slk answered closes here too; one this slk
		// answered has closed already.
		if t.asked(e.Answered.RequestID) {
			t.Answered(e.Answered.RequestID, e.Answered.Allow, e.Answered.Text, now)
		}
	case e.Started != nil:
		if t.Run != e.Started.Run {
			t.workTrack = workTrack{} // a new process runs none of the old one's work
		}
		t.Run = e.Started.Run
		t.Folder = e.Started.Folder
		t.Worktree = e.Started.Worktree
		t.took(e.Started.Options)
		t.Gen++
	case e.Options != nil:
		t.took(e.Options)
		for opt := range e.Options {
			delete(t.Unconfirmed, Option(opt))
		}
		for opt, name := range e.Late {
			t.add(Item{Kind: ItemInfo, Text: "Claude Code took the change late: " + OptionNoun[Option(opt)] + " " + LabelOf(Option(opt), name) + ".", At: now})
		}
		t.Gen++
	case e.OptionWaiting != nil:
		if t.Unconfirmed == nil {
			t.Unconfirmed = map[Option]bool{}
		}
		t.Unconfirmed[Option(e.OptionWaiting.Option)] = true
		t.Gen++
	case e.OptionRefused != nil:
		delete(t.Unconfirmed, Option(e.OptionRefused.Option))
		t.add(Item{Kind: ItemInfo, Text: cut("Claude Code refused the change late: "+e.OptionRefused.Error, maxText), At: now})
	case e.Text != nil:
		t.add(Item{Kind: ItemNote, Text: cut(*e.Text, maxText), At: now})
	case e.Exit != nil && e.Exit.ByHost:
		// The host's own end stopped it: nobody ended the session.
		t.LoseNow(now)
	case e.Exit != nil:
		t.Exit = e.Exit
		t.Asks = nil
		t.workTrack = workTrack{} // its work ends with it
		t.setState(pinned.StateStopped, now)
	case e.Line != nil:
		t.line(e.Line, now)
	}
}

// The lines of claude's stream-json output that slk reads; any other
// field or type is ignored.
type line struct {
	Type      string   `json:"type"`
	Subtype   string   `json:"subtype"`
	RequestID string   `json:"request_id"`
	Message   *message `json:"message"`
	// ParentToolUseID is the Agent call whose agent wrote the message; ""
	// on the session's own.
	ParentToolUseID string `json:"parent_tool_use_id"`
	Model           string `json:"model"` // system/init
	Cwd             string `json:"cwd"`   // system/init
	MCPServers      []struct {
		Name   string `json:"name"`
		Status string `json:"status"`
	} `json:"mcp_servers"` // system/init
	PermissionMode string   `json:"permissionMode"` // system/init, system/status
	Error          string   `json:"error"`
	IsError        bool     `json:"is_error"`
	DurationMS     int64    `json:"duration_ms"`
	Errors         []string `json:"errors"`
	// result: why the turn ended, in claude's word, "" from one that
	// gives none; "aborted_tools" for an interrupt while calls ran.
	TerminalReason string `json:"terminal_reason"`
	// system/init, result: a value of any other shape is not a word and
	// must not cost the line.
	FastModeState json.RawMessage `json:"fast_mode_state"`
	Request       *struct {
		Subtype  string         `json:"subtype"`
		ToolName string         `json:"tool_name"`
		Input    map[string]any `json:"input"`
	} `json:"request"`
	Response *struct {
		Response *struct {
			FastModeState json.RawMessage `json:"fast_mode_state"`
		} `json:"response"`
	} `json:"response"` // control_response: the answer to the host's initialize
	// stream_event: a piece of a message claude is writing (partial.go).
	// Other lines have an event of another shape, which must not cost
	// the line.
	Event json.RawMessage `json:"event"`
}

type message struct {
	Content json.RawMessage `json:"content"`
	Model   string          `json:"model"`
}

type block struct {
	Type      string          `json:"type"`
	Text      string          `json:"text"`
	ID        string          `json:"id"`
	Name      string          `json:"name"`
	Input     map[string]any  `json:"input"`
	ToolUseID string          `json:"tool_use_id"`
	IsError   bool            `json:"is_error"`
	Content   json.RawMessage `json:"content"`
}

func (t *Transcript) line(raw json.RawMessage, now time.Time) {
	var l line
	if json.Unmarshal(raw, &l) != nil {
		return
	}
	switch l.Type {
	case "system":
		if l.Subtype == "init" {
			t.took(map[string]string{string(OptionModel): l.Model, string(OptionMode): l.PermissionMode})
			t.saidFast(l.FastModeState)
			t.Init = true
			for _, s := range l.MCPServers {
				if s.Name == "claude-in-chrome" {
					t.Chrome = oneLine(cut(strings.TrimSpace(s.Status+" "), maxOption))
					if t.Chrome == "" {
						t.Chrome = "listed"
					}
				}
			}
			// Where claude runs: the worktree's folder when it made one.
			if cwd := strings.TrimSpace(l.Cwd); strings.HasPrefix(cwd, "/") {
				t.Folder = oneLine(cut(cwd, maxText))
			}
		} else if l.Subtype == "status" {
			t.took(map[string]string{string(OptionMode): l.PermissionMode})
		}
		t.workLine(l.Subtype, raw, now) // work.go
		t.Gen++
	case "assistant":
		// An agent's message shows as the session's do, and is neither the
		// session's model nor its turn: it may come after the turn ended.
		own := l.ParentToolUseID == ""
		if own && l.Message != nil && l.Message.Model != "<synthetic>" {
			t.took(map[string]string{string(OptionModel): l.Message.Model})
		}
		if l.Error != "" {
			t.add(Item{Kind: ItemError, Text: "Claude Code reported an error: " + errorWords(l.Error), At: now})
			if own {
				t.turnErr = l.Error
			}
		}
		for _, b := range blocks(l.Message) {
			switch b.Type {
			case "text":
				// The session's own takes the place of the text that
				// was coming (partial.go).
				if strings.TrimSpace(b.Text) != "" && !(own && t.cameWhole(b.Text)) {
					t.add(Item{Kind: ItemText, Text: cut(b.Text, maxText), At: now})
				}
			case "tool_use":
				tool, detail := toolLine(b.Name, b.Input)
				t.add(Item{Kind: ItemTool, Tool: tool, Detail: detail, At: now, toolID: b.ID})
				t.tools[b.ID] = len(t.Items) - 1
				t.Items[len(t.Items)-1].toolFacts(b.Name, b.Input)
			}
		}
		if own {
			for i := len(t.Items) - 1; i >= 0 && t.Items[i].Kind == ItemTool; i-- {
				t.Items[i].settled = t.Items[i].Failed
			}
			t.settle(now, true)
		}
	case "user":
		for _, b := range blocks(l.Message) {
			if b.Type == "tool_result" {
				if i, ok := t.tools[b.ToolUseID]; ok && i < len(t.Items) && t.Items[i].toolID == b.ToolUseID {
					t.Items[i].Failed = t.Items[i].Failed || b.IsError
					t.Items[i].result(b)
					t.Gen++
				}
			}
		}
	case "result":
		t.saidFast(l.FastModeState)
		if l.Subtype == "error_during_execution" && (l.TerminalReason == "" || l.TerminalReason == "aborted_tools") {
			t.stoppedCalls()
		}
		if words := turnEnd(l, t.turnErr); words != "" {
			t.add(Item{Kind: ItemTurnEnd, Text: words, At: now})
			t.Items[len(t.Items)-1].Span = t.turnSpan()
		}
		t.turnEnded()
		t.settle(now, false)
	case "control_request":
		if l.Request != nil && l.Request.Subtype == "can_use_tool" && l.RequestID != "" && !t.asked(l.RequestID) {
			tool, detail := toolLine(l.Request.ToolName, l.Request.Input)
			t.Asks = append(t.Asks, Ask{RequestID: l.RequestID, Tool: tool, Detail: detail, At: now})
			t.setState(pinned.StateAsks, now)
		}
	case "control_cancel_request":
		t.dropAsk(l.RequestID)
		t.settle(now, true)
	case "control_response":
		// Its answer to initialize says whether fast mode is on.
		if l.Response != nil && l.Response.Response != nil {
			t.saidFast(l.Response.Response.FastModeState)
		}
	case "stream_event":
		t.piece(l, now) // partial.go
	}
}

// saidFast takes what claude said of fast mode, a JSON value: one of
// three words, and any other is not taken.
func (t *Transcript) saidFast(raw json.RawMessage) {
	var s string
	if json.Unmarshal(raw, &s) != nil {
		return
	}
	switch s {
	case "on", "off", "cooldown":
		if t.Fast != s {
			t.Fast = s
			t.Gen++
		}
	}
}

func blocks(m *message) []block {
	if m == nil {
		return nil
	}
	var bs []block
	if json.Unmarshal(m.Content, &bs) == nil {
		return bs
	}
	var s string
	if json.Unmarshal(m.Content, &s) == nil {
		return []block{{Type: "text", Text: s}}
	}
	return nil
}

// took records the options the host or claude named; an empty or
// unknown key changes nothing.
func (t *Transcript) took(given map[string]string) {
	for _, opt := range AllOptions {
		if v := strings.TrimSpace(given[string(opt)]); v != "" {
			t.Options = t.Options.With(opt, oneLine(cut(v, maxOption)))
		}
	}
}

// settle puts the state where the asks and the turn say: Asks while one
// is open, else Working while a turn runs, else Following.
func (t *Transcript) settle(now time.Time, inTurn bool) {
	switch {
	case t.State == pinned.StateStopped:
	case len(t.Asks) > 0:
		t.setState(pinned.StateAsks, now)
	case inTurn:
		t.setState(pinned.StateWorking, now)
	default:
		t.setState(pinned.StateFollowing, now)
	}
	t.Gen++
}

func (t *Transcript) setState(s pinned.SessionState, now time.Time) {
	if t.State != s {
		t.turnState(s, now) // turn.go
		t.State, t.Since = s, now
	}
	t.Gen++
}

// asked says ask id is open.
func (t *Transcript) asked(id string) bool {
	for _, a := range t.Asks {
		if a.RequestID == id {
			return true
		}
	}
	return false
}

func (t *Transcript) dropAsk(id string) {
	for i, a := range t.Asks {
		if a.RequestID == id {
			t.Asks = append(t.Asks[:i:i], t.Asks[i+1:]...)
			return
		}
	}
}

func (t *Transcript) add(it Item) {
	if it.Kind == ItemPrompt && !it.BySlk {
		t.Prompts++
	}
	t.Items = append(t.Items, it)
	t.thin()
	if len(t.Items) > maxItems {
		drop := len(t.Items) - maxItems + dropKeep
		t.Items = append([]Item(nil), t.Items[drop:]...)
		t.Dropped += drop
		for id, i := range t.tools {
			if i < drop {
				delete(t.tools, id)
			} else {
				t.tools[id] = i - drop
			}
		}
	}
	t.Gen++
}

// stoppedCalls marks the calls an interrupt stopped: the ones at the
// transcript's end, which ran when the turn was interrupted. claude
// gives each an error for its result (testdata/real-interrupted.jsonl),
// which is no failure of the call's. A call that failed before the
// turn went on to something else stays failed, and one that was done by
// then (a command it started in the background) is as it was.
//
// A call whose failure Claude had gone on from is a failure still: a
// line of Claude's own came after its result (settled), a thought with
// no words too, so the command that failed while another still ran, and
// the one he interrupts Claude's thinking about, keep their mark. An
// interrupt that claude says aborted no call stops none (the caller:
// its reason for the turn's end is another than "aborted_tools"). A
// claude that gives no reason, interrupted before its first line after
// a failure, reads as interrupted in that call (docs/fork.md, "His
// interrupt is no failure").
func (t *Transcript) stoppedCalls() {
	for i := len(t.Items) - 1; i >= 0 && t.Items[i].Kind == ItemTool && t.Items[i].Failed; i-- {
		if !t.Items[i].settled {
			t.Items[i].Failed, t.Items[i].Stopped = false, true
		}
	}
}

// interruptedAfter starts the words of a turn that was interrupted.
const interruptedAfter = "Interrupted after "

// Interrupted says it is the end of a turn that was interrupted. The
// result line does not say who interrupted it: the reader, or the host
// by itself.
func Interrupted(it Item) bool {
	return it.Kind == ItemTurnEnd && strings.HasPrefix(it.Text, interruptedAfter)
}

// failedAfter starts the words of a turn that failed.
const failedAfter = "Failed after "

// TurnFailed says whether it is the end of a turn that failed: the panel
// gives its line the failure's mark.
func TurnFailed(it Item) bool {
	return it.Kind == ItemTurnEnd && strings.HasPrefix(it.Text, failedAfter)
}

// TurnEndAfter is a turn's end worded for how long its last stretch of
// work took, d, where the end's own words time the whole turn: how the
// turn ended, and why it failed, stay as they are.
func TurnEndAfter(it Item, d time.Duration) string {
	switch {
	case Interrupted(it):
		return interruptedAfter + Took(d)
	case TurnFailed(it):
		_, why, _ := strings.Cut(it.Text, ": ")
		if why == "" {
			return failedAfter + Took(d)
		}
		return failedAfter + Took(d) + ": " + why
	}
	return "Worked for " + Took(d)
}

// turnEnd words a result line as T3 Code's turn footer does: "Worked
// for 42 s", "Interrupted after 3 s", or a failed turn with why it
// failed. A turn that ended well in under half a second did no work to
// time, and has no words: a command Claude Code answers itself is one
// (/context in a real session of 2.1.355: duration_ms 317, num_turns
// 0), and "Worked for 0 s" said it worked.
//
// Why a turn failed is said in words, never in claude's code for it:
// claude's own sentences when the result has them, else what the
// result's kind means, else the error claude reported in the turn
// (reported, its code), which is what ended it. One with none of these
// says that it failed and no more.
func turnEnd(l line, reported string) string {
	secs := int((time.Duration(l.DurationMS) * time.Millisecond).Round(time.Second) / time.Second)
	took := Took(time.Duration(secs) * time.Second)
	switch {
	case l.Subtype == "success" && !l.IsError:
		if secs == 0 {
			return ""
		}
		return "Worked for " + took
	case l.Subtype == "error_during_execution":
		return interruptedAfter + took
	}
	why := strings.Join(l.Errors, "; ")
	switch {
	case why != "":
	case l.Subtype != "success":
		why = errorWords(l.Subtype)
	case reported != "":
		why = errorWords(reported)
	}
	if why == "" {
		return failedAfter + took
	}
	return cut(failedAfter+took+": "+why, maxText)
}

// errorWords says one of claude's codes for an error as a person would:
// the error of an assistant line ("rate_limit") and the kind of a
// result that failed ("error_max_turns"). A code it does not know is
// said as its own words.
func errorWords(code string) string {
	if w, ok := errorSaid[code]; ok {
		return w
	}
	return strings.ReplaceAll(strings.TrimPrefix(code, "error_"), "_", " ")
}

var errorSaid = map[string]string{
	"rate_limit":                          "the rate limit was reached",
	"authentication_failed":               "the sign-in failed",
	"billing_error":                       "there is a billing problem",
	"invalid_request":                     "the request was refused",
	"server_error":                        "Claude's servers had an error",
	"max_output_tokens":                   "the reply was too long",
	"error_max_turns":                     "the turn limit was reached",
	"error_max_budget_usd":                "the spending limit was reached",
	"error_max_structured_output_retries": "it could not give the output it was asked for",
}

// toolLine is a tool call in one line: its name, and the one input field
// that says what it acts on. A search says what it looks for, and where
// when it names a place: "func Hit in internal".
func toolLine(name string, in map[string]any) (tool, detail string) {
	tool = name
	if rest, ok := strings.CutPrefix(name, "mcp__"); ok {
		server, fn, _ := strings.Cut(rest, "__")
		tool = strings.TrimSpace(server + " " + fn)
	}
	if pattern, _ := in["pattern"].(string); strings.TrimSpace(pattern) != "" {
		if path, _ := in["path"].(string); strings.TrimSpace(path) != "" {
			return tool, oneLine(strings.TrimSpace(pattern) + " in " + strings.TrimSpace(path))
		}
		return tool, oneLine(pattern)
	}
	for _, k := range []string{"command", "file_path", "notebook_path", "path", "pattern", "url", "query", "description", "prompt"} {
		if v, ok := in[k].(string); ok && strings.TrimSpace(v) != "" {
			return tool, oneLine(v)
		}
	}
	return tool, ""
}

func oneLine(s string) string {
	s = strings.TrimSpace(s)
	if i := strings.IndexByte(s, '\n'); i >= 0 {
		s = strings.TrimSpace(s[:i]) + " …"
	}
	return cut(s, maxDetail)
}

func cut(s string, n int) string {
	r := []rune(s)
	if len(r) <= n {
		return s
	}
	return string(r[:n-1]) + "…"
}
