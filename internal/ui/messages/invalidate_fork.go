package messages

import (
	goimage "image"
	"maps"
	"reflect"
	"slices"
	"strings"

	"github.com/gammons/slk/internal/bubbles/entrylist"
	emojiutil "github.com/gammons/slk/internal/emoji"
	imgpkg "github.com/gammons/slk/internal/image"
	"github.com/gammons/slk/internal/ui/messages/blockkit"
)

// The channel pane's targeted invalidations: each event re-renders only
// the entries whose rows it changes, through markStale (partial
// rebuild) or markRelayout (the entry list rebuilt around kept
// entries). Upstream's stale.go has the name, status and emoji URL
// cases; this file has the rest. invalidate_oracle_fork_test.go holds
// every one of them to a full rebuild, byte for byte.

// ShowsUser reports whether msg's rows draw userID's name: upstream's
// messageShowsUser (author, huddle starter and participants, mentions in
// the text it walks) widened by RefersTo, so a mention anywhere in a
// block is caught too. Both panes use it to find the rows a name change
// redraws.
func ShowsUser(msg MessageItem, userID string) bool {
	return messageShowsUser(msg, userID) || RefersTo(&msg, userID)
}

// walkForkBlock is walkBlocks for the block kinds the fork draws: the
// text of each table cell, of each task's details, output and sources,
// and of a container's header and the blocks it holds. A plan's and a
// task's titles are drawn as literal text, with no emoji image or
// mention to resolve, so they are left out.
func walkForkBlock(b blockkit.Block, fn func(string)) {
	switch v := b.(type) {
	case blockkit.TableBlock:
		for _, row := range v.Rows {
			for _, cell := range row {
				if cell != "" {
					fn(cell)
				}
			}
		}
	case blockkit.PlanBlock:
		for _, t := range v.Tasks {
			walkTaskCard(t, fn)
		}
	case blockkit.TaskCardBlock:
		walkTaskCard(v, fn)
	case blockkit.ContainerBlock:
		// The plain title is drawn through RenderPlainText, which places
		// emoji images in it.
		for _, s := range []string{v.Title, blockkit.RichTextToMrkdwn(v.RichTitle), v.Subtitle} {
			if s != "" {
				fn(s)
			}
		}
		walkBlocks(v.Children, fn)
	}
}

func walkTaskCard(t blockkit.TaskCardBlock, fn func(string)) {
	for _, rt := range []blockkit.RichTextBlock{t.Details, t.Output} {
		if s := blockkit.RichTextToDrawnMrkdwn(rt); s != "" {
			fn(s)
		}
	}
	for _, src := range t.Sources {
		if src.Text != "" {
			fn(src.Text)
		}
	}
}

// seeName records that the rows are current with userID's name, and
// with nothing else in the shared store: a name another writer put
// there since the last SetUserNames still reaches the next one as a
// change.
func (m *Model) seeName(userID, name string) {
	seen := maps.Clone(m.namesSeen)
	if seen == nil {
		seen = map[string]string{}
	}
	seen[userID] = name
	m.namesSeen = seen
}

// markColdEmojiStale marks the entries that drew an emoji as a cold
// reservation (EntryPayload.coldEmoji): a debounced batch of emoji
// images landed, and only those entries can change.
func (m *Model) markColdEmojiStale() bool {
	marked := false
	entries := m.list.Entries()
	for i, p := range m.cache {
		if p.coldEmoji {
			m.markStale(entries[i].ID)
			marked = true
		}
	}
	return marked
}

// markMessageStale is markStale for a message that may have no ts,
// whose entry cannot be found: the cache is dropped.
func (m *Model) markMessageStale(ts string) {
	if ts == "" {
		m.dropCache("markMessageStale")
		return
	}
	m.markStale(ts)
}

// RefersTo reports whether userID appears in msg's text, blocks, legacy
// attachments or files: every place a mention the renderer resolves to a
// name can come from. Reactions are left out; a pill shows no names. It
// may report a message that only contains the ID inside a longer one,
// which costs a render, never a stale row.
func RefersTo(msg *MessageItem, userID string) bool {
	return strings.Contains(msg.Text, userID) ||
		stringsContain(reflect.ValueOf(msg.Blocks), userID) ||
		stringsContain(reflect.ValueOf(msg.LegacyAttachments), userID) ||
		stringsContain(reflect.ValueOf(msg.Attachments), userID)
}

