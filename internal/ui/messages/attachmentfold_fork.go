package messages

import (
	"slices"
	"strconv"

	"github.com/gammons/slk/internal/core/blocks"
	"github.com/gammons/slk/internal/ui/messages/blockkit"
)

// CardContext is what a pane hands blockkit for the folds of the message
// ts: folds is the pane's fold state (ContainerFoldKey).
func CardContext(folds map[string]bool, ts string, channelNames map[string]string) blockkit.CardContext {
	return blockkit.CardContext{
		Expanded: folds[ts],
		ContainerOpen: func(fold int) (open, chosen bool) {
			open, chosen = folds[ContainerFoldKey(ts, fold)]
			return open, chosen
		},
		ChannelNames: channelNames,
		Now:          nowFunc(),
		TimeFormat:   TimestampFormat(),
	}
}

// ContainerFoldKey is where a pane's fold state keeps the reader's
// choice for one container that folds: the message's ts and the
// container's place in blocks.Folds of its blocks. True is open, false
// shut, and no entry leaves the container as its block says. The
// message's ts alone is the key of its cards and plans, which fold
// together.
func ContainerFoldKey(ts string, fold int) string {
	return ts + " container " + strconv.Itoa(fold)
}

// containerFoldOpen says whether msg's fold'th container that folds is
// open in folds.
func containerFoldOpen(folds map[string]bool, msg MessageItem, fold int) bool {
	if open, chosen := folds[ContainerFoldKey(msg.TS, fold)]; chosen {
		return open
	}
	all := blocks.Folds(msg.Blocks)
	return fold < 0 || fold >= len(all) || !all[fold].StartsCollapsed
}

// ShownButtonActions is ButtonActions(msg) without the buttons inside a
// container that is shut in folds, a pane's fold state: b offers the
// buttons the pane draws, as in Slack a button in a shut container
// cannot be pressed until the container is opened.
func ShownButtonActions(folds map[string]bool, msg MessageItem) []ButtonAction {
	if msg.Ephemeral || msg.BotID == "" {
		return ButtonActions(msg)
	}
	return blockButtons(msg.Blocks, func(fold int) bool { return containerFoldOpen(folds, msg, fold) })
}

// ShownButtonActions is the buttons of msg this pane draws.
func (m *Model) ShownButtonActions(msg MessageItem) []ButtonAction {
	return ShownButtonActions(m.expandedAttachments, msg)
}

// TurnFolds is z on msg, whose fold rows as drawn are rows: every fold of
// the message opens when any of them is shut, and every one shuts when
// all are open. It reports false, and changes nothing, when the message
// has nothing that folds.
func TurnFolds(folds map[string]bool, msg MessageItem, rows []blockkit.FoldRow) bool {
	cards := slices.ContainsFunc(rows, func(r blockkit.FoldRow) bool { return r.Container < 0 })
	containers := len(blocks.Folds(msg.Blocks))
	if !cards && containers == 0 {
		return false
	}
	open := cards && !folds[msg.TS]
	for i := 0; i < containers && !open; i++ {
		open = !containerFoldOpen(folds, msg, i)
	}
	if cards {
		folds[msg.TS] = open
	}
	for i := range containers {
		folds[ContainerFoldKey(msg.TS, i)] = open
	}
	return true
}

// TurnFoldAt is a click on row, a fold row of msg: on a container's
// header it opens or shuts that container alone, as a click on it does
// in Slack; on a card's fold row or a plan's header it opens or folds
// the message's cards and plans together. A row of a container the
// message does not have (it changed since the row was drawn) turns
// nothing.
func TurnFoldAt(folds map[string]bool, msg MessageItem, row blockkit.FoldRow) {
	if row.Container < 0 {
		folds[msg.TS] = !folds[msg.TS]
		return
	}
	if row.Container >= len(blocks.Folds(msg.Blocks)) {
		return
	}
	folds[ContainerFoldKey(msg.TS, row.Container)] = !containerFoldOpen(folds, msg, row.Container)
}

// OffsetBlockRows moves blockkit's rows (spin rows) into the rows of the
// entry whose blocks or attachments start `by` rows down.
func OffsetBlockRows(rows []int, by int) []int {
	out := make([]int, len(rows))
	for i, r := range rows {
		out[i] = r + by
	}
	return out
}

// OffsetFoldRows is OffsetBlockRows for fold rows.
func OffsetFoldRows(rows []blockkit.FoldRow, by int) []blockkit.FoldRow {
	out := slices.Clone(rows)
	for i := range out {
		out[i].Row += by
	}
	return out
}

// freshenCache brings the cache up to date the way View does. Events
// drop the cache between draws; a key or a click that lands before the
// next draw must still find the fold rows.
func (m *Model) freshenCache() {
	switch {
	case m.cacheWidth <= 0: // never drawn
	case m.cache == nil || m.cacheMsgLen != len(m.messages) || m.relayout:
		m.buildCache(m.cacheWidth, m.cache != nil && !m.relayout)
	case len(m.staleEntries) > 0:
		m.partialRebuild(m.cacheWidth)
	}
}

// ToggleAttachmentFold is z on the selected message: it opens every card,
// plan and container of it that folds when any is shut, and folds them
// all when every one is open (TurnFolds). It reports false, and does
// nothing, when the message has nothing that folds.
func (m *Model) ToggleAttachmentFold() bool {
	m.freshenCache()
	entries := m.list.Entries()
	for i, e := range m.cache {
		if entries[i].Ref != m.selected {
			continue
		}
		if m.turnFolds(entries[i].Ref, func(msg MessageItem) bool {
			return TurnFolds(m.expandedAttachments, msg, e.AttachmentFoldRows)
		}) {
			return true
		}
	}
	return false
}

// turnFolds runs turn on the pane's fold state for the message at index
// ref and, when it changed a fold, draws the message again.
func (m *Model) turnFolds(ref int, turn func(MessageItem) bool) bool {
	if m.expandedAttachments == nil {
		m.expandedAttachments = map[string]bool{}
	}
	msg := m.messages[ref]
	if !turn(msg) {
		return false
	}
	if m.staleEntries == nil {
		m.staleEntries = make(map[string]struct{})
	}
	m.staleEntries[msg.TS] = struct{}{}
	// The message changes height: the next View brings it back into view.
	m.list.ResetSnap()
	m.dirty()
	return true
}

// ToggleAttachmentFoldAt handles a click at pane-local row y, the frame
// ClickAt takes: on a fold row it selects that message and turns the
// fold the row is of (TurnFoldAt).
func (m *Model) ToggleAttachmentFoldAt(y int) bool {
	if y < m.chromeHeight {
		return false
	}
	m.freshenCache()
	line := y - m.chromeHeight + m.list.YOffset()
	offsets := m.list.Offsets()
	entries := m.list.Entries()
	for i, e := range m.cache {
		at := slices.IndexFunc(e.AttachmentFoldRows, func(r blockkit.FoldRow) bool { return r.Row == line-offsets[i] })
		if at < 0 {
			continue
		}
		row := e.AttachmentFoldRows[at]
		m.ClickAt(y)
		return m.turnFolds(entries[i].Ref, func(msg MessageItem) bool {
			TurnFoldAt(m.expandedAttachments, msg, row)
			return true
		})
	}
	return false
}
