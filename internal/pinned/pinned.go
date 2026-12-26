// Package pinned holds the rules of pinned threads: where each thread
// sits in the page's sidebar, in what order, what word and sentence say
// its state, and what reaches the browser tab and herdr. It is pure: it
// reads no clock (every function that needs the time takes now), holds
// no state and knows nothing of Slack, the cache or the page. slk feeds
// it what it knows and draws what it returns.
package pinned

import "time"

// Key names one thread: its workspace, channel and root message. A
// thread with no Slack thread has no Channel (threadid.go).
type Key struct{ Team, Channel, Thread string }

// AgentState is the effective state of Slack's agent in a thread, by
// slk's agent rules; the values are ui.AgentState's.
type AgentState string

const (
	AgentNone    AgentState = ""
	AgentWorking AgentState = "working"
	AgentBlocked AgentState = "blocked"
	AgentIdle    AgentState = "idle"
)

// Pin is what he did, stored in agent_thread_marks.
type Pin struct {
	Key
	PinnedAt     time.Time // zero: not pinned
	SettledAt    time.Time // zero: not settled
	AutoSettled  bool      // slk settled it after seven quiet days
	UnsettledAt  time.Time
	SnoozeUntil  time.Time // zero and !UntilWoken: not snoozed
	UntilWoken   bool
	WokeAt       time.Time  // zero: no "Woke" to show; cleared when the thread opens
	VerdictKey   string     // the judge's key for the newest message, and its answer,
	VerdictState AgentState // so a restart asks the model nothing it already asked
	AutoTitle    string     // the model's title for the thread, "" for none (titles.go)
	TypedTitle   string     // the title he typed, "" for none; it wins over AutoTitle
	ThreadGroup  int64      // the ThreadGroup it is in, 0 for none
	PlaceAt      time.Time  // the place he gave it by hand, zero for none (place.go)
	FirstPrompt  string     // a thread with no Slack thread: his first prompt's line, its title where a Slack thread has its root
}

// ChannelKind is the kind of conversation a thread is in.
type ChannelKind int

const (
	Public ChannelKind = iota
	Private
	Direct
)

// Facts is what slk knows from Slack now, in memory only.
type Facts struct {
	Checked        bool        // read since slk started or since the last socket gap
	Title          string      // the title shown: TitleOf(Pin, Root)
	Root           string      // the root, flattened, one line
	ChannelName    string      //
	ChannelKind    ChannelKind //
	AgentName      string      // "" when no bot is in the thread
	Agent          AgentState  // effective state by slk's agent rules (agentworking.go)
	AgentSince     time.Time   // when the agent started working
	VerdictPending bool        // the newest message waits for its verdict: "1 new"
	PendingAt      time.Time   // when the message that waits for its verdict was posted
	GroupBefore    Group       // the group it had when the verdict was asked
	AgentAsk       string      // the agent's newest message, flattened, while Agent is blocked
	AgentAskAt     time.Time   // when the agent posted AgentAsk
	AgentDoneAt    time.Time   // the agent's newest reply, when idle and after last_read
	NewestAt       time.Time   // newest message by anyone, leaving out one that waits for its verdict
	VerdictAt      time.Time   // when the newest verdict landed
	Unread         int         // replies after last_read not his; his session's posts count
	Mention        *Mention    // the first unread reply that mentions him
}

// Mention is a reply that mentions him: who wrote it (full name), its
// text, flattened, without the mention itself, and when.
type Mention struct {
	Name, Text string
	At         time.Time
}

// SessionState is the state of the Claude Code session that follows a
// thread. Stage 1 has no sessions and always passes NoSession.
type SessionState string

const (
	NoSession       SessionState = ""
	StateCatchingUp SessionState = "catching-up"
	StateFollowing  SessionState = "following"
	StateReading    SessionState = "reading"
	StateWorking    SessionState = "working"
	StateAsks       SessionState = "asks"
	StateHalted     SessionState = "halted"
	StateStopped    SessionState = "stopped"
)

