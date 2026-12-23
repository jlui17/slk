package compose

import (
	"strings"
	"unicode/utf8"
)

// PutSlotText makes text the text of a conversation's slot, the visible
// one or a stored one, keeping its files: what the thread page's box
// writes into slk's box (threadpage_draft_fork.go). On the visible slot
// the cursor stays by the text it was at, and every completion closes,
// since its start offset would index text that moved.
func (m *Model) PutSlotText(teamID, channelID, threadTS, text string) {
	if channelID == "" {
		return
	}
	if key := (draftKey{teamID: teamID, channelID: channelID, threadTS: threadTS}); key != m.activeKey {
		m.ApplyRemoteDraft(teamID, channelID, threadTS, text)
		return
	}
	old := m.input.Value()
	if old == text {
		return
	}
	pos := m.cursorPosition()
	m.closePickers()
	m.input.SetValue(text)
	m.setInputCursor(movedOffset(old, text, pos))
	m.autoGrow()
	m.dirty()
}

// movedOffset is where byte offset pos of old lands in text: at the end
// it stays at the end, before the part that changed it stays, after it
// it moves with the change, and in it it goes to the change's end.
func movedOffset(old, text string, pos int) int {
	start, oldEnd, newEnd := changed(old, text)
	switch {
	case pos == len(old):
		return len(text)
	case pos <= start:
		return pos
	case pos >= oldEnd:
		return pos + len(text) - len(old)
	}
	return newEnd
}

// changed is the one span text differs from old in: old[start:oldEnd]
// became text[start:newEnd]. Both ends fall on rune boundaries.
func changed(old, text string) (start, oldEnd, newEnd int) {
	n := min(len(old), len(text))
	for start < n && old[start] == text[start] {
		start++
	}
	for start > 0 && !(runeStarts(old, start) && runeStarts(text, start)) {
		start--
	}
	end := 0
	for end < n-start && old[len(old)-1-end] == text[len(text)-1-end] {
		end++
	}
	for end > 0 && !utf8.RuneStart(old[len(old)-end]) {
		end--
	}
	return start, len(old) - end, len(text) - end
}

// runeStarts reports whether byte offset i of s starts a rune or ends s.
func runeStarts(s string, i int) bool { return i == len(s) || utf8.RuneStart(s[i]) }

// MergeText is the text a box holds when two writers changed base at
// once: theirs is what it holds now, mine what the other writer made of
// base. Two changes to different parts of base both apply. So do two
// texts typed at one place of base: theirs goes in first and mine after
// it, on two lines where that place begins a line (two texts typed into
// an empty box) and on the one line elsewhere. Base stands once: when
// it is text that was sent, and theirs is that text put back, a second
// copy of it would stay in the box after the message's echo took the
// first out (sends_landed_fork.go in internal/ui). Other changes that
// touch the same part cannot both apply, so the box holds theirs, a new
// line and mine: nothing either wrote is lost, and both show.
//
// An emptied box wins: when theirs is empty and base was not, the text
// was sent or cleared, and only what mine typed after the end of base
// stays. Any other change mine made is to text that is gone.
func MergeText(base, theirs, mine string) string {
	switch {
	case theirs == base || theirs == mine:
		return mine
	case mine == base:
		return theirs
	case theirs == "":
		after, _ := strings.CutPrefix(mine, base)
		if len(after) == len(mine) {
			return ""
		}
		return after
	}
	ts, te, tn := changed(base, theirs)
	ms, me, mn := changed(base, mine)
	tIns, mIns := theirs[ts:tn], mine[ms:mn]
	switch {
	case ts == ms && te == me && strings.HasPrefix(mIns, tIns):
		return mine // mine carries theirs on: the same change, written further
	case ts == ms && te == me && strings.HasPrefix(tIns, mIns):
		return theirs
	case ts == te && ms == me && ts == ms: // both typed at one place
		between := ""
		if (ts == 0 || base[ts-1] == '\n') && !strings.HasSuffix(tIns, "\n") && !strings.HasPrefix(mIns, "\n") {
			between = "\n"
		}
		return base[:ts] + tIns + between + mIns + base[ts:]
	case te <= ms && !(ts == te && te == ms): // theirs wholly before mine
		return base[:ts] + tIns + base[te:ms] + mIns + base[me:]
	case me <= ts && !(ms == me && me == ts): // mine wholly before theirs
		return base[:ms] + mIns + base[me:ts] + tIns + base[te:]
	}
	return theirs + "\n" + mine
}
