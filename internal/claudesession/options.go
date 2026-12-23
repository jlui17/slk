package claudesession

import (
	"fmt"
	"regexp"
	"strings"
)

// The options a session runs with: its model, its effort, its
// permission mode, and where it runs (in the folder or a new worktree,
// set when it starts). Each travels as a name from the fixed sets below, from
// the page to slk and from slk to the claude host, which builds the flag
// or the control request from its own table (tools/claude-host/host.py,
// MODELS, EFFORTS, MODES). The page's session.js draws the same names.
// TestOptionTablesAgree holds the three together.
//
// "default" is no flag: Claude Code's own default. The models are Claude
// Code's aliases, which follow its latest model, so the list does not go
// stale; the version each means is Claude Code's to say (models.go).
// Adding a mode is one row in Modes, in host.py's MODES and in
// session.js's offered.
//
// bypassPermissions (ModeBypass) is offered, and is the one name with a
// rule of its own: a session runs with it only when the reader chose it
// for that session (docs/fork.md, "Bypass permissions is chosen for one
// session"; internal/ui/threadpage_sessionbypass_fork.go).

// Option names one of a session's options.
type Option string

const (
	OptionModel  Option = "model"
	OptionEffort Option = "effort"
	OptionMode   Option = "mode"
	OptionWhere  Option = "where"
	OptionChrome Option = "chrome"
	OptionFast   Option = "fast"
)

// AllOptions is every option, in the panel's order.
var AllOptions = []Option{OptionModel, OptionEffort, OptionMode, OptionWhere, OptionChrome, OptionFast}

// Choice is one value of an option: its name and the word the panel
// shows for it.
type Choice struct {
	Name, Label string
}

// Models, Efforts and Modes are every value slk offers, in the order the
// panel's menus list them.
var (
	Models = []Choice{
		{"default", "Default"}, {"opus", "Opus"}, {"sonnet", "Sonnet"}, {"haiku", "Haiku"}, {"fable", "Fable"},
	}
	Efforts = []Choice{
		{"default", "Default"}, {"low", "Low"}, {"medium", "Medium"}, {"high", "High"}, {"xhigh", "Extra high"}, {"max", "Max"},
	}
	Modes = []Choice{
		{"default", "Ask first"}, {"acceptEdits", "Accept edits"}, {"plan", "Plan"}, {"auto", "Auto"}, {ModeBypass, "Bypass permissions"},
	}
	// Wheres: in [claude_code]'s folder, or in a new git worktree of it
	// (Claude Code's --worktree), named by WorktreeName.
	Wheres = []Choice{{"folder", "In the folder"}, {"worktree", "In a new worktree"}}
	// Chromes: Claude in Chrome on or off (--chrome or --no-chrome), set
	// when it starts; on only where the claude host finds the extension.
	Chromes = []Choice{{"on", "On"}, {"off", "Off"}}
	// Fasts: Claude Code's fast mode, the same model answering faster at
	// a higher price per token ("fastMode" in the session's --settings),
	// set when it starts. Off unless the reader turns it on, and offered
	// only for a model Claude Code lists with it (models.go).
	Fasts = []Choice{{"off", "Standard"}, {"on", "Fast"}}
)

// ModeBypass is the permission mode in which Claude Code asks for
// nothing: the last of Modes.
const ModeBypass = "bypassPermissions"

// OptionChoices is each option's values.
var OptionChoices = map[Option][]Choice{OptionModel: Models, OptionEffort: Efforts, OptionMode: Modes, OptionWhere: Wheres, OptionChrome: Chromes, OptionFast: Fasts}

// OptionNoun is how a sentence names each option.
var OptionNoun = map[Option]string{OptionModel: "model", OptionEffort: "effort", OptionMode: "permission mode", OptionWhere: "place to run", OptionChrome: "Chrome setting", OptionFast: "speed"}

// Options is a session's options, by name.
type Options struct {
	Model, Effort, Mode, Where, Chrome string
	Fast                               string
}

// DefaultOptions is a thread's options when neither the reader nor
// [claude_code] chose any: Claude Code's model and effort, in auto mode,
// at standard speed.
var DefaultOptions = Options{Model: "default", Effort: "default", Mode: "auto", Where: "folder", Chrome: "off", Fast: "off"}

