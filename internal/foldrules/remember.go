package foldrules

import (
	"hash/maphash"
	"sync"
)

// The page draws a conversation whole after any change in it, so a Set
// is asked about the same messages again and again. It remembers its
// answers by everything an answer is worked out from: the message's
// place, sender and mention, and its text, by the Source the text is
// read from. The rules are not in the key, for a Set never changes: a
// rule changed is another Set, which remembers nothing yet.

// maxRemembered is how many answers a generation of answers holds. When
// the newer one is full it takes the older one's place, so a Set
// remembers the last maxRemembered messages it was asked about, and at
// most twice as many.
const maxRemembered = 4096

type answers struct {
	sync.Mutex
	seed         maphash.Seed
	newer, older map[answerKey]answer
}

type answerKey struct {
	place          Place
	sender         string
	fromApp        bool
	mentionsReader bool
	// A Source is kept as its length and a 64-bit hash: two of one
	// conversation that share both are not to be expected.
	size int
	hash uint64
}

type answer struct {
	match   Match
	matched bool
}

func newAnswers() *answers {
	return &answers{seed: maphash.MakeSeed(), newer: map[answerKey]answer{}}
}

func (a *answers) keyOf(p Place, m Message) answerKey {
	return answerKey{place: p, sender: m.Sender, fromApp: m.FromApp, mentionsReader: m.MentionsReader,
		size: len(m.Source), hash: maphash.String(a.seed, m.Source)}
}

func (a *answers) get(k answerKey) (answer, bool) {
	a.Lock()
	defer a.Unlock()
	if known, ok := a.newer[k]; ok {
		return known, true
	}
	known, ok := a.older[k]
	if ok {
		a.put(k, known)
	}
	return known, ok
}

func (a *answers) keep(k answerKey, given answer) {
	a.Lock()
	defer a.Unlock()
	a.put(k, given)
}

func (a *answers) put(k answerKey, given answer) {
	if len(a.newer) >= maxRemembered {
		a.newer, a.older = map[answerKey]answer{}, a.newer
	}
	a.newer[k] = given
}