// stringsContain reports whether any string reachable from v contains
// s. A walk by reflection, so a block type added later is covered
// without a change here.
func stringsContain(v reflect.Value, s string) bool {
	switch v.Kind() {
	case reflect.String:
		return strings.Contains(v.String(), s)
	case reflect.Struct:
		for i := range v.NumField() {
			if stringsContain(v.Field(i), s) {
				return true
			}
		}
	case reflect.Slice, reflect.Array:
		for i := range v.Len() {
			if stringsContain(v.Index(i), s) {
				return true
			}
		}
	case reflect.Pointer, reflect.Interface:
		return !v.IsNil() && stringsContain(v.Elem(), s)
	case reflect.Map:
		for it := v.MapRange(); it.Next(); {
			if stringsContain(it.Key(), s) || stringsContain(it.Value(), s) {
				return true
			}
		}
	}
	return false
}

// markNavStale marks the entries a reaction-nav change redraws: the
// selected one, and every entry drawn with the nav highlight since the
// last change (noteNavDrawn), which can differ when the cursor moved
// under an active nav.
func (m *Model) markNavStale() {
	for _, ts := range m.navDrawn {
		m.markMessageStale(ts)
	}
	m.navDrawn = m.navDrawn[:0]
	if m.selected >= 0 && m.selected < len(m.messages) {
		m.markMessageStale(m.messages[m.selected].TS)
	}
}

// noteNavDrawn records that the entry of ts was rendered as the cursor's
// while reaction nav was active: it carries the highlight until it is
// rendered again.
func (m *Model) noteNavDrawn(ts string, isSelected bool) {
	if isSelected && m.nav.Active {
		m.navDrawn = append(m.navDrawn, ts)
	}
}

// markChangedStale prepares SetMessages(msgs) to keep the entry of every
// message msgs carries unchanged: same ts, same content. The others are
// rendered (a new ts has no entry to keep; a changed one is marked
// stale) and the entry list is rebuilt around them. A ts names one
// message, so an entry is never kept across channels. Messages without a
// ts cannot be told apart: the cache is dropped.
func (m *Model) markChangedStale(msgs []MessageItem) {
	m.content++ // a nil cache marks nothing, and the messages still change
	if m.cache == nil {
		return
	}
	old := make(map[string]*MessageItem, len(m.messages))
	for i := range m.messages {
		old[m.messages[i].TS] = &m.messages[i]
	}
	if _, ok := old[""]; ok || slices.ContainsFunc(msgs, func(msg MessageItem) bool { return msg.TS == "" }) {
		m.dropCache("SetMessages")
		return
	}
	for i := range msgs {
		if prev, ok := old[msgs[i].TS]; ok && !reflect.DeepEqual(*prev, msgs[i]) {
			m.markStale(msgs[i].TS)
		}
	}
	m.markRelayout()
}

// coldEmojiProbe wraps the emoji fetcher for one entry's render and
// records whether any emoji took emoji.Place's cold path (nothing
// prerendered yet: a blank reservation is drawn and a fetch started).
type coldEmojiProbe struct {
	emojiutil.PlaceFetcher
	cold bool
}

func (p *coldEmojiProbe) Prerendered(key string, cellTarget goimage.Point, proto imgpkg.Protocol) (imgpkg.Render, bool) {
	r, ok := p.PlaceFetcher.Prerendered(key, cellTarget, proto)
	if !ok {
		p.cold = true
	}
	return r, ok
}

// reusedEntry returns the entry buildCache rendered last time for
// m.messages[i], re-indexed to i, when reuse is on and it is still
// current: the message is not stale and its trailing spacer (after
// every message but the last) is unchanged.
func (m *Model) reusedEntry(i int, reuse bool, old []entrylist.Entry, oldCache []EntryPayload) (entrylist.Entry, EntryPayload, bool) {
	if !reuse {
		return entrylist.Entry{}, EntryPayload{}, false
	}
	ts := m.messages[i].TS
	if _, stale := m.staleEntries[ts]; stale {
		return entrylist.Entry{}, EntryPayload{}, false
	}
	idx, ok := m.list.IndexOf(ts)
	if !ok || m.groupingChanged(i, old[idx], oldCache[idx]) { // fork: grouping_fork.go
		return entrylist.Entry{}, EntryPayload{}, false
	}
	e := old[idx]
	e.Ref = i
	return e, oldCache[idx], true
}
