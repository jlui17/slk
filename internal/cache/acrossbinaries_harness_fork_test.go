package cache

import (
	"archive/tar"
	"bufio"
	"bytes"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

// What TestAcrossBinaries stands on: an older commit's cache package
// built from git into a process (acrossBuild, acrossProc), and a cache
// file read as rows by the test's own connection (acrossFile).

// acrossRepo is the checkout's root, from this package's folder.
const acrossRepo = "../.."

// acrossGit runs git in the checkout. The backend container runs as
// root on a checkout another user owns, which git refuses without
// safe.directory.
func acrossGit(args ...string) (string, error) {
	cmd := exec.Command("git", append([]string{"-c", "safe.directory=*", "-C", acrossRepo}, args...)...)
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	out, err := cmd.Output()
	if err != nil {
		return "", fmt.Errorf("git %s: %v: %s", strings.Join(args, " "), err, strings.TrimSpace(stderr.String()))
	}
	return strings.TrimSpace(string(out)), nil
}

// acrossHistory skips the test where the older commits cannot be had: a
// tree that is no git checkout (a source archive, a nix build) or a
// shallow clone (CI's). In a checkout with history and no git to read
// it, the test fails: that is the landing gate's own setup broken.
func acrossHistory(t *testing.T) {
	t.Helper()
	if _, err := os.Stat(filepath.Join(acrossRepo, ".git")); err != nil {
		t.Skip("not a git checkout, so no older commit to build: the check of older slks on one cache needs the repo's history")
	}
	if _, err := exec.LookPath("git"); err != nil {
		t.Fatal("this is a git checkout and git is not on PATH: the check of older slks on one cache builds older commits from git. Install git where the tests run (tools/go.sh's image has it)")
	}
	shallow, err := acrossGit("rev-parse", "--is-shallow-repository")
	if err != nil {
		// A worktree's .git is a file that names its folder in the main
		// checkout. tools/go.sh runs a worktree from outside the main
		// checkout in a container that mounts the worktree alone.
		if dot, readErr := os.ReadFile(filepath.Join(acrossRepo, ".git")); readErr == nil {
			if dir, ok := strings.CutPrefix(strings.TrimSpace(string(dot)), "gitdir: "); ok {
				if _, statErr := os.Stat(dir); statErr != nil {
					t.Skipf("this worktree's git folder (%s) is not reachable here, so no older commit to build: the check of older slks on one cache needs the repo's history. Run it from the main checkout or a worktree under it", dir)
				}
			}
		}
		t.Fatal(err)
	}
	if shallow == "true" {
		t.Skip("a shallow clone, so no older commit to build: the check of older slks on one cache needs the repo's history (git fetch --unshallow)")
	}
}

// acrossMainRefs is where main is looked for, in this order: the local
// branch, then the remote's (a clone that has not checked main out).
var acrossMainRefs = []string{"refs/heads/main", "refs/remotes/origin/main"}

// acrossFrom is the commit whose first-parent line the older builds are
// taken from: the newest commit HEAD shares with main. The slks on the
// owner's machine are built from main, so main's commits are the older
// builds; a branch's own commits were never one. On main that commit is
// HEAD. In a worktree it is where the branch left main or last merged
// it (a worktree reads the repository's refs). In the landing gate's
// worktree, squashed commits on top of main, it is main's tip. where
// says which, for the test's log.
//
// With no main to be found (a clone of one branch alone) it is HEAD,
// as it was before, and where says so: on a branch the older builds
// are then the branch's own commits, and a fault in what main's builds
// stored can pass.
func acrossFrom() (commit, where string) {
	for _, ref := range acrossMainRefs {
		if _, err := acrossGit("rev-parse", "--verify", "--quiet", ref+"^{commit}"); err != nil {
			continue
		}
		base, err := acrossGit("merge-base", "HEAD", ref)
		if err != nil || base == "" {
			continue
		}
		return base, fmt.Sprintf("the older builds are main's: the commits of the first-parent line of %.8s, the newest commit HEAD shares with %s", base, ref)
	}
	return "HEAD", fmt.Sprintf("NO MAIN FOUND: none of %s is a commit HEAD shares history with, so the older builds are the commits of HEAD's own first-parent line. On a branch those are the branch's own commits and not the builds the owner's slks run, so this run does not show that this tree holds beside them. Fetch main (git fetch origin main) and run it again",
		strings.Join(acrossMainRefs, ", "))
}

// The older builds come from main's line wherever HEAD is, and with no
// main to be found from HEAD's own, said in words a reader cannot miss
// in the test's log.
func TestAcrossFrom_MainsLineOrSaysThereIsNoMain(t *testing.T) {
	acrossHistory(t)
	refs := acrossMainRefs
	defer func() { acrossMainRefs = refs }()

	if from, where := acrossFrom(); from != "HEAD" {
		if _, err := acrossGit("merge-base", "--is-ancestor", from, "HEAD"); err != nil {
			t.Errorf("the older builds are taken from %s, which is not in HEAD's history: %v", from, err)
		}
		if !strings.Contains(where, "the older builds are main's") {
			t.Errorf("with main found, the test's log says %q, want that the older builds are main's", where)
		}
	}
	acrossMainRefs = []string{"refs/heads/no-branch-of-this-name"}
	if from, where := acrossFrom(); from != "HEAD" || !strings.HasPrefix(where, "NO MAIN FOUND") {
		t.Errorf("with no main, the older builds are taken from %q and the test's log says %q, want HEAD and a line that starts NO MAIN FOUND", from, where)
	}
}

// acrossChanged is the newest n commits of from's first-parent line
// that changed the cache package's code (acrossPaths), newest first,
// back to the commit since when since is one; every one when n is 0.
func acrossChanged(t *testing.T, from string, n int, since string) []string {
	t.Helper()
	args := []string{"log", "--first-parent", "--format=%H"}
	if n > 0 {
		args = append(args, "-n", strconv.Itoa(n))
	}
	revs := from
	if since != "" {
		revs = since + "^.." + from
	}
	args = append(append(args, revs, "--"), strings.Fields(acrossPaths)...)
	out, err := acrossGit(args...)
	if err != nil {
		t.Fatal(err)
	}
	return strings.Fields(out)
}

// acrossUpstreamBase is the upstream commit the fork last merged, as
// tools/fork-boundary.tsv records it (tools/fork-boundary.py keeps that
// row true).
func acrossUpstreamBase(t *testing.T) string {
	t.Helper()
	tsv, err := os.ReadFile(filepath.Join(acrossRepo, "tools", "fork-boundary.tsv"))
	if err != nil {
		t.Fatal(err)
	}
	for _, line := range strings.Split(string(tsv), "\n") {
		if f := strings.Split(line, "\t"); len(f) >= 4 && f[0] == "." && f[1] == "base" {
			return f[3]
		}
	}
	t.Fatal("tools/fork-boundary.tsv has no base row (. base <commit>): the check of older slks takes the upstream commit the fork last merged from it")
	return ""
}

// acrossBuild is one build of the driver: a commit's cache package, or
// the working tree's.
type acrossBuild struct {
	name   string // the commit's short hash, or "this tree"
	commit string // empty for the working tree
	what   string // the commit's subject
	exe    string
	src    string // the module root the driver reads parameter names from
	// uncallable says once which methods the driver cannot call.
	uncallable sync.Once
}

// has says the build's commit has commit in its history. The working
// tree's build has every commit of HEAD's.
func (b *acrossBuild) has(commit string) bool {
	at := b.commit
	if at == "" {
		at = "HEAD"
	}
	_, err := acrossGit("merge-base", "--is-ancestor", commit, at)
	return err == nil
}

// acrossGo runs the go command in dir.
func acrossGo(dir string, args ...string) error {
	cmd := exec.Command("go", args...)
	cmd.Dir = dir
	cmd.Env = append(os.Environ(), "GOWORK=off")
	if out, err := cmd.CombinedOutput(); err != nil {
		return fmt.Errorf("go %s in %s: %v\n%s", strings.Join(args, " "), dir, err, out)
	}
	return nil
}

// acrossBuildTree builds the driver against the working tree's cache
// package.
func acrossBuildTree(dir string) (*acrossBuild, error) {
	exe := filepath.Join(dir, "cachedriver-this-tree")
	// -trimpath, as tools/go.sh builds: the folder's path stays out of
	// the build cache's keys, so a second run compiles nothing.
	if err := acrossGo(".", "build", "-trimpath", "-o", exe, "./cachedriver"); err != nil {
		return nil, err
	}
	root, err := filepath.Abs(acrossRepo)
	if err != nil {
		return nil, err
	}
	return &acrossBuild{name: "this tree", what: "the working tree", exe: exe, src: root}, nil
}

// acrossBuildCommit builds the driver against commit's own cache
// package: the commit's go.mod, go.sum and internal/ from git into a
// folder under dir, this tree's driver beside its cache package.
func acrossBuildCommit(dir, commit string) (*acrossBuild, error) {
	short := commit
	if len(short) > 8 {
		short = short[:8]
	}
	src := filepath.Join(dir, short)
	// The whole archive is read before any of it is used: a reader that
	// stops at the tar's end leaves git writing its padding into a pipe
	// nobody reads, and git archive then never exits.
	archive := exec.Command("git", "-c", "safe.directory=*", "-C", acrossRepo, "archive", "--format=tar", commit, "go.mod", "go.sum", "internal")
	var stderr bytes.Buffer
	archive.Stderr = &stderr
	tarball, err := archive.Output()
	if err != nil {
		return nil, fmt.Errorf("git archive %s: %v: %s", commit, err, stderr.String())
	}
	tr := tar.NewReader(bytes.NewReader(tarball))
	for {
		h, err := tr.Next()
		if err == io.EOF {
			break
		}
		if err != nil {
			return nil, fmt.Errorf("git archive %s: %v", commit, err)
		}
		if h.Typeflag != tar.TypeReg || strings.HasSuffix(h.Name, "_test.go") || strings.Contains(h.Name, "/testdata/") || !filepath.IsLocal(h.Name) {
			continue
		}
		path := filepath.Join(src, h.Name)
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			return nil, err
		}
		body, err := io.ReadAll(tr)
		if err != nil {
			return nil, err
		}
		if err := os.WriteFile(path, body, 0o644); err != nil {
			return nil, err
		}
	}
	driver, err := os.ReadFile("cachedriver/main.go")
	if err != nil {
		return nil, err
	}
	into := filepath.Join(src, "internal", "cache", "cachedriver")
	if err := os.MkdirAll(into, 0o755); err != nil {
		return nil, err
	}
	if err := os.WriteFile(filepath.Join(into, "main.go"), driver, 0o644); err != nil {
		return nil, err
	}
	exe := filepath.Join(dir, "cachedriver-"+short)
	if err := acrossGo(src, "build", "-trimpath", "-o", exe, "./internal/cache/cachedriver"); err != nil {
		return nil, err
	}
	what, err := acrossGit("log", "-1", "--format=%s", commit)
	if err != nil {
		return nil, err
	}
	return &acrossBuild{name: short, commit: commit, what: what, exe: exe, src: src}, nil
}

