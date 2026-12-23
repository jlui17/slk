package cache

import (
	"flag"
	"fmt"
	"math/rand/v2"
	"path/filepath"
	"slices"
	"sort"
	"strconv"
	"strings"
	"sync"
	"testing"
)

// Several builds of slk on one cache (docs/fork.md, "Several builds of
// slk on one cache"): the owner's app and his panes are separate
// processes on one cache.db, built from different commits, for hours or
// days. TestAcrossBinaries runs each older commit's own cache package,
// built from git into a process (cachedriver), beside this tree's, on
// the same files. Both make seeded calls of every exported method they
// have, and the test reads the files' rows itself after each call.
// What must hold between an older build and the newest, each a
// sentence:
//
//   - Starts. Either starts on a file the other made or has started on;
//     the newest also two at once on an older build's file, and beside
//     an older build on a new file. The older build's start changes
//     nothing in a file the newest has started on.
//   - Kept. The newest build's start takes away or changes no table, no
//     column, no index, no trigger and no row of the older build's. It
//     only adds, and a later start of its on that file changes nothing,
//     in its own columns either.
//   - Whole. After that start the file has everything a new file has:
//     each table, each column with its type, default and key, each
//     index and trigger.
//   - Runs. After that start, every call the older build makes answers
//     as it answers on a file only it ever started.
//   - Leaves. A call of the older build changes no column and no table
//     it does not know, in any row it did not delete.
//   - Form. A call both builds have leaves the same rows, in the columns
//     the older build knows, whichever of them makes it. A difference is
//     a value in a new form, and acrossKnown says what the older build
//     makes of it.
//   - Version. A change that moves the pinned threads' version when one
//     build makes it moves it when the other does. A build from before
//     the version moves none (docs/fork.md, "Pinned threads").
//   - No panic. With both writing in turn, neither panics.
//
// The older builds are derived, not listed: the newest acrossNewest
// commits of HEAD's first-parent line that changed the cache package's
// code, none from before acrossSince, and the upstream commit the fork
// last merged (tools/fork-boundary.tsv). A commit that changes the
// cache is in the set from the next commit on.
//
// What it does not see: what an older slk's own code does with a value
// it reads (the cache hands it over as stored), a method only the
// newest build has that writes an old column in a new form, and two
// slks writing at the same instant (the calls are in turn). Nor how
// long a start waits: the driver makes a start again while the file is
// busy, for 30 seconds, so a stalled machine fails nothing here. The
// waits slk ships with are db_starts_fork_test.go's.
//
// The flags run it by hand on other commits, seeds and lengths (flags,
// since tools/go.sh passes its arguments into docker and only a few
// named variables):
//
//	tools/go.sh test ./internal/cache/ -run TestAcrossBinaries -acrossbinaries.commits=all -timeout 20m

// acrossNewest is how many of the newest commits that changed the
// cache's code are checked: a slk older than that many changes of the
// cache is not. Each costs the test about a third of a second.
const acrossNewest = 20

// acrossSince is the oldest commit checked: the fork's merge of
// upstream's 9ae12fb0. Builds from before it do not hold beside this
// tree, by migrations no change here takes back: upstream's migration
// in that merge sets every users.version to 0 and stores users in
// another form, and from 178bcad5 back the builds claim the boot sweep
// in thread_sweep_claims, which a start drops (migrateFork). It moves
// only when a later merge brings another such migration of upstream's:
// that merge's commit goes here.
const acrossSince = "83fde3af20beb29fb4011c4ce9d80802bd82492f"

// acrossPaths is the cache package's code as git names it, with a space
// between the paths: the driver, the model, test files and their data
// are not the cache's code. A commit that changes only a package the
// cache imports is not in the set: the statements are the cache
// package's.
const acrossPaths = "internal/cache :(exclude)*_test.go :(exclude)internal/cache/testdata :(exclude)internal/cache/cachedriver :(exclude)internal/cache/pinnedmodel"

// tools/gui-status.sh reads the three constants above from this file,
// each on a line of its own that starts "const <name> = ", to say when
// the app's build is older than every build of the set.

var (
	acrossCommits = flag.String("acrossbinaries.commits", "", "the older commits to check, by hash and comma; or a number, for that many of the newest commits that changed the cache's code; or all")
	acrossSeed    = flag.Uint64("acrossbinaries.seed", 1, "the seed of the calls")
	acrossSteps   = flag.Int("acrossbinaries.steps", 600, "how many calls each build makes")
)

