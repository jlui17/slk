package claudesession

import (
	"crypto/rand"
	"encoding/json"
	"fmt"
	"regexp"
	"slices"
	"time"

	"github.com/gammons/slk/internal/pinned"
)

// A session belongs to its pinned thread (docs/fork.md, "A session
// belongs to its pinned thread"): slk keeps a Record of each thread's
// latest session in its cache, and the last items the panel showed, so
// after slk restarts the panel shows them and the session comes back
// (claude --resume, with the id slk gave it): lost.go.
//
// Team, Channel and Thread together are the id of the thing the session
// belongs to. Nothing here reads them as a Slack address.

// Record is what slk keeps of a pinned thread's latest session.
type Record struct {
	Team, Channel, Thread string
	// SessionID is Claude Code's id for the conversation: a UUID slk made
	// (NewSessionID) and passed to the host, which passes --session-id.
	SessionID string
	// Folder is the folder the host started it in, Worktree the worktree
	// of that folder it runs in ("" for the folder itself).
	Folder, Worktree string
	// Options are the names it runs with: those it started with, then each
	// change Claude Code took.
	Options   Options
	StartedAt time.Time
	// State is the state it was last in while it ran (following, working
	// or asks), since StateAt.
	State   pinned.SessionState
	StateAt time.Time
	// Ended is slk's sentence for why it ended ("Stopped by you."), and
	// EndedBy who ended it: EndedByReader, EndedByClaude or EndedGone.
	// Both are "" while it runs, and when its process went with nobody
	// ending it (the claude host died, the Mac restarted): Lost says how
	// such a session went, and slk brings it back (lost.go). EndedByHost,
	// with Ended "", is one lost to a claude host stopped on request.
	Ended, EndedBy string
	// Question is what it asks while State is asks ("May it run Bash:
	// ls?"), so a question lost with its process can still be read.
	Question string
	// AutoContinued is when slk last continued it by itself after a turn
	// of it was lost, in Unix seconds, the newest last and zeros before;
	// AutoContinueOpen says slk has not seen the last of those start.
	AutoContinued    [AutoContinueCap]int64
	AutoContinueOpen bool
	// HaltWhy is why slk decided not to continue its lost turn by itself,
	// "" until it decides so. The decision is made once, by the slk that
	// finds the loss first: AfterLoss reads it before anything else that
	// could change (the time, a snooze that ended, the setting), and the
	// session starting again clears it.
	HaltWhy string
	// ItemsN is the N of the last host event in the items slk kept, in
	// the run ItemsRun: a Hello after a restart asks for what came after.
	ItemsN   uint64
	ItemsRun string
}