// The driver's lines (cachedriver/main.go).
type acrossRequest struct {
	Op     string            `json:"op"`
	DB     string            `json:"db,omitempty"`
	Path   string            `json:"path,omitempty"`
	Method string            `json:"method,omitempty"`
	Args   []json.RawMessage `json:"args,omitempty"`
	Seed   uint64            `json:"seed,omitempty"`
	N      int               `json:"n,omitempty"`
}

type acrossCall struct {
	Method string            `json:"method"`
	Args   []json.RawMessage `json:"args"`
	Names  []string          `json:"names"` // each parameter's name in the build that drew the call
}

// noChannel says the call names an empty channel: a parameter or a
// field whose name has "channel" in it and whose value is "". From the
// commit that keeps a thread with no Slack thread, that is such a
// thread's key.
func (c acrossCall) noChannel() bool {
	var empty func(name string, v any) bool
	empty = func(name string, v any) bool {
		switch v := v.(type) {
		case string:
			return v == "" && strings.Contains(strings.ToLower(name), "channel")
		case map[string]any:
			for k, x := range v {
				if empty(k, x) {
					return true
				}
			}
		case []any:
			for _, x := range v {
				if empty(name, x) {
					return true
				}
			}
		}
		return false
	}
	for i, raw := range c.Args {
		var v any
		if json.Unmarshal(raw, &v) != nil || i >= len(c.Names) {
			continue
		}
		if empty(c.Names[i], v) {
			return true
		}
	}
	return false
}