// Session is the thread's Claude Code session, as slk's session host
// reports it.
type Session struct {
	State     SessionState
	Since     time.Time // start of State: "Halted 18 h"
	HaltCause string    // "the Mac went to sleep", "it could not reach the API"
	// HaltSentence is the whole sentence for why it halted, where its
	// source has one of its own ("slk lost its session in the middle of
	// a turn."); it stands in place of "… stopped by itself when
	// HaltCause."
	HaltSentence string
	Question     string
	Missed       int
	Folder       string
	StartedAt    time.Time
	// Connecting says slk has not heard from the claude host whether the
	// session still runs. State is then what slk last saw of it, which it
	// does not know to hold now, so the session's own word says
	// "Connecting" in its place (SessionWord). The thread's place and its
	// row's word still go by State: they do not jump for a few seconds.
	Connecting bool
	// TurnEndAt is when its newest finished turn ended, as this slk saw
	// it end: zero before one has, and after a restart of slk, which
	// keeps it in memory only. The unit's activity counts it (ActivityAt).
	TurnEndAt time.Time
	// DoneAt is TurnEndAt while he has not opened the thread since:
	// "Done", as Facts.AgentDoneAt is for Slack's agent. Zero once he
	// opened it.
	DoneAt time.Time
}

// Thread is one pinned thread: what he did, what Slack says, and its
// session.
type Thread struct {
	Pin
	Facts   Facts
	Session Session
	// GroupPlaceAt is the place he gave its ThreadGroup by hand, zero for
	// none: slk fills it from the group (place.go).
	GroupPlaceAt time.Time
}

// Group is where a thread sits in the sidebar. The zero value is no
// group; a zero Facts.GroupBefore reads as List.
type Group int

const (
	Needs Group = iota + 1
	List
	Working
	Snoozed
	Settled
)

// Cause is why a thread needs him, in the order rows that need him
// sort: a halted session first, a mention last.
type Cause int

const (
	NoCause Cause = iota
	SessionHalted
	SessionAsks
	AgentAsks
	Mentioned
)

// Kind names which rule chose a word, so a row, the sentence under the
// thread's header and the page's ranks can be compared and styled
// without reading the words.
type Kind string

const (
	KindSnoozed      Kind = "snoozed"
	KindSettled      Kind = "settled"
	KindChecking     Kind = "checking"
	KindAgentWaits   Kind = "agent-waits"
	KindMentioned    Kind = "mentioned"
	KindHalted       Kind = "halted"
	KindSessionWaits Kind = "session-waits"
	KindPending      Kind = "pending"
	KindWorking      Kind = "working"
	KindWoke         Kind = "woke"
	KindDone         Kind = "done"
	KindNew          Kind = "new"
	KindTime         Kind = "time"
	KindNotPinned    Kind = "not-pinned"
	// The session's own words, on its chip, its panel and the sessions list.
	KindCatchingUp     Kind = "catching-up"
	KindFollowing      Kind = "following"
	KindReading        Kind = "reading"
	KindSessionWorking Kind = "session-working"
	KindStopped        Kind = "stopped"
	KindConnecting     Kind = "connecting"
)

// Shape is the name of the glyph drawn beside a word.
type Shape string

const (
	ShapeNone        Shape = ""
	ShapeTriangle    Shape = "triangle"     // warning triangle: halted
	ShapePause       Shape = "pause"        // pause bars: waits for you
	ShapeAt          Shape = "at"           // @: mentioned you
	ShapeDot         Shape = "dot"          // filled dot: new replies
	ShapeCheck       Shape = "check"        // done
	ShapeAlarm       Shape = "alarm"        // alarm clock: snoozed, woke
	ShapeArc         Shape = "arc"          // open arc, turning: work goes on
	ShapeRing        Shape = "ring"         // following
	ShapeSquare      Shape = "square"       // stopped
	ShapeDottedRing  Shape = "dotted-ring"  // checking
	ShapeCheckCircle Shape = "check-circle" // settled
	ShapePin         Shape = "pin"          // not pinned
)

// Tone is a word's colour by meaning: amber needs him, blue is work
// going on, ink and grey are everything else.
type Tone string