// sessionIDRE is a session id slk makes: a lower-case version 4 UUID.
// The claude host checks the same pattern (host.py, SESSION_ID_RE).
var sessionIDRE = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`)

// NewSessionID is a new random session id, a version 4 UUID.
func NewSessionID() string {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		panic(err) // crypto/rand never fails on the systems slk runs on
	}
	b[6] = b[6]&0x0f | 0x40
	b[8] = b[8]&0x3f | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:16])
}

// ValidSessionID says id is one NewSessionID could have made.
func ValidSessionID(id string) bool { return sessionIDRE.MatchString(id) }

// savedItems is how a transcript's items are kept, with the work it ran
// as of the last of them (work.go): the format is slk's own, so a change
// to it bumps V and an older copy is not shown. A copy from before Work
// has none, which reads as no work known; an end from before WorkKind
// has none, and the page sets what ended in the code face, as it did.
// Prompts is the transcript's count of the reader's prompts as of those
// items (Transcript.Prompts): the page tells by it that slk has a
// message he sent, and a count that began again at 0 after a restart
// said "Not sent" of one slk had taken. A copy from before it has 0.
type savedItems struct {
	V       int       `json:"v"`
	Items   []Item    `json:"items"`
	Work    WorkState `json:"work"`
	Prompts int       `json:"prompts,omitempty"`
}

const savedItemsV = 1

// EncodeItems is items, and the work the session ran and the prompts
// its transcript counted as of the last of them, as slk keeps them. A
// text that is still coming (partial.go) is not kept: its whole line is
// an event the host gives again.
func EncodeItems(items []Item, work WorkState, prompts int) ([]byte, error) {
	items = slices.DeleteFunc(slices.Clone(items), func(it Item) bool { return it.Coming })
	return json.Marshal(savedItems{V: savedItemsV, Items: items, Work: work, Prompts: prompts})
}

// DecodeItems is the items, the work and the count of prompts
// EncodeItems kept; a copy of another version is none.
func DecodeItems(b []byte) ([]Item, WorkState, int, error) {
	if len(b) == 0 {
		return nil, WorkState{}, 0, nil
	}
	var s savedItems
	if err := json.Unmarshal(b, &s); err != nil {
		return nil, WorkState{}, 0, err
	}
	if s.V != savedItemsV {
		return nil, WorkState{}, 0, nil
	}
	return s.Items, s.Work, s.Prompts, nil
}

// Restored is the session r records, as slk shows it after a restart,
// with items, the last ones slk kept of it: no process of this slk's runs
// it. One the reader or Claude Code ended reads Stopped with r's
// sentence. One nobody ended is lost (lost.go), with a line where slk
// last saw it when that was in a turn or at a question; until the claude
// host says whether it still runs, it shows as r left it (AwaitsHost).
func Restored(key string, r Record, items []Item, now time.Time) *Transcript {
	folder := r.Folder
	if r.Worktree != "" {
		folder += "/.claude/worktrees/" + r.Worktree
	}
	t := &Transcript{Key: key, Folder: folder, StartedAt: r.StartedAt, Worktree: r.Worktree, Options: r.Options, Items: items, tools: map[string]int{}}
	// The prompt slk kept at the press: the last item, or the one before
	// the call that ran when he sent it (Prompted).
	at := len(items) - 1
	if at > 0 && items[at].Kind == ItemTool && !items[at].Failed {
		at--
	}
	if at >= 0 && items[at].Kind == ItemPrompt {
		t.keptEcho = withNote(items[at].Text, items[at].Note)
	}
	t.Seen, t.Run = r.ItemsN, r.ItemsRun
	t.State, t.Since = pinned.StateStopped, r.StateAt
	if t.Since.IsZero() {
		t.Since = now
	}
	if lost := r.Lost(); lost != NotLost {
		t.lose(lost, r.Question, r.StateAt)
		t.lostWithWork() // lostwork.go: its kept line of the loss may hold work
		t.HaltWhy = r.HaltWhy
		t.AwaitsHost = true
		return t
	}
	t.Exit = &Exit{Words: r.Ended, Gone: r.EndedBy == EndedGone, ByStop: r.EndedBy == EndedByReader}
	t.Gen++
	return t
}

// HostSaid records that the claude host answered, or that there is none
// to: a restored session it does not run shows lost from here, and the
// work slk kept of it is what it lost (lostwork.go).
func (t *Transcript) HostSaid() {
	if t.AwaitsHost {
		t.AwaitsHost = false
		t.workLost(t.Since)
		t.Gen++
	}
}

// Noted records slk's own word on the session.
func (t *Transcript) Noted(words string, now time.Time) {
	t.add(Item{Kind: ItemInfo, Text: cut(words, maxText), At: now})
}

// Continued records that slk asked the host to run this session again,
// which no process runs: it waits for the reader's prompt or, with a
// message, works on it. bySlk says slk sends the message by itself (the
// continue of a lost turn), not the reader. A session the reader or
// Claude Code ended gets a line saying it was continued; a lost one
// carries on where its transcript is, and its message carries slk's note
// on what the process that went ran in the background (RestartNote).
// sent is the prompt the host is to give the session: the message, with
// the note after it.
func (t *Transcript) Continued(message string, bySlk bool, now time.Time) (sent string) {
	if t.State != pinned.StateStopped {
		return message
	}
	lost := t.Lost != NotLost
	note := ""
	if message != "" {
		note = t.RestartNote()
	}
	// The host keeps a new run's events from 1. What claude said of the
	// last run (Chrome, fast mode) is not said of this one.
	t.Exit, t.Asks, t.Init, t.Chrome, t.Fast, t.Unconfirmed, t.Seen, t.Run = nil, nil, false, "", "", nil, 0, ""
	t.Lost, t.LostQuestion, t.HaltWhy, t.AwaitsHost = NotLost, "", "", false
	t.workTrack = workTrack{} // a new process runs none of the old one's work
	if message == "" {
		t.add(Item{Kind: ItemInfo, Text: "Continued. It waits for your prompt.", At: now})
		t.setState(pinned.StateFollowing, now)
		return ""
	}
	if !lost {
		t.add(Item{Kind: ItemInfo, Text: "Continued.", At: now})
	}
	sent = withNote(message, note)
	t.turnKnown()
	t.add(Item{Kind: ItemPrompt, Text: cut(message, maxText), Note: note, BySlk: bySlk, At: now})
	t.echo = append(t.echo, sent)
	t.setState(pinned.StateWorking, now)
	return sent
}

// Adopted takes up a session the host ran on while slk was away: the
// transcript (slk's restored copy, stopped) runs again as the host says,
// with its open asks; the events after what slk kept follow, and end it
// if it ended. Lost of them the host no longer had: a line says so.
func (t *Transcript) Adopted(s HostSession, now time.Time) {
	t.Exit, t.Asks, t.Unconfirmed = nil, nil, nil
	// It runs: nothing of it was lost, and the line that said so goes.
	// The work that line held runs on in the same process.
	if t.Lost != NotLost && t.endsLost() {
		if last := t.Items[len(t.Items)-1]; t.Run == s.Run && (len(last.Work) > 0 || last.WorkUnknown) {
			t.Work = WorkState{Tasks: last.Work, Unknown: last.WorkUnknown}
		}
		t.Items = t.Items[:len(t.Items)-1]
	}
	t.Lost, t.LostQuestion, t.HaltWhy, t.AwaitsHost = NotLost, "", "", false
	t.took(s.Options) // what it runs with now: a set while slk was away changed it
	if t.Run != s.Run {
		t.Run, t.Seen = s.Run, 0
		t.workTrack = workTrack{} // a new process runs none of the old one's work
		t.comingSaid()            // partial.go: and writes none of its open text
	}
	t.replayTo = s.N
	t.missed(s.Lost, now) // work.go
	t.setState(pinned.StateFollowing, now)
	t.turnTakenUp() // a turn or an ask it is in began while slk was away
	if s.InTurn {
		t.setState(pinned.StateWorking, now)
	}
	for _, l := range s.Asks {
		t.line(l, now)
	}
}

// Joined is a session slk has no copy of, as the host names it (another
// slk started it): its events follow from the start of its run, and
// Adopted puts it in the host's state.
func Joined(key string, s HostSession, now time.Time) *Transcript {
	started := now
	if s.StartedAt > 0 {
		started = time.Unix(s.StartedAt, 0)
	}
	// The folder as a started event gives it.
	t := &Transcript{Key: key, Folder: s.Folder, StartedAt: started, Worktree: s.Worktree, Run: s.Run, tools: map[string]int{}}
	t.took(s.Options)
	t.setState(pinned.StateFollowing, now)
	return t
}

// RecordOf is the record of the session s names, as slk keeps it when it
// takes up a session it did not start.
func RecordOf(team, channel, thread string, s HostSession, now time.Time) Record {
	r := Record{Team: team, Channel: channel, Thread: thread, SessionID: s.SessionID, Folder: s.Folder, Worktree: s.Worktree, StartedAt: now}
	if s.StartedAt > 0 {
		r.StartedAt = time.Unix(s.StartedAt, 0)
	}
	for _, opt := range AllOptions {
		if v := s.Options[string(opt)]; CheckOption(opt, v) == nil {
			r.Options = r.Options.With(opt, v)
		}
	}
	return r
}