func (c acrossCall) String() string {
	args := make([]string, len(c.Args))
	for i, a := range c.Args {
		args[i] = string(a)
	}
	return c.Method + "(" + strings.Join(args, ", ") + ")"
}

type acrossAnswer struct {
	Refused string            `json:"refused,omitempty"`
	Err     string            `json:"err,omitempty"`
	Panic   string            `json:"panic,omitempty"`
	Out     []json.RawMessage `json:"out,omitempty"`
	Calls   []acrossCall      `json:"calls,omitempty"`
	// Uncallable is the build's exported methods the driver draws no
	// call of, each with why.
	Uncallable []string `json:"uncallable,omitempty"`
}

// acrossProc is one running slk, as far as the cache goes: a process of
// one build with one handle on one cache file.
type acrossProc struct {
	build *acrossBuild
	cmd   *exec.Cmd
	in    io.WriteCloser
	out   *bufio.Reader
	errs  bytes.Buffer
}

// start runs the build's driver. The process ends with the test.
func (b *acrossBuild) start(t *testing.T) *acrossProc {
	t.Helper()
	p := &acrossProc{build: b, cmd: exec.Command(b.exe, b.src)}
	p.cmd.Stderr = &p.errs
	var err error
	if p.in, err = p.cmd.StdinPipe(); err != nil {
		t.Fatal(err)
	}
	out, err := p.cmd.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	p.out = bufio.NewReaderSize(out, 1<<20)
	if err := p.cmd.Start(); err != nil {
		t.Fatalf("starting the driver of %s: %v", b.name, err)
	}
	t.Cleanup(func() {
		p.in.Close()
		done := make(chan struct{})
		go func() { p.cmd.Wait(); close(done) }()
		select {
		case <-done:
		case <-time.After(5 * time.Second):
			p.cmd.Process.Kill()
			<-done
		}
	})
	return p
}

