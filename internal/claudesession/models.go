package claudesession

import (
	"regexp"
	"strings"
)

// The names of the models (docs/fork.md, "The session's options", "The
// models' names"). slk sends Claude Code an alias ("opus"), which
// follows its newest model, so the version an alias means is Claude
// Code's to say: it lists each alias with the id it resolves to in its
// answer to the initialize request the claude host sends every session.
// The host keeps what the lists said and gives it to slk (its about, and
// a models event as one comes); what Default is, a session started on it
// says (host.py, Host.listed). An alias no list named shows without a
// version, never with a guessed one.

// ModelInfo is what Claude Code's list says of one alias: the id of the
// model it resolves to, and whether that model has fast mode
// (supportsFastMode).
type ModelInfo struct {
	ID   string `json:"id"`
	Fast bool   `json:"fast,omitempty"`
}

// ModelList is the model of each alias, as Claude Code last said it to a
// session.
type ModelList map[string]ModelInfo

// modelID is every id the panel shows: letters, digits, dots and dashes.
// The claude host checks the same pattern (host.py, MODEL_ID_RE).
var modelID = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9.-]{0,79}$`)

// claudeModel is an id of Claude Code's own models: the family, the
// version's one or two numbers, and for some a date.
var claudeModel = regexp.MustCompile(`^claude-([a-z]+)-([0-9]{1,2})(?:-([0-9]{1,2}))?(?:-[0-9]{8})?$`)

// contextSuffix is what Claude Code adds to an id for a larger context
// window ("[1m]"): not part of the model's name.
var contextSuffix = regexp.MustCompile(`\[[^\]]*\]$`)

// Checked is l with only the aliases slk offers and the ids the panel
// may show: what the host sent is checked again here.
func (l ModelList) Checked() ModelList {
	out := ModelList{}
	for alias, m := range l {
		if CheckOption(OptionModel, alias) == nil && modelID.MatchString(m.ID) {
			out[alias] = m
		}
	}
	return out
}

// OffersFast says Claude Code listed alias with fast mode. An alias the
// list does not name has none: slk offers fast mode only where Claude
// Code said it is.
func (l ModelList) OffersFast(alias string) bool { return l[alias].Fast }

// HasFast says the model a session runs on has fast mode: an alias
// Claude Code listed with it, or the id one of those resolves to (what
// the session said it runs on).
func (l ModelList) HasFast(model string) bool {
	if l[model].Fast {
		return true
	}
	for _, m := range l {
		if m.Fast && m.ID == contextSuffix.ReplaceAllString(model, "") {
			return true
		}
	}
	return false
}

// ModelName is the name of the model with this id, as Claude Code's own
// picker writes it: "claude-opus-5-6" is "Opus 5.6", and
// "claude-haiku-4-5-20251001" is "Haiku 4.5". An id of any other shape
// has none.
func ModelName(id string) string {
	m := claudeModel.FindStringSubmatch(contextSuffix.ReplaceAllString(id, ""))
	if m == nil {
		return ""
	}
	name := strings.ToUpper(m[1][:1]) + m[1][1:] + " " + m[2]
	if m[3] != "" {
		name += "." + m[3]
	}
	return name
}

// Label is the words the panel shows for a model: an alias slk offers,
// or what a session said it runs on. An alias the list names reads as
// its model ("Opus 5.6"; "Default · Fable 5.2", since Default is not a
// model's name), else as the alias alone ("Opus"). A session's own word
// reads as its model's name, or as it is when it is an id of another
// shape; a word that is no id at all has no label.
func (l ModelList) Label(model string) string {
	if CheckOption(OptionModel, model) != nil {
		if name := ModelName(model); name != "" {
			return name
		}
		if modelID.MatchString(model) {
			return model
		}
		return ""
	}
	alias := LabelOf(OptionModel, model)
	name := ModelName(l[model].ID)
	switch {
	case name == "":
		return alias
	case strings.HasPrefix(name, alias+" "):
		return name
	}
	return alias + " · " + name
}