// Get is o's value of option.
func (o Options) Get(option Option) string {
	switch option {
	case OptionModel:
		return o.Model
	case OptionEffort:
		return o.Effort
	case OptionWhere:
		return o.Where
	case OptionChrome:
		return o.Chrome
	case OptionFast:
		return o.Fast
	}
	return o.Mode
}

// With is o with option set to name.
func (o Options) With(option Option, name string) Options {
	switch option {
	case OptionModel:
		o.Model = name
	case OptionEffort:
		o.Effort = name
	case OptionMode:
		o.Mode = name
	case OptionWhere:
		o.Where = name
	case OptionChrome:
		o.Chrome = name
	case OptionFast:
		o.Fast = name
	}
	return o
}

// String is o as the panel's part names what its row shows, and a start
// sends back: "opus/high/auto/folder/on", and with fast mode on,
// "opus/high/auto/folder/on/fast".
func (o Options) String() string {
	s := o.Model + "/" + o.Effort + "/" + o.Mode + "/" + o.Where + "/" + o.Chrome
	if o.Fast == "on" {
		s += "/fast"
	}
	return s
}

// Map is o as the host's start request names it. Fast mode is named
// only when on: a host from before it refuses the name, and standard
// speed is what every host starts with.
func (o Options) Map() map[string]string {
	m := map[string]string{string(OptionModel): o.Model, string(OptionEffort): o.Effort, string(OptionMode): o.Mode, string(OptionWhere): o.Where, string(OptionChrome): o.Chrome}
	if o.Fast == "on" {
		m[string(OptionFast)] = o.Fast
	}
	return m
}

// Check says why o holds a value slk does not offer, nil when it holds
// none.
func (o Options) Check() error {
	for _, opt := range AllOptions {
		if err := CheckOption(opt, o.Get(opt)); err != nil {
			return err
		}
	}
	return nil
}

// CheckOption says why name is not a value of option slk offers. The
// words never repeat the name: it may be anything a page sent.
func CheckOption(option Option, name string) error {
	choices, ok := OptionChoices[option]
	if !ok {
		return fmt.Errorf("there is no such option")
	}
	for _, c := range choices {
		if c.Name == name {
			return nil
		}
	}
	return fmt.Errorf("that is not a %s slk offers", OptionNoun[option])
}

// LabelOf is the word the panel shows for name, a value of option or one
// Claude Code reported (a model's full name, a mode slk does not offer);
// a value it has no word for shows as it is.
func LabelOf(option Option, name string) string {
	for _, c := range OptionChoices[option] {
		if c.Name == name {
			return c.Label
		}
	}
	if option == OptionMode {
		if l, ok := otherModes[name]; ok {
			return l
		}
	}
	return name
}

// otherModes are the modes Claude Code may report that slk does not
// offer: "manual" is its other name for default.
var otherModes = map[string]string{"manual": "Ask first", "dontAsk": "Don't ask"}

// worktreeName is the pattern every worktree name matches, here and in
// the claude host (WORKTREE_RE): one path component that is never a
// flag.
var worktreeName = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,63}$`)

// A Slack channel id and a message's ts, as a thread's key holds them.
var (
	slackChannel = regexp.MustCompile(`^[A-Za-z0-9]+$`)
	slackTS      = regexp.MustCompile(`^[0-9]+\.[0-9]+$`)
)

// WorktreeName is the worktree a session of the thread runs in when
// the reader chose a new worktree: made from the thread's key alone,
// "slack-<channel>-<thread ts without its dot>", lower case, so a
// session started again for the thread lands in the same worktree and
// nothing is kept for it. The thread's title stays out: it is other
// people's words. A key that does not make a name matching the pattern
// is an error, never a name with its characters dropped.
func WorktreeName(channel, thread string) (string, error) {
	name := strings.ToLower("slack-" + channel + "-" + strings.Replace(thread, ".", "", 1))
	if !slackChannel.MatchString(channel) || !slackTS.MatchString(thread) || !worktreeName.MatchString(name) {
		return "", fmt.Errorf("the thread's key makes no worktree name")
	}
	return name, nil
}