// ask sends one request and reads its answer. A process that died (a
// crash the driver's recover did not catch) is an error.
func (p *acrossProc) ask(req acrossRequest) (acrossAnswer, error) {
	line, err := json.Marshal(req)
	if err != nil {
		return acrossAnswer{}, err
	}
	if _, err := p.in.Write(append(line, '\n')); err != nil {
		return acrossAnswer{}, fmt.Errorf("the process of %s is gone: %v\n%s", p.build.name, err, p.errs.String())
	}
	got, err := p.out.ReadBytes('\n')
	if err != nil {
		return acrossAnswer{}, fmt.Errorf("the process of %s died: %v\n%s", p.build.name, err, p.errs.String())
	}
	var ans acrossAnswer
	if err := json.Unmarshal(got, &ans); err != nil {
		return acrossAnswer{}, fmt.Errorf("the process of %s answered %q: %v", p.build.name, got, err)
	}
	return ans, nil
}

// open starts slk's cache on path, as a start of that build does:
// cache.New, with its migrations. The error is cache.New's.
func (p *acrossProc) open(path string) error {
	ans, err := p.ask(acrossRequest{Op: "open", DB: "db", Path: path})
	if err != nil {
		return err
	}
	if ans.Refused != "" || ans.Err != "" {
		return errors.New(ans.Refused + ans.Err)
	}
	return nil
}

func (p *acrossProc) close() error {
	ans, err := p.ask(acrossRequest{Op: "close", DB: "db"})
	if err != nil {
		return err
	}
	if ans.Refused != "" || ans.Err != "" {
		return errors.New(ans.Refused + ans.Err)
	}
	return nil
}