const (
	ToneAmber Tone = "amber"
	ToneBlue  Tone = "blue"
	ToneInk   Tone = "ink"
	ToneGrey  Tone = "grey"
)

// Word is one state word with its shape, colour and weight. Chip is the
// filled amber chip only halted wears. A word with ShapeNone is a time.
type Word struct {
	Kind   Kind
	Text   string
	Shape  Shape
	Tone   Tone
	Weight int
	Chip   bool
}

// Sentence is the line under the open thread's header: the row's word
// as a sentence, the cause in grey, and a button when he parked the
// thread ("Wake" or "Un-settle"). Word is zero when the row shows a
// time. Key is the key that does what Text ends on, shown as a key cap
// before Text's full stop: the key line has no room for it under 1440
// px.
type Sentence struct {
	Word   Word
	Text   string
	Button string
	Key    string
}

// ThirdLine is the third line of a row that needs him. Chip is the
// halted chip that leads it when Slack also needs him on that thread; By
// is "Session:" or the mention's first name and colon; Continue adds
// the "Continue" button; Lines is how many lines the text may take.
type ThirdLine struct {
	Chip     Word
	By       string
	Text     string
	Continue bool
	Lines    int
}

// SessionLine is the line above the thread's message box while the
// session panel is hidden and the session asks or is halted: Lead in
// bold, then Text, then the button.
type SessionLine struct {
	Lead, Text, Button string
}

// Options are Justin's open picks (spec section 13). The zero value is
// the defaults except HaltRingsHerdr, which DefaultOptions sets.
type Options struct {
	QuietBelowWorking        bool // pick 1: List rows with no news go below Working
	SettledReturnsOnlyForHim bool // pick 3: only a message for him brings a settled thread back
	HaltRingsHerdr           bool // pick 4: a halted session alone sets herdr's entry
}

// DefaultOptions returns the picks as the spec recommends them.
func DefaultOptions() Options { return Options{HaltRingsHerdr: true} }

// Held is the open thread's slot, kept while he reads it: its group and
// its index in that group's rows. Quiet says it sat under the Quiet
// label (QuietBelowWorking only); Index then counts in those rows.
type Held struct {
	Key   Key
	Group Group
	Index int
	Quiet bool
}

// Sidebar is the order to draw: Top is the rows that need him (the
// first Needs of them) and then the list; QuietBelow is the list's
// quiet rows when QuietBelowWorking is set; then the three shelves.
type Sidebar struct {
	Top        []Key
	Needs      int
	QuietBelow []Key
	Working    []Key
	Snoozed    []Key
	Settled    []Key
}

// Event is something that happened in a thread that may bring a parked
// thread back. An agent's post counts when its verdict lands: as
// AgentAsked when it asks him, else as Reply.
type Event int

const (
	Reply Event = iota + 1
	OwnReply
	AgentAsked
	MentionArrived
	SessionAsked
	SessionHaltedEvent
)

// SnoozeChoice is one of the snooze menu's items.
type SnoozeChoice string

const (
	Snooze1h       SnoozeChoice = "1h"
	Snooze3h       SnoozeChoice = "3h"
	SnoozeEvening  SnoozeChoice = "evening"
	SnoozeTomorrow SnoozeChoice = "tomorrow"
	SnoozeNextWeek SnoozeChoice = "next-week"
	SnoozeWoken    SnoozeChoice = "woken"
)

// Move is one of his moves that answers with a notice.
type Move string

const (
	MovePin      Move = "pin"
	MoveUnpin    Move = "unpin"
	MoveSettle   Move = "settle"
	MoveUnsettle Move = "unsettle"
	MoveSnooze   Move = "snooze"
	MoveWake     Move = "wake"
	MovePlace    Move = "place" // a place or a group given by hand (place.go)
	// MoveUnpinInPlace unpins the thread he is in, which stays in the
	// sidebar without a pin (its session stops, as at any unpin), and
	// MoveClose takes a thread listed without a pin out of the sidebar
	// (unpinned.go).
	MoveUnpinInPlace Move = "unpin-in-place"
	MoveClose        Move = "close"
)