// acrossKnown is what does not hold today between this tree and an
// older build of the set, and why that is as meant. The key is what the
// failure names in brackets: the sentence and its case. An entry holds
// for the builds from before its commit, and fails the test once no
// build of the set shows it any more: take it out then.
var acrossKnown = map[string]struct{ before, why string }{
	"Form: a pinned thread with no channel": {"f26844b8", `From f26844b8 a pinned thread, its session and its options with no channel are a thread with no Slack thread, kept under "t3:" and the workspace's id (threadWorkspace), where no older build looks: it lists none, and its write by such a key lands beside the thread (docs/fork.md, "A thread with no Slack thread"; TestOlderSlk_*). No build before that commit stored a pinned thread with no channel.`},
}

// acrossAdvice is what a failure of each sentence tells its reader to do.
var acrossAdvice = map[string]string{
	"Starts":   "A slk of one build that cannot start on the cache while one of the other runs is a pane or the app that does not come up. A migration must run twice and by two slks at once (addColumn and runOnce in db_fork.go), and may name only what every older build's file has by then.",
	"Kept":     "An older slk still running reads and writes that table, column or row. A migration only adds: a new column with a default (addColumn), a new table, a new index. To retire something, stop using it and leave it in the file. A statement that rewrites rows runs once for the file (runOnce), never at every start: each restart of a pane would undo what slk stored since.",
	"Whole":    "A file an older build made lacks what this tree's statements name, so they fail on the owner's cache and pass on a new one. What CREATE TABLE gains, a migration adds to a file that exists: addColumn for a column, CREATE INDEX IF NOT EXISTS for an index (migrateFork in db_fork.go).",
	"Runs":     "The newest build's start changed what an older slk still running is answered, or made a statement of its fail. Add beside what is there, with a default, and leave the older build's rows, indexes and constraints as they are.",
	"Leaves":   "The older build's statement replaced the row, so the newer column went back to its default: the newest build lost what it stored there. Keep such a value in a table of its own keyed by the row, where an older build's INSERT OR REPLACE or delete-and-insert does not reach it.",
	"Form":     "The newest build writes another value than the older one for the same call, into a column the older one reads. If the older build reads the new value as meant, or never sees it, say so in acrossKnown in acrossbinaries_fork_test.go under the key in brackets; if not, keep the old form in that column and put the new one in a column of its own.",
	"Version":  "Other slks read the pinned threads again only when the version moves (writePinnedThreads in pinnedthreads_fork.go). A write that changes what they read and moves none is seen only at their next start.",
	"No panic": "One build wrote a row the other cannot take. Write old columns in the form older builds wrote them, and take every value an older build left.",
}

// acrossFinding is one thing that did not hold, by sentence and key,
// with the first case seen and how many there were.
type acrossFinding struct {
	sentence, key, first string
	count                int
}

type acrossFindings struct {
	older *acrossBuild
	all   map[string]*acrossFinding
	known map[string]bool // the entries of acrossKnown a finding matched
}

func (f *acrossFindings) add(sentence, key, format string, args ...any) {
	id := sentence + ": " + key
	if k, ok := acrossKnown[id]; ok && !f.older.has(k.before) {
		if f.known == nil {
			f.known = map[string]bool{}
		}
		f.known[id] = true
		return
	}
	if f.all == nil {
		f.all = map[string]*acrossFinding{}
	}
	if got := f.all[id]; got != nil {
		got.count++
		return
	}
	f.all[id] = &acrossFinding{sentence: sentence, key: key, first: fmt.Sprintf(format, args...), count: 1}
}

func (f *acrossFindings) sorted() []*acrossFinding {
	out := make([]*acrossFinding, 0, len(f.all))
	for _, x := range f.all {
		out = append(out, x)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].sentence != out[j].sentence {
			return out[i].sentence < out[j].sentence
		}
		return out[i].key < out[j].key
	})
	return out
}

// acrossWorld is one cache file and the test's last read of its rows.
type acrossWorld struct {
	file *acrossFile
	rows acrossRows
	seen int64 // the file's data version when rows was read
}

func acrossNewWorld(t *testing.T, path string) *acrossWorld {
	t.Helper()
	return &acrossWorld{file: acrossOpenFile(t, path)}
}

// read reads the rows again if a slk changed the file since they were
// read, and says whether one did.
func (w *acrossWorld) read(t *testing.T) bool {
	t.Helper()
	if v := w.file.version(t); w.rows != nil && v == w.seen {
		return false
	}
	w.reread(t)
	return true
}