// call makes one call on the process's handle.
func (p *acrossProc) call(t *testing.T, c acrossCall) acrossAnswer {
	t.Helper()
	ans, err := p.ask(acrossRequest{Op: "call", DB: "db", Method: c.Method, Args: c.Args})
	if err != nil {
		t.Fatalf("%v\nIts last call was %s", err, c)
	}
	return ans
}

// draw is n calls of the build's own methods for seed.
func (p *acrossProc) draw(t *testing.T, seed uint64, n int) []acrossCall {
	t.Helper()
	ans, err := p.ask(acrossRequest{Op: "draw", Seed: seed, N: n})
	if err != nil {
		t.Fatal(err)
	}
	// A method the driver cannot call is never checked, so it fails the
	// test, once for the build.
	if len(ans.Uncallable) > 0 {
		p.build.uncallable.Do(func() {
			t.Errorf("the driver draws no call of %d exported method(s) of %s's cache, so nothing they do is checked: %s. Teach draw in internal/cache/cachedriver/main.go to make their parameters (makeable, picker.value)",
				len(ans.Uncallable), p.build.name, strings.Join(ans.Uncallable, ", "))
		})
	}
	return ans.Calls
}

// acrossColumn is one column of a table, as PRAGMA table_info gives it.
type acrossColumn struct {
	Name, Type, Default string
	NotNull             bool
	PK                  int
}

// acrossFile is a cache file as the test reads it, beside the slks that
// have it open: one connection of its own.
type acrossFile struct {
	path string
	conn *sql.DB
	// The tables as last read, and the schema version they were read
	// at: rows reads them again only after the schema changed.
	cols   map[string][]acrossColumn
	colsAt int64
}

func acrossOpenFile(t *testing.T, path string) *acrossFile {
	t.Helper()
	conn, err := sql.Open("sqlite", path+"?_pragma=busy_timeout(5000)")
	if err != nil {
		t.Fatal(err)
	}
	// One connection: PRAGMA data_version compares two reads on the
	// same connection.
	conn.SetMaxOpenConns(1)
	t.Cleanup(func() { conn.Close() })
	return &acrossFile{path: path, conn: conn}
}

