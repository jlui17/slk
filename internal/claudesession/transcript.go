package claudesession

import (
	"encoding/json"
	"fmt"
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
)

// Item is one entry of the transcript.
type Item struct {
	Kind   ItemKind
	Text   string
	Tool   string // ItemTool: the tool's name, "Bash", "Read", "slack send_message"
	Detail string // ItemTool: what it acts on, one line
	Failed bool   // ItemTool: its result was an error
	At     time.Time
	toolID string
	// ItemTool, past its line (toolfacts.go): Bash's output, an edit's
	// lines and counts, TodoWrite's list.
	Output         string
	HasOutput      bool
	Added, Removed int
	Diff           string
	Todos          []Todo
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
// Stopped once claude exited.
type Transcript struct {
	Key       string
	Folder    string
	StartedAt time.Time
	State     pinned.SessionState
	Since     time.Time
	Items     []Item
	Dropped   int            // items dropped from the start, past maxItems
	Asks      []Ask          // open, oldest first
	Exit      *Exit          // set once claude exited
	Gen       uint64         // moves with every change
	tools     map[string]int // tool_use id -> index in Items
}

const (
	// maxItems bounds a transcript; the oldest go first, dropKeep at a time.
	maxItems  = 1500
	dropKeep  = 100
	maxText   = 20000
	maxDetail = 160
)

// NewTranscript is a session slk just asked the host to start, with the
// first message as its first prompt.
func NewTranscript(key, folder, first string, now time.Time) *Transcript {
	t := &Transcript{Key: key, Folder: folder, StartedAt: now, tools: map[string]int{}}
	t.setState(pinned.StateWorking, now)
	t.add(Item{Kind: ItemPrompt, Text: cut(first, maxText), At: now})
	return t
}

// Session is the transcript's state as the pinned thread's session.
func (t *Transcript) Session() pinned.Session {
	s := pinned.Session{State: t.State, Since: t.Since, Folder: t.Folder, StartedAt: t.StartedAt}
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

// Prompted records the reader's prompt, sent to the session.
func (t *Transcript) Prompted(text string, now time.Time) {
	if t.State == pinned.StateStopped {
		return
	}
	t.add(Item{Kind: ItemPrompt, Text: cut(text, maxText), At: now})
	t.settle(now, true)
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
	switch {
	case e.Started != nil:
		t.Folder = e.Started.Folder
		t.Gen++
	case e.Text != nil:
		t.add(Item{Kind: ItemNote, Text: cut(*e.Text, maxText), At: now})
	case e.Exit != nil:
		t.Exit = e.Exit
		t.Asks = nil
		t.setState(pinned.StateStopped, now)
	case e.Line != nil:
		t.line(e.Line, now)
	}
}

// The lines of claude's stream-json output that slk reads; any other
// field or type is ignored.
type line struct {
	Type      string `json:"type"`
	Subtype   string `json:"subtype"`
	RequestID string `json:"request_id"`
	Message   *struct {
		Content json.RawMessage `json:"content"`
	} `json:"message"`
	Error      string   `json:"error"`
	IsError    bool     `json:"is_error"`
	DurationMS int64    `json:"duration_ms"`
	Errors     []string `json:"errors"`
	Request    *struct {
		Subtype  string         `json:"subtype"`
		ToolName string         `json:"tool_name"`
		Input    map[string]any `json:"input"`
	} `json:"request"`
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
	case "assistant":
		if l.Error != "" {
			t.add(Item{Kind: ItemError, Text: "Claude Code reported an error: " + l.Error, At: now})
		}
		for _, b := range blocks(l.Message) {
			switch b.Type {
			case "text":
				if strings.TrimSpace(b.Text) != "" {
					t.add(Item{Kind: ItemText, Text: cut(b.Text, maxText), At: now})
				}
			case "tool_use":
				tool, detail := toolLine(b.Name, b.Input)
				t.add(Item{Kind: ItemTool, Tool: tool, Detail: detail, At: now, toolID: b.ID})
				t.tools[b.ID] = len(t.Items) - 1
				t.Items[len(t.Items)-1].toolFacts(b.Name, b.Input)
			}
		}
		t.settle(now, true)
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
		t.add(Item{Kind: ItemTurnEnd, Text: turnEnd(l), At: now})
		t.settle(now, false)
	case "control_request":
		if l.Request != nil && l.Request.Subtype == "can_use_tool" && l.RequestID != "" {
			tool, detail := toolLine(l.Request.ToolName, l.Request.Input)
			t.Asks = append(t.Asks, Ask{RequestID: l.RequestID, Tool: tool, Detail: detail, At: now})
			t.setState(pinned.StateAsks, now)
		}
	case "control_cancel_request":
		t.dropAsk(l.RequestID)
		t.settle(now, true)
	}
}

func blocks(m *struct {
	Content json.RawMessage `json:"content"`
}) []block {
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
		t.State, t.Since = s, now
	}
	t.Gen++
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

// turnEnd words a result line as T3 Code's turn footer does: "Worked
// for 42 s", "Interrupted after 3 s", or a failed turn with claude's own
// errors.
func turnEnd(l line) string {
	secs := int((time.Duration(l.DurationMS) * time.Millisecond).Round(time.Second) / time.Second)
	took := fmt.Sprintf("%d s", secs)
	if secs >= 60 {
		took = fmt.Sprintf("%d min %d s", secs/60, secs%60)
	}
	switch {
	case l.Subtype == "success" && !l.IsError:
		return "Worked for " + took
	case l.Subtype == "error_during_execution":
		return "Interrupted after " + took
	}
	why := strings.Join(l.Errors, "; ")
	if why == "" {
		why = l.Subtype
	}
	return cut("Failed after "+took+": "+why, maxText)
}

// toolLine is a tool call in one line: its name, and the one input field
// that says what it acts on.
func toolLine(name string, in map[string]any) (tool, detail string) {
	tool = name
	if rest, ok := strings.CutPrefix(name, "mcp__"); ok {
		server, fn, _ := strings.Cut(rest, "__")
		tool = strings.TrimSpace(server + " " + fn)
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