// reread reads the rows whatever the data version says: it does not
// move for a write the test's own connection made.
func (w *acrossWorld) reread(t *testing.T) {
	t.Helper()
	w.rows = w.file.rows(t)
	w.seen = w.file.version(t)
}

// acrossChange is one difference between two reads of a file's rows: a
// cell of a row both reads have, or a row only one has (column "(row)").
type acrossChange struct{ table, column, row, was, now string }

// where is the change's place, without its row: what a list is keyed by.
func (c acrossChange) where() string {
	if c.column == "(row)" {
		return c.table + " (row)"
	}
	return c.table + "." + c.column
}

func (c acrossChange) String() string {
	switch {
	case c.column != "(row)":
		return fmt.Sprintf("%s.%s of row %s went from %q to %q", c.table, c.column, c.row, c.was, c.now)
	case c.now == "":
		return fmt.Sprintf("row %s of %s is gone (it was %s)", c.row, c.table, c.was)
	}
	return fmt.Sprintf("row %s of %s is new (%s)", c.row, c.table, c.now)
}

// acrossChanges is every difference between was and now in the tables
// and columns cols names, in one order.
func acrossChanges(was, now acrossRows, cols map[string][]acrossColumn) []acrossChange {
	var out []acrossChange
	whole := func(columns []acrossColumn, row map[string]string) string {
		var b strings.Builder
		for _, c := range columns {
			fmt.Fprintf(&b, "%s=%s ", c.Name, row[c.Name])
		}
		return strings.TrimSpace(b.String())
	}
	for table, columns := range cols {
		for key, w := range was[table] {
			n, ok := now[table][key]
			if !ok {
				out = append(out, acrossChange{table, "(row)", key, whole(columns, w), ""})
				continue
			}
			for _, c := range columns {
				if w[c.Name] != n[c.Name] {
					out = append(out, acrossChange{table, c.Name, key, w[c.Name], n[c.Name]})
				}
			}
		}
		for key, n := range now[table] {
			if _, ok := was[table][key]; !ok {
				out = append(out, acrossChange{table, "(row)", key, "", whole(columns, n)})
			}
		}
	}
	sort.Slice(out, func(i, j int) bool { return fmt.Sprint(out[i]) < fmt.Sprint(out[j]) })
	return out
}

// acrossOnly is the columns newer has and older lacks, by table; a table
// older lacks is there whole.
func acrossOnly(older, newer map[string][]acrossColumn) map[string][]acrossColumn {
	out := map[string][]acrossColumn{}
	for table, cols := range newer {
		for _, c := range cols {
			if !slices.ContainsFunc(older[table], func(o acrossColumn) bool { return o.Name == c.Name }) {
				out[table] = append(out[table], c)
			}
		}
	}
	return out
}

// acrossVersionTable holds the pinned threads' version
// (migratePinnedThreads). The Form sentence leaves it out: whether a
// call moves it is the Version sentence's.
const acrossVersionTable = "agent_thread_marks_version"

// pinnedVersion is the pinned threads' version as the file holds it,
// and 0 in a file with none, an older build's.
func (f *acrossFile) pinnedVersion() (v int64) {
	_ = f.conn.QueryRow(`SELECT version FROM ` + acrossVersionTable + ` WHERE id = 1`).Scan(&v)
	return v
}

// acrossAlone is what a build's calls do on a file only it has: where
// (acrossChange.where) a call of its changed a row with the version
// moving, and without; how many calls changed a row, and in which
// tables. A walk that changes nothing checks nothing.
type acrossAlone struct {
	moved, still map[string]bool
	changing     int
	written      map[string]bool
}

func (a *acrossAlone) note(changes []acrossChange, moved bool) {
	if a.moved == nil {
		a.moved, a.still, a.written = map[string]bool{}, map[string]bool{}, map[string]bool{}
	}
	if len(changes) > 0 {
		a.changing++
	}
	for _, c := range changes {
		a.written[c.table] = true
		switch {
		case c.table == acrossVersionTable:
		case moved:
			a.moved[c.where()] = true
		default:
			a.still[c.where()] = true
		}
	}
}

// moves says a change there always came with a move of the version.
func (a *acrossAlone) moves(where string) bool { return a.moved[where] && !a.still[where] }