// schema is every table, index, trigger and view of the file, as its
// CREATE statement, in name order: two files with equal schemas answer
// equal text.
func (f *acrossFile) schema(t *testing.T) string {
	t.Helper()
	rows, err := f.conn.Query(`SELECT type, name, COALESCE(sql, '') FROM sqlite_master ORDER BY type, name`)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	var b strings.Builder
	for rows.Next() {
		var typ, name, stmt string
		if err := rows.Scan(&typ, &name, &stmt); err != nil {
			t.Fatal(err)
		}
		fmt.Fprintf(&b, "%s %s: %s\n", typ, name, strings.Join(strings.Fields(stmt), " "))
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	return b.String()
}

// made is every index, trigger and view of the file, by name, as its
// CREATE statement with its white space squeezed.
func (f *acrossFile) made(t *testing.T) map[string]string {
	t.Helper()
	rows, err := f.conn.Query(`SELECT type, name, COALESCE(sql, '') FROM sqlite_master WHERE type != 'table' AND name NOT LIKE 'sqlite_%'`)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	out := map[string]string{}
	for rows.Next() {
		var typ, name, stmt string
		if err := rows.Scan(&typ, &name, &stmt); err != nil {
			t.Fatal(err)
		}
		out[typ+" "+name] = strings.Join(strings.Fields(stmt), " ")
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	return out
}

// tables is the columns of every table slk keeps rows in: not the
// full-text index (a virtual table and the tables SQLite keeps behind
// it, whose rows are its own bookkeeping).
func (f *acrossFile) tables(t *testing.T) map[string][]acrossColumn {
	t.Helper()
	var version int64
	if err := f.conn.QueryRow(`PRAGMA schema_version`).Scan(&version); err != nil {
		t.Fatal(err)
	}
	if f.cols != nil && version == f.colsAt {
		return f.cols
	}
	rows, err := f.conn.Query(`SELECT name, COALESCE(sql, '') FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`)
	if err != nil {
		t.Fatal(err)
	}
	var names, virtual []string
	for rows.Next() {
		var name, stmt string
		if err := rows.Scan(&name, &stmt); err != nil {
			t.Fatal(err)
		}
		if strings.HasPrefix(strings.ToUpper(strings.TrimSpace(stmt)), "CREATE VIRTUAL TABLE") {
			virtual = append(virtual, name)
		} else {
			names = append(names, name)
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	out := map[string][]acrossColumn{}
	for _, name := range names {
		if slices.ContainsFunc(virtual, func(v string) bool { return strings.HasPrefix(name, v+"_") }) {
			continue
		}
		cols, err := f.conn.Query(`SELECT name, type, "notnull", COALESCE(dflt_value, 'NULL'), pk FROM pragma_table_info(?) ORDER BY cid`, name)
		if err != nil {
			t.Fatal(err)
		}
		for cols.Next() {
			var c acrossColumn
			if err := cols.Scan(&c.Name, &c.Type, &c.NotNull, &c.Default, &c.PK); err != nil {
				t.Fatal(err)
			}
			out[name] = append(out[name], c)
		}
		cols.Close()
		if err := cols.Err(); err != nil {
			t.Fatal(err)
		}
	}
	f.cols, f.colsAt = out, version
	return out
}

// acrossRows is every row of a file: table, then the row's key (its
// primary key's values, or its rowid where the table has none), then
// column to value as text.
type acrossRows map[string]map[string]map[string]string

// rows reads every row of the file's tables. A value the cache took
// from the clock during the test reads "<now>" (acrossMask).
func (f *acrossFile) rows(t *testing.T) acrossRows {
	t.Helper()
	out := acrossRows{}
	for table, cols := range f.tables(t) {
		out[table] = map[string]map[string]string{}
		var pk []string
		for _, c := range cols {
			if c.PK > 0 {
				pk = append(pk, c.Name)
			}
		}
		query := `SELECT * FROM "` + table + `"`
		if len(pk) == 0 {
			query = `SELECT rowid AS "(rowid)", * FROM "` + table + `"`
			pk = []string{"(rowid)"}
		}
		rows, err := f.conn.Query(query)
		if err != nil {
			t.Fatal(err)
		}
		names, err := rows.Columns()
		if err != nil {
			t.Fatal(err)
		}
		for rows.Next() {
			vals := make([]any, len(names))
			ptrs := make([]any, len(names))
			for i := range vals {
				ptrs[i] = &vals[i]
			}
			if err := rows.Scan(ptrs...); err != nil {
				t.Fatal(err)
			}
			row := map[string]string{}
			for i, n := range names {
				switch v := vals[i].(type) {
				case nil:
					row[n] = "NULL"
				case []byte:
					row[n] = string(v)
				default:
					row[n] = fmt.Sprint(v)
				}
			}
			var key []string
			for _, n := range pk {
				key = append(key, row[n])
			}
			delete(row, "(rowid)")
			for n, v := range row {
				row[n] = acrossMask(v)
			}
			out[table][strings.Join(key, "/")] = row
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			t.Fatal(err)
		}
	}
	return out
}

// version is the file's data version: it moves when any other
// connection commits a change, so the test reads the rows again only
// after a call that wrote.
func (f *acrossFile) version(t *testing.T) int64 {
	t.Helper()
	var v int64
	if err := f.conn.QueryRow(`PRAGMA data_version`).Scan(&v); err != nil {
		t.Fatal(err)
	}
	return v
}

// acrossStarted is the second the test binary started. The cache writes
// the clock's time into many rows; two runs of one call write two
// times. The walk's own times are in 2023 (the driver's drawnTimes), so
// any time from acrossStarted on is the clock's, up to acrossEnded, an
// hour on: the test is over long before, and a time the cache stores
// may be ahead of the clock (a visit's stamp is one second past the
// newest visit stored, so each visit made inside one second puts it a
// second further ahead). The end is fixed at the start, not a moment
// after now: a row is masked each time it is read, and a time ahead of
// the clock must read the same at every one of them.
var (
	acrossStarted = time.Now().Unix() - 5
	acrossEnded   = acrossStarted + 60*60
)

var (
	acrossDigits = regexp.MustCompile(`\d{10,}`)
	acrossStamp  = regexp.MustCompile(`\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})`)
)

// acrossMask is s with every time the clock gave during the test
// replaced by a word for its form: Unix seconds, milliseconds,
// microseconds or nanoseconds, or a date as JSON writes one. The form
// stays, so a time one build stores in seconds and the other in
// milliseconds still differs.
func acrossMask(s string) string {
	units := map[int]string{10: "<now>", 13: "<now in milliseconds>", 16: "<now in microseconds>", 19: "<now in nanoseconds>"}
	s = acrossDigits.ReplaceAllStringFunc(s, func(d string) string {
		if n, err := strconv.ParseInt(d[:10], 10, 64); err == nil && n >= acrossStarted && n <= acrossEnded && units[len(d)] != "" {
			return units[len(d)]
		}
		return d
	})
	return acrossStamp.ReplaceAllStringFunc(s, func(d string) string {
		if at, err := time.Parse(time.RFC3339Nano, d); err == nil && at.Unix() >= acrossStarted && at.Unix() <= acrossEnded {
			return "<now as a date>"
		}
		return d
	})
}

// A visit's stamp runs ahead of the clock (RecordChannelVisitAt), and a
// row is read and masked more than once in a walk, seconds apart: what
// the mask makes of a time must not turn on when it is asked. A time 30
// seconds ahead read as its digits until the clock came within 5
// seconds of it and as "<now>" after, so a call that touched no visit
// was reported as changing channel_visits.last_visited.
func TestAcrossMask_ATimeAheadOfTheClockIsMaskedFromTheStart(t *testing.T) {
	now := time.Now().Unix()
	for _, ahead := range []int64{0, 4, 30, 600} {
		if got := acrossMask(strconv.FormatInt(now+ahead, 10)); got != "<now>" {
			t.Errorf("a time %d s ahead of the clock is masked as %q, want <now>", ahead, got)
		}
		if got := acrossMask(time.Unix(now+ahead, 0).UTC().Format(time.RFC3339)); got != "<now as a date>" {
			t.Errorf("a date %d s ahead of the clock is masked as %q, want <now as a date>", ahead, got)
		}
	}
	for _, kept := range []string{"1700000000", strconv.FormatInt(now+25*60*60, 10), "2023-11-14T22:13:20Z"} {
		if got := acrossMask(kept); got != kept {
			t.Errorf("%s, a time the walk drew or a day ahead, is masked as %q, want it kept", kept, got)
		}
	}
}

// acrossAnswerText is a call's answer as text two runs of the call can
// be compared by: its error, and its results with every list in one
// order (a list read with no ORDER BY comes in the order of whichever
// index SQLite walked) and the clock's times masked.
func acrossAnswerText(a acrossAnswer) string {
	var b strings.Builder
	if a.Refused != "" {
		fmt.Fprintf(&b, "refused: %s", a.Refused)
	}
	if a.Panic != "" {
		fmt.Fprintf(&b, "panic: %s", a.Panic)
	}
	if a.Err != "" {
		fmt.Fprintf(&b, "error: %s", a.Err)
	}
	for _, raw := range a.Out {
		var v any
		if err := json.Unmarshal(raw, &v); err != nil {
			fmt.Fprintf(&b, " %s", raw)
			continue
		}
		sorted, _ := json.Marshal(acrossSorted(v))
		fmt.Fprintf(&b, " %s", sorted)
	}
	return acrossMask(b.String())
}

func acrossSorted(v any) any {
	switch v := v.(type) {
	case []any:
		for i := range v {
			v[i] = acrossSorted(v[i])
		}
		sort.SliceStable(v, func(i, j int) bool {
			a, _ := json.Marshal(v[i])
			b, _ := json.Marshal(v[j])
			return string(a) < string(b)
		})
	case map[string]any:
		for k := range v {
			v[k] = acrossSorted(v[k])
		}
	}
	return v
}
