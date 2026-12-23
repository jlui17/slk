package claudesession

import (
	"crypto/rand"
	"encoding/json"
	"fmt"
	"regexp"
	"time"

	"github.com/gammons/slk/internal/pinned"
)

// A session belongs to its pinned thread (docs/fork.md, "A session
// belongs to its pinned thread"): slk keeps a Record of each thread's
// latest session in its cache, and the last items the panel showed, so
// after slk restarts the panel shows them and Continue resumes the
// conversation (claude --resume) with the id slk gave it.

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
	// Ended is slk's sentence for why it stopped ("Stopped by you."); ""
	// while it runs, and so also when it stopped with no slk to see it.
	Ended string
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
// has none, which reads as no work known.
type savedItems struct {
	V     int       `json:"v"`
	Items []Item    `json:"items"`
	Work  WorkState `json:"work"`
}

const savedItemsV = 1

// EncodeItems is items, and the work the session ran as of the last of
// them, as slk keeps them.
func EncodeItems(items []Item, work WorkState) ([]byte, error) {
	return json.Marshal(savedItems{V: savedItemsV, Items: items, Work: work})
}

// DecodeItems is the items and the work EncodeItems kept; a copy of
// another version is none.
func DecodeItems(b []byte) ([]Item, WorkState, error) {
	if len(b) == 0 {
		return nil, WorkState{}, nil
	}
	var s savedItems
	if err := json.Unmarshal(b, &s); err != nil {
		return nil, WorkState{}, err
	}
	if s.V != savedItemsV {
		return nil, WorkState{}, nil
	}
	return s.Items, s.Work, nil
}

// awayWhile is how the card says what a session that stopped unseen was
// doing when slk last saw it. The host outlives slk, so slk cannot tell
// when such a session stopped: when the host stopped, or later, on its own.
var awayWhile = map[pinned.SessionState]string{
	pinned.StateWorking:   "Stopped while slk was away. It was working when slk last saw it.",
	pinned.StateAsks:      "Stopped while slk was away. It was waiting for you when slk last saw it.",
	pinned.StateFollowing: "Stopped while slk was away. It was between turns when slk last saw it.",
}

// Restored is the session r records, as slk shows it after a restart:
// stopped, with items, the last ones slk kept of it. A session no slk saw
// stop ends with a line where slk last saw it.
func Restored(key string, r Record, items []Item, now time.Time) *Transcript {
	folder := r.Folder
	if r.Worktree != "" {
		folder += "/.claude/worktrees/" + r.Worktree
	}
	t := &Transcript{Key: key, Folder: folder, StartedAt: r.StartedAt, Worktree: r.Worktree, Options: r.Options, Items: items, tools: map[string]int{}}
	if n := len(items); n > 0 && items[n-1].Kind == ItemPrompt {
		t.keptEcho = items[n-1].Text
	}
	words := r.Ended
	if words == "" {
		words = awayWhile[r.State]
		if words == "" {
			words = "Stopped while slk was away."
		}
		t.add(Item{Kind: ItemInfo, Text: "slk last saw it here.", At: r.StateAt})
	}
	t.Exit = &Exit{Words: words}
	t.Seen, t.Run = r.ItemsN, r.ItemsRun
	t.State, t.Since = pinned.StateStopped, r.StateAt
	if t.Since.IsZero() {
		t.Since = now
	}
	t.Gen++
	return t
}

// Noted records slk's own word on the session.
func (t *Transcript) Noted(words string, now time.Time) {
	t.add(Item{Kind: ItemInfo, Text: cut(words, maxText), At: now})
}

// Continued records that slk asked the host to continue this stopped
// session: it runs again, and waits for the reader's prompt or, with a
// message, works on it.
func (t *Transcript) Continued(message string, now time.Time) {
	if t.State != pinned.StateStopped {
		return
	}
	// The host keeps a new run's events from 1. What claude said of the
	// last run (Chrome, fast mode) is not said of this one.
	t.Exit, t.Asks, t.Init, t.Chrome, t.Fast, t.Unconfirmed, t.Seen, t.Run = nil, nil, false, "", "", nil, 0, ""
	t.workTrack = workTrack{} // a new process runs none of the old one's work
	if message == "" {
		t.add(Item{Kind: ItemInfo, Text: "Continued. It waits for your prompt.", At: now})
		t.setState(pinned.StateFollowing, now)
		return
	}
	t.add(Item{Kind: ItemInfo, Text: "Continued.", At: now})
	t.add(Item{Kind: ItemPrompt, Text: cut(message, maxText), At: now})
	t.echo = append(t.echo, message)
	t.setState(pinned.StateWorking, now)
}

// Adopted takes up a session the host ran on while slk was away: the
// transcript (slk's restored copy, stopped) runs again as the host says,
// with its open asks; the events after what slk kept follow, and end it
// if it ended. Lost of them the host no longer had: a line says so.
func (t *Transcript) Adopted(s HostSession, now time.Time) {
	t.Exit, t.Asks, t.Unconfirmed = nil, nil, nil
	t.took(s.Options) // what it runs with now: a set while slk was away changed it
	if t.Run != s.Run {
		t.Run, t.Seen = s.Run, 0
		t.workTrack = workTrack{} // a new process runs none of the old one's work
	}
	t.replayTo = s.N
	t.missed(s.Lost, now) // work.go
	t.setState(pinned.StateFollowing, now)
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