// acrossWalkAlone makes build's own calls for seed on a new file, alone.
func acrossWalkAlone(t *testing.T, build *acrossBuild, seed uint64, steps int) *acrossAlone {
	t.Helper()
	w := acrossNewWorld(t, filepath.Join(t.TempDir(), "alone.db"))
	p := build.start(t)
	if err := p.open(w.file.path); err != nil {
		t.Fatalf("%s cannot start on a new file: %v", build.name, err)
	}
	cols := w.file.tables(t)
	w.read(t)
	var alone acrossAlone
	for _, c := range p.draw(t, seed, steps) {
		was, v := w.rows, w.file.pinnedVersion()
		p.call(t, c)
		var changes []acrossChange
		if w.read(t) {
			changes = acrossChanges(was, w.rows, cols)
		}
		alone.note(changes, w.file.pinnedVersion() != v)
	}
	return &alone
}

// acrossRun is one older build beside the newest.
type acrossRun struct {
	older, newer *acrossBuild
	newerAlone   *acrossAlone
	// What a file only the newest build started on has: its tables'
	// columns, and its indexes and triggers.
	newCols map[string][]acrossColumn
	newMade map[string]string
	seed    uint64
	steps   int
	found   acrossFindings
}

func (r *acrossRun) must(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

// startAtOnce starts one slk of each build at once on path and answers
// the first error of a start of the newest build. An older build's own
// start may fail beside another's (it adds upstream's columns the old
// way, addColumnIfMissing), and no change to this tree mends that.
func (r *acrossRun) startAtOnce(t *testing.T, path string, builds ...*acrossBuild) error {
	t.Helper()
	errs := make([]error, len(builds))
	var wg sync.WaitGroup
	for i, b := range builds {
		p := b.start(t)
		wg.Add(1)
		go func() {
			defer wg.Done()
			errs[i] = p.open(path)
		}()
	}
	wg.Wait()
	for i, b := range builds {
		if b == r.newer && errs[i] != nil {
			return errs[i]
		}
	}
	return nil
}

// keptSchema adds a Kept finding for each column, index and trigger of
// the older build's file (cols, made) that a file this tree started on
// (now, nowMade) lacks or has changed, and says whether every table and
// column is still there.
func (r *acrossRun) keptSchema(cols, now map[string][]acrossColumn, made, nowMade map[string]string) bool {
	older, all := r.older.name, true
	for table, columns := range cols {
		for _, c := range columns {
			i := slices.IndexFunc(now[table], func(n acrossColumn) bool { return n.Name == c.Name })
			if i < 0 {
				all = false
				r.found.add("Kept", table+"."+c.Name, "this tree's start on a file %s made took away %s.%s", older, table, c.Name)
			} else if now[table][i] != c {
				r.found.add("Kept", table+"."+c.Name, "this tree's start on a file %s made changed the column %s.%s from %+v to %+v", older, table, c.Name, c, now[table][i])
			}
		}
	}
	for name, stmt := range made {
		if nowMade[name] != stmt {
			r.found.add("Kept", name, "this tree's start on a file %s made changed the %s from %q to %q", older, name, stmt, nowMade[name])
		}
	}
	return all
}

// migrated checks Starts, Kept, Whole, Runs, Leaves and Form. The older
// build makes the same calls on four files of its own making, in step.
// Two it has alone, the first and the last to make each call: a call
// whose answer hangs on the clock answers differently on those two and
// is not judged. On the third the newest build starts a third of the
// way in, twice at once; the older one walks on and later starts
// again. On the fourth, which the newest build has started on from the
// first call, the newest build makes each call it has.
func (r *acrossRun) migrated(t *testing.T) *acrossAlone {
	t.Helper()
	dir := t.TempDir()
	older := r.older.name
	open := func(build *acrossBuild, w *acrossWorld) *acrossProc {
		t.Helper()
		p := build.start(t)
		if err := p.open(w.file.path); err != nil {
			t.Fatalf("%s cannot start on a file of its own: %v", build.name, err)
		}
		return p
	}
	alone, alone2 := acrossNewWorld(t, filepath.Join(dir, "alone.db")), acrossNewWorld(t, filepath.Join(dir, "alone2.db"))
	shared, form := acrossNewWorld(t, filepath.Join(dir, "shared.db")), acrossNewWorld(t, filepath.Join(dir, "form.db"))
	aloneA, alone2A, sharedA, formA := open(r.older, alone), open(r.older, alone2), open(r.older, shared), open(r.older, form)
	olderCols, olderMade := alone.file.tables(t), alone.file.made(t)
	formB := r.newer.start(t)
	if err := formB.open(form.file.path); err != nil {
		r.found.add("Starts", "the newest build on the older build's file", "this tree's start on a file %s made: %v", older, err)
		return nil
	}
	// The fourth file is walked while it can hold the older build's
	// rows: a start that took a column away, or made the file refuse
	// them, is found, and the walk goes on with the other three.
	formHolds := r.keptSchema(olderCols, form.file.tables(t), olderMade, form.file.made(t))
	calls := aloneA.draw(t, r.seed, r.steps)
	if len(calls) != r.steps {
		t.Fatalf("%s drew %d calls, want %d: its driver finds no method to call", older, len(calls), r.steps)
	}
	for _, w := range []*acrossWorld{alone, alone2, shared, form} {
		w.read(t)
	}

	// newerOnly is what the newest build's start added to the shared
	// file. The test fills each such column of the older build's
	// tables with a value that is no default, so a call that puts the
	// default back shows.
	var newerOnly map[string][]acrossColumn
	fill := func() {
		for table, cols := range newerOnly {
			if _, ok := olderCols[table]; !ok {
				continue
			}
			for _, c := range cols {
				val := "'kept by the newest build'"
				if strings.Contains(strings.ToUpper(c.Type), "INT") {
					val = "7"
				}
				if _, err := shared.file.conn.Exec(`UPDATE "` + table + `" SET "` + c.Name + `" = ` + val + ` WHERE "` + c.Name + `" IS NOT ` + val); err != nil {
					t.Fatalf("filling %s.%s: %v", table, c.Name, err)
				}
			}
		}
		shared.reread(t)
	}
	var seen acrossAlone
	byNewest := 0
	step := func(i int, migrated bool) {
		t.Helper()
		c := calls[i]
		was, v := alone.rows, alone.file.pinnedVersion()
		first := acrossAnswerText(aloneA.call(t, c))
		var changes []acrossChange
		if alone.read(t) {
			changes = acrossChanges(was, alone.rows, olderCols)
		}
		seen.note(changes, alone.file.pinnedVersion() != v)

		wasShared := shared.rows
		second := acrossAnswerText(sharedA.call(t, c))
		last := acrossAnswerText(alone2A.call(t, c))
		if migrated && first == last && second != first {
			r.found.add("Runs", c.Method, "call %d of %s, %s, answers on the file this tree started on\n      %.400s\n    and on a file only %s started\n      %.400s", i+1, older, c, second, older, first)
		}
		if shared.read(t) && migrated {
			for _, ch := range acrossChanges(wasShared, shared.rows, newerOnly) {
				if _, known := olderCols[ch.table]; known && ch.column == "(row)" {
					continue // a row of a table the older build knows is its to add and delete
				}
				r.found.add("Leaves", c.Method+" "+ch.where(), "call %d of %s, %s: %s, which %s does not know", i+1, older, c, ch, older)
			}
			fill()
		}

		// The same call from the same rows, by the newest build where
		// it has the call.
		if !formHolds {
			return
		}
		wasForm, maker := form.rows, "this tree"
		if formB.call(t, c).Refused != "" {
			maker = older
			formA.call(t, c)
		} else {
			byNewest++
		}
		var formChanges []acrossChange
		if form.read(t) {
			formChanges = acrossChanges(wasForm, form.rows, olderCols)
		}
		differ := map[string]acrossChange{}
		for _, ch := range append(slices.Clone(changes), formChanges...) {
			if ch.table != acrossVersionTable && slices.Contains(changes, ch) != slices.Contains(formChanges, ch) {
				differ[ch.where()] = ch
			}
		}
		if len(differ) == 0 {
			return
		}
		// Bring the file back in step with the older build's own, so
		// the next call starts from the same rows again.
		_, err := form.file.conn.Exec(`ATTACH DATABASE ? AS alone`, alone.file.path)
		r.must(t, err)
		defer func() {
			_, err := form.file.conn.Exec(`DETACH DATABASE alone`)
			r.must(t, err)
			form.reread(t)
		}()
		for where, ch := range differ {
			by := older + " makes the call, on a file only it started"
			if slices.Contains(formChanges, ch) {
				by = maker + " makes the call, on a file this tree started on"
			}
			key := c.Method + " " + where
			if c.noChannel() && (ch.table == "agent_thread_marks" || strings.HasPrefix(ch.table, "pinned_thread")) {
				key = "a pinned thread with no channel"
			}
			r.found.add("Form", key, "call %d, %s: %s, only when %s", i+1, c, ch, by)
			var names []string
			for _, col := range olderCols[ch.table] {
				names = append(names, `"`+col.Name+`"`)
			}
			list := strings.Join(names, ", ")
			if _, err := form.file.conn.Exec(`DELETE FROM main."` + ch.table + `"; INSERT INTO main."` + ch.table + `" (` + list + `) SELECT ` + list + ` FROM alone."` + ch.table + `"`); err != nil {
				r.found.add("Runs", "the older build's rows in "+ch.table, "after call %d, a file this tree started on does not take the rows of %s that %s stored on a file only it started: %v", i+1, ch.table, older, err)
				formHolds = false
			}
		}
	}
	third := r.steps / 3
	for i := 0; i < third; i++ {
		step(i, false)
	}

	// The newest build starts on the older one's file, two at once, as
	// a refresh restarts every pane.
	before := shared.rows
	if err := r.startAtOnce(t, shared.file.path, r.newer, r.newer); err != nil {
		r.found.add("Starts", "the newest build on the older build's file", "two slks of this tree started at once on a file %s made, and one answered: %v", older, err)
		return &seen
	}
	shared.reread(t)
	for _, ch := range acrossChanges(before, shared.rows, olderCols) {
		if ch.column == "(row)" && ch.was == "" {
			continue // a row the start added
		}
		r.found.add("Kept", ch.where(), "this tree's start on a file %s made: %s", older, ch)
	}
	newerCols := shared.file.tables(t)
	newerOnly = acrossOnly(olderCols, newerCols)
	r.keptSchema(olderCols, newerCols, olderMade, shared.file.made(t))
	for table, cols := range r.newCols {
		for _, c := range cols {
			i := slices.IndexFunc(newerCols[table], func(n acrossColumn) bool { return n.Name == c.Name })
			if i < 0 {
				r.found.add("Whole", table+"."+c.Name, "after this tree's start, a file %s made has no %s.%s, which a new file has", older, table, c.Name)
			} else if newerCols[table][i] != c {
				r.found.add("Whole", table+"."+c.Name, "after this tree's start, a file %s made has %s.%s as %+v, and a new file as %+v", older, table, c.Name, newerCols[table][i], c)
			}
		}
	}
	has := shared.file.made(t)
	for name, stmt := range r.newMade {
		if has[name] != stmt {
			r.found.add("Whole", name, "after this tree's start, a file %s made has the %s as %q, and a new file as %q", older, name, has[name], stmt)
		}
	}
	fill()
	for i := third; i < 2*third; i++ {
		step(i, true)
	}

	// The older build starts again, on the file the newest migrated;
	// on its own files too, to stay in step.
	schema, before := shared.file.schema(t), shared.rows
	for p, w := range map[*acrossProc]*acrossWorld{aloneA: alone, alone2A: alone2} {
		r.must(t, p.close())
		r.must(t, p.open(w.file.path))
	}
	r.must(t, sharedA.close())
	if err := sharedA.open(shared.file.path); err != nil {
		r.found.add("Starts", "the older build on the file the newest started on", "%s's start on its own file, after this tree started on it: %v", older, err)
		return &seen
	}
	if after := shared.file.schema(t); after != schema {
		r.found.add("Starts", "the older build's start changes the schema", "%s's start on a file this tree had started on changed the schema.\nbefore:\n%s\nafter:\n%s", older, schema, after)
	}
	shared.reread(t)
	for _, ch := range acrossChanges(before, shared.rows, newerCols) {
		r.found.add("Starts", "the older build's start changes "+ch.where(), "%s's start on a file this tree had started on: %s", older, ch)
	}
	for i := 2 * third; i < r.steps; i++ {
		step(i, true)
	}

	// A walk that wrote little checked little.
	if seen.changing < r.steps/10 || len(seen.written)*3 < len(olderCols)*2 {
		t.Errorf("%s's walk of %d calls changed a row in %d of them and wrote %d of its %d tables: too little to check anything by. Its calls come from draw in cachedriver/main.go, which picks arguments by their names",
			older, r.steps, seen.changing, len(seen.written), len(olderCols))
	}
	if formHolds && byNewest < r.steps/2 {
		t.Errorf("this tree has %d of %s's %d calls: too few to compare what the two write by", byNewest, older, r.steps)
	}
	return &seen
}

// inTurn checks Starts on a file the newest build made, Leaves, Version
// and No panic: the older build starts on that file and both make their
// own calls in turn. Then the newest build starts on it once more, and
// Kept is that this start changes nothing.
func (r *acrossRun) inTurn(t *testing.T, olderAlone *acrossAlone) {
	t.Helper()
	older := r.older.name
	if err := r.startAtOnce(t, filepath.Join(t.TempDir(), "at-once.db"), r.older, r.newer); err != nil {
		r.found.add("Starts", "both at once on a new file", "%s and this tree started at once on a new file, and this tree's slk answered: %v", older, err)
	}
	w := acrossNewWorld(t, filepath.Join(t.TempDir(), "in-turn.db"))
	a, b := r.older.start(t), r.newer.start(t)
	r.must(t, b.open(w.file.path))
	if err := a.open(w.file.path); err != nil {
		r.found.add("Starts", "the older build on a file the newest made", "%s's start on a file this tree made: %v", older, err)
		return
	}
	solo := acrossNewWorld(t, filepath.Join(t.TempDir(), "older.db"))
	p := r.older.start(t)
	r.must(t, p.open(solo.file.path))
	olderCols := solo.file.tables(t)
	cols := w.file.tables(t)
	for table, columns := range olderCols {
		for _, c := range columns {
			if !slices.ContainsFunc(cols[table], func(n acrossColumn) bool { return n.Name == c.Name }) {
				r.found.add("Kept", table+"."+c.Name, "a file this tree made has no %s.%s after %s started on it, and %s writes it", table, c.Name, older, older)
			}
		}
	}
	newerOnly := acrossOnly(olderCols, cols)
	_, olderHasVersion := olderCols[acrossVersionTable]

	callsA, callsB := a.draw(t, r.seed, r.steps), b.draw(t, r.seed, r.steps)
	turn := rand.New(rand.NewPCG(r.seed, 0x7475726e))
	w.read(t)
	for ia, ib := 0, 0; ia < len(callsA) || ib < len(callsB); {
		byOlder := ib >= len(callsB) || (ia < len(callsA) && turn.IntN(2) == 0)
		who, proc, other := "this tree", b, olderAlone
		c := acrossCall{}
		if byOlder {
			who, proc, other = older, a, r.newerAlone
			c, ia = callsA[ia], ia+1
		} else {
			c, ib = callsB[ib], ib+1
		}
		was, v := w.rows, w.file.pinnedVersion()
		if ans := proc.call(t, c); ans.Panic != "" {
			r.found.add("No panic", who+" in "+c.Method, "%s, by %s, beside the other build's rows: panic: %s", c, who, ans.Panic)
		}
		if !w.read(t) {
			continue
		}
		// A build with no version moves none, and the newest build's
		// moves are judged by a build that has one.
		if w.file.pinnedVersion() == v && olderHasVersion {
			for _, ch := range acrossChanges(was, w.rows, cols) {
				if other.moves(ch.where()) {
					r.found.add("Version", who+"'s "+c.Method+" "+ch.where(), "%s, by %s: %s, and the version stayed at %d. That change moves it when the other build makes it", c, who, ch, v)
				}
			}
		}
		if !byOlder {
			continue
		}
		for _, ch := range acrossChanges(was, w.rows, newerOnly) {
			if _, known := olderCols[ch.table]; known && ch.column == "(row)" {
				continue
			}
			r.found.add("Leaves", c.Method+" "+ch.where(), "%s, by %s: %s, which %s does not know", c, who, ch, who)
		}
	}

	// A pane restarts: this tree starts again on the file both wrote.
	w.reread(t)
	schema, before := w.file.schema(t), w.rows
	r.must(t, b.close())
	if err := b.open(w.file.path); err != nil {
		r.found.add("Starts", "the newest build again on a file both wrote", "this tree's second start on a file it made, after it and %s wrote it: %v", older, err)
		return
	}
	if after := w.file.schema(t); after != schema {
		r.found.add("Kept", "the newest build's second start changes the schema", "this tree's second start on a file it made, after it and %s wrote it, changed the schema.\nbefore:\n%s\nafter:\n%s", older, schema, after)
	}
	w.reread(t)
	for _, ch := range acrossChanges(before, w.rows, cols) {
		r.found.add("Kept", "the newest build's second start changes "+ch.where(), "this tree's second start on a file it made, after it and %s wrote it: %s", older, ch)
	}
}

// acrossOlderCommits is the older commits to check: the set, or what
// -acrossbinaries.commits names.
func acrossOlderCommits(t *testing.T) (commits []string, theSet bool) {
	t.Helper()
	switch flag := *acrossCommits; {
	case flag == "":
		commits = acrossChanged(t, acrossNewest, acrossSince)
		if len(commits) == 0 {
			t.Fatalf("git names no commit of HEAD's history since %.8s (acrossSince) that changed the cache's code, so no older build would be checked: acrossChanged in acrossbinaries_harness_fork_test.go asks git for them by the cache package's path", acrossSince)
		}
		if base := acrossUpstreamBase(t); !slices.Contains(commits, base) {
			commits = append(commits, base)
		}
		return commits, true
	case flag == "all":
		return acrossChanged(t, 0, ""), false
	default:
		if n, err := strconv.Atoi(flag); err == nil && n > 0 && n < 1000 {
			return acrossChanged(t, n, ""), false
		}
		for _, c := range strings.Split(flag, ",") {
			full, err := acrossGit("rev-parse", "--verify", c+"^{commit}")
			if err != nil {
				t.Fatalf("-acrossbinaries.commits names %q, which is no commit here: %v", c, err)
			}
			commits = append(commits, full)
		}
		return commits, false
	}
}

func TestAcrossBinaries(t *testing.T) {
	acrossHistory(t)
	dir := t.TempDir()
	newer, err := acrossBuildTree(dir)
	if err != nil {
		t.Fatal(err)
	}
	commits, theSet := acrossOlderCommits(t)
	if len(commits) == 0 {
		t.Fatal("-acrossbinaries.commits names no commit, so nothing is checked")
	}
	newerAlone := acrossWalkAlone(t, newer, *acrossSeed, *acrossSteps)
	newFile := acrossOpenFile(t, filepath.Join(dir, "new.db"))
	if err := newer.start(t).open(newFile.path); err != nil {
		t.Fatalf("this tree cannot start on a new file: %v", err)
	}
	newCols, newMade := newFile.tables(t), newFile.made(t)
	var mu sync.Mutex
	known := map[string]bool{}
	t.Run("older", func(t *testing.T) {
		for _, commit := range commits {
			t.Run(commit[:8], func(t *testing.T) {
				t.Parallel()
				older, err := acrossBuildCommit(dir, commit)
				if err != nil {
					t.Fatalf("building the cache of %s: %v", commit[:8], err)
				}
				r := &acrossRun{older: older, newer: newer, newerAlone: newerAlone, newCols: newCols, newMade: newMade, seed: *acrossSeed, steps: *acrossSteps}
				r.found.older = older
				if olderAlone := r.migrated(t); olderAlone != nil {
					r.inTurn(t, olderAlone)
				}
				mu.Lock()
				for id := range r.found.known {
					known[id] = true
				}
				mu.Unlock()
				found := r.found.sorted()
				if len(found) == 0 {
					return
				}
				var b strings.Builder
				fmt.Fprintf(&b, "a slk built from %s (%s) and a slk built from this tree, on one cache: what does not hold, in %d places. Run it again with: tools/go.sh test ./internal/cache/ -run TestAcrossBinaries -acrossbinaries.commits=%s -acrossbinaries.seed=%d -acrossbinaries.steps=%d\n",
					older.name, older.what, len(found), older.name, r.seed, r.steps)
				advised := map[string]bool{}
				for i, f := range found {
					if i == 12 {
						fmt.Fprintf(&b, "  and %d more.\n", len(found)-i)
						break
					}
					fmt.Fprintf(&b, "  %s [%s: %s]", f.sentence, f.sentence, f.key)
					if f.count > 1 {
						fmt.Fprintf(&b, " (%d times; the first)", f.count)
					}
					fmt.Fprintf(&b, ":\n    %s\n", f.first)
					if !advised[f.sentence] {
						advised[f.sentence] = true
						fmt.Fprintf(&b, "    %s\n", acrossAdvice[f.sentence])
					}
				}
				t.Error(b.String())
			})
		}
	})
	// The list is judged by a whole run of the set: not by hand on other
	// commits or other calls, and not when a build's run stopped early.
	if !theSet || *acrossSeed != 1 || *acrossSteps != 600 || t.Failed() {
		return
	}
	for id, k := range acrossKnown {
		if !known[id] {
			t.Errorf("acrossKnown lists %q for builds from before %s, and no older build of the set shows it any more: take it off the list in acrossbinaries_fork_test.go", id, k.before)
		}
	}
}
