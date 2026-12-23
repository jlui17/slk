// Command cachedriver is one build's cache package behind a pipe: it
// opens cache files with that build's own cache.New (again while the
// file is busy, start) and makes the calls it is told to, one JSON line
// in and one out. internal/cache's
// TestAcrossBinaries copies this file into the tree of an older commit,
// builds it there, and so has that commit's real cache code as a process
// beside the newest (docs/fork.md, "Several builds of slk on one cache").
//
// It names nothing of the cache package but New: every method is found
// and called by reflection, so the one file builds against any commit.
// Standard library only, for the same reason.
package main

import (
	"bufio"
	"encoding/json"
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
	"math/rand/v2"
	"os"
	"path/filepath"
	"reflect"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/gammons/slk/internal/cache"
)

// request is one line in. Op is "open", "close", "call" or "draw".
type request struct {
	Op     string            `json:"op"`
	DB     string            `json:"db,omitempty"`     // open, close, call: the handle's name
	Path   string            `json:"path,omitempty"`   // open: the cache file
	Method string            `json:"method,omitempty"` // call
	Args   []json.RawMessage `json:"args,omitempty"`   // call
	Seed   uint64            `json:"seed,omitempty"`   // draw
	N      int               `json:"n,omitempty"`      // draw
}

// call is one call of a method of *cache.DB: its arguments as JSON, and
// the name each parameter has in this build's source.
type call struct {
	Method string            `json:"method"`
	Args   []json.RawMessage `json:"args"`
	Names  []string          `json:"names"`
}

// answer is one line out.
type answer struct {
	// Refused says the driver could not do what was asked: this build
	// has no such method, or the arguments do not decode into its types.
	Refused string `json:"refused,omitempty"`
	// Err is the error the call returned (open: cache.New's), Panic what
	// it panicked with, Out its other results as JSON.
	Err   string            `json:"err,omitempty"`
	Panic string            `json:"panic,omitempty"`
	Out   []json.RawMessage `json:"out,omitempty"`
	Calls []call            `json:"calls,omitempty"` // draw
	// Uncallable is the exported methods of this build that draw leaves
	// out, each with why: no call of them is ever made.
	Uncallable []string `json:"uncallable,omitempty"` // draw
}

var errorType = reflect.TypeOf((*error)(nil)).Elem()

func main() {
	// The module's root, whose sources name the parameters and constants
	// draw picks values by.
	src := "."
	if len(os.Args) > 1 {
		src = os.Args[1]
	}
	handles := map[string]*cache.DB{}
	in := bufio.NewReaderSize(os.Stdin, 1<<20)
	out := json.NewEncoder(os.Stdout)
	for {
		line, err := in.ReadBytes('\n')
		if len(line) > 0 {
			var req request
			var ans answer
			if err := json.Unmarshal(line, &req); err != nil {
				ans.Refused = "not a request: " + err.Error()
			} else {
				ans = serve(req, handles, src)
			}
			if err := out.Encode(ans); err != nil {
				fmt.Fprintln(os.Stderr, "cachedriver:", err)
				os.Exit(1)
			}
		}
		if err != nil {
			return
		}
	}
}

func serve(req request, handles map[string]*cache.DB, src string) (ans answer) {
	switch req.Op {
	case "open":
		db, err := start(req.Path)
		if err != nil {
			return answer{Err: err.Error()}
		}
		handles[req.DB] = db
		return answer{}
	case "close":
		db := handles[req.DB]
		if db == nil {
			return answer{Refused: "no open handle " + req.DB}
		}
		delete(handles, req.DB)
		if err := db.Close(); err != nil {
			return answer{Err: err.Error()}
		}
		return answer{}
	case "call":
		db := handles[req.DB]
		if db == nil {
			return answer{Refused: "no open handle " + req.DB}
		}
		return makeCall(db, req.Method, req.Args)
	case "draw":
		calls, uncallable := draw(req.Seed, req.N, src)
		return answer{Calls: calls, Uncallable: uncallable}
	}
	return answer{Refused: "unknown op " + req.Op}
}

// startWait is how long start goes on starting the cache on a file that
// is busy. A start of slk waits five seconds for a busy file and then
// fails (busy_timeout, and newFileWait in the builds that have it). The
// machine the gate runs on stalls for longer than that, and the check is
// of what two builds do to one file, not of how fast they do it.
const startWait = 30 * time.Second

// start is cache.New on path, made again while it answers that the file
// is busy, until startWait has passed. An error after more than one
// start says how many there were.
func start(path string) (*cache.DB, error) {
	began := time.Now()
	for starts := 1; ; starts++ {
		db, err := cache.New(path)
		if err == nil || !strings.Contains(err.Error(), "SQLITE_BUSY") || time.Since(began) > startWait {
			if err != nil && starts > 1 {
				err = fmt.Errorf("%w (the last of %d starts over %v)", err, starts, time.Since(began).Round(time.Second))
			}
			return db, err
		}
		time.Sleep(10 * time.Millisecond)
	}
}

// makeCall calls db's method with args decoded into its parameters'
// types. A build whose method takes other types than the caller's
// decodes what fits: a field it does not have is dropped, one the caller
// does not send is zero. A variadic method's last argument is its tail
// as one list.
func makeCall(db *cache.DB, name string, args []json.RawMessage) (ans answer) {
	m := reflect.ValueOf(db).MethodByName(name)
	if !m.IsValid() || name == "Close" {
		return answer{Refused: "this build has no method " + name}
	}
	t := m.Type()
	if t.NumIn() != len(args) {
		return answer{Refused: fmt.Sprintf("%s takes %d arguments here, not %d", name, t.NumIn(), len(args))}
	}
	in := make([]reflect.Value, len(args))
	for i, raw := range args {
		p := reflect.New(t.In(i))
		if err := json.Unmarshal(raw, p.Interface()); err != nil {
			return answer{Refused: fmt.Sprintf("%s's argument %d is a %s here: %v", name, i+1, t.In(i), err)}
		}
		in[i] = p.Elem()
	}
	defer func() {
		if r := recover(); r != nil {
			ans = answer{Panic: fmt.Sprint(r)}
		}
	}()
	call := m.Call
	if t.IsVariadic() {
		call = m.CallSlice
	}
	for _, v := range call(in) {
		if v.Type() == errorType {
			if !v.IsNil() {
				ans.Err = v.Interface().(error).Error()
			}
			continue
		}
		raw, err := json.Marshal(v.Interface())
		if err != nil {
			raw, _ = json.Marshal(fmt.Sprintf("%+v", v.Interface()))
		}
		ans.Out = append(ans.Out, raw)
	}
	return ans
}

// draw is n calls of this build's exported methods, the same for the
// same seed: each method as likely as another, each argument picked from
// a small set by its type and its name, so that calls meet on the same
// rows. uncallable is the methods it draws no call of, but Close, each
// with why.
func draw(seed uint64, n int, src string) (calls []call, uncallable []string) {
	names := paramNames(src)
	t := reflect.TypeOf((*cache.DB)(nil))
	var methods []reflect.Method
	for i := 0; i < t.NumMethod(); i++ {
		m := t.Method(i)
		switch why := undrawable(m.Type); {
		case m.Name == "Close":
		case why != "":
			uncallable = append(uncallable, m.Name+" ("+why+")")
		default:
			methods = append(methods, m)
		}
	}
	sort.Slice(methods, func(i, j int) bool { return methods[i].Name < methods[j].Name })
	g := &picker{r: rand.New(rand.NewPCG(seed, 0x6f6c646572)), src: src, consts: map[reflect.Type][]string{}}
	calls = make([]call, 0, n)
	for len(calls) < n && len(methods) > 0 {
		m := methods[g.r.IntN(len(methods))]
		c := call{Method: m.Name, Args: []json.RawMessage{}, Names: []string{}}
		for i := 1; i < m.Type.NumIn(); i++ { // In(0) is the receiver
			param := ""
			if ps := names[m.Name]; i-1 < len(ps) {
				param = ps[i-1]
			}
			raw, err := json.Marshal(g.value(m.Type.In(i), m.Name, param, 0).Interface())
			if err != nil {
				raw = json.RawMessage("null")
			}
			c.Args = append(c.Args, raw)
			c.Names = append(c.Names, param)
		}
		calls = append(calls, c)
	}
	return calls, uncallable
}

// undrawable names the first parameter of a method whose type draw
// cannot make a value of, and is empty when it can make them all.
func undrawable(m reflect.Type) string {
	for i := 1; i < m.NumIn(); i++ {
		if !makeable(m.In(i), 0) {
			return fmt.Sprintf("parameter %d is a %s", i, m.In(i))
		}
	}
	return ""
}

var (
	timeType     = reflect.TypeOf(time.Time{})
	durationType = reflect.TypeOf(time.Duration(0))
)

func makeable(t reflect.Type, depth int) bool {
	if t == timeType {
		return true
	}
	switch t.Kind() {
	case reflect.Func, reflect.Chan, reflect.Interface, reflect.UnsafePointer, reflect.Complex64, reflect.Complex128:
		return false
	case reflect.Pointer, reflect.Slice, reflect.Array:
		return depth < 6 && makeable(t.Elem(), depth+1)
	case reflect.Map:
		return depth < 6 && t.Key().Kind() == reflect.String && makeable(t.Elem(), depth+1)
	case reflect.Struct:
		if depth >= 6 {
			return false
		}
		for i := 0; i < t.NumField(); i++ {
			if f := t.Field(i); f.IsExported() && !makeable(f.Type, depth+1) {
				return false
			}
		}
	}
	return true
}

type picker struct {
	r      *rand.Rand
	src    string
	consts map[reflect.Type][]string
}

func pick[T any](g *picker, from ...T) T { return from[g.r.IntN(len(from))] }

// value is a value of type t for the parameter or field name of owner (a
// method or a struct type).
func (g *picker) value(t reflect.Type, owner, name string, depth int) reflect.Value {
	v := reflect.New(t).Elem()
	if t == timeType {
		if s := pick(g, drawnTimes...); s != 0 {
			v.Set(reflect.ValueOf(time.Unix(s, 0).UTC()))
		}
		return v
	}
	if t == durationType {
		v.SetInt(int64(pick(g, 0, 30*time.Second, 10*time.Minute, 24*time.Hour)))
		return v
	}
	switch t.Kind() {
	case reflect.String:
		if t.PkgPath() != "" {
			if consts := g.constsOf(t); len(consts) > 0 {
				v.SetString(pick(g, consts...))
				return v
			}
		}
		v.SetString(pick(g, drawnStrings(owner, name)...))
	case reflect.Bool:
		v.SetBool(g.r.IntN(2) == 1)
	case reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64:
		v.SetInt(pick(g, drawnInts(name)...))
	case reflect.Uint, reflect.Uint8, reflect.Uint16, reflect.Uint32, reflect.Uint64:
		v.SetUint(uint64(pick(g, 0, 1, 2, 7)))
	case reflect.Float32, reflect.Float64:
		v.SetFloat(float64(pick(g, 0, 1, 2)))
	case reflect.Pointer:
		if g.r.IntN(4) > 0 && depth < 6 {
			p := reflect.New(t.Elem())
			p.Elem().Set(g.value(t.Elem(), owner, name, depth+1))
			v.Set(p)
		}
	case reflect.Slice:
		if t.Elem().Kind() == reflect.Uint8 {
			v.SetBytes([]byte(pick(g, ``, `{}`, `{"v":1,"items":[]}`)))
			break
		}
		for range g.r.IntN(3) {
			v = reflect.Append(v, g.value(t.Elem(), owner, name, depth+1))
		}
	case reflect.Array:
		for i := 0; i < t.Len(); i++ {
			v.Index(i).Set(g.value(t.Elem(), owner, name, depth+1))
		}
	case reflect.Map:
		v = reflect.MakeMap(t)
		for range g.r.IntN(3) {
			k := reflect.New(t.Key()).Elem()
			k.SetString(pick(g, drawnStrings(owner, name)...))
			v.SetMapIndex(k, g.value(t.Elem(), owner, name, depth+1))
		}
	case reflect.Struct:
		for i := 0; i < t.NumField(); i++ {
			if f := t.Field(i); f.IsExported() {
				v.Field(i).Set(g.value(f.Type, t.Name(), f.Name, depth+1))
			}
		}
	}
	return v
}

// The sets draw picks from. Times are in 2023, far from the clock's, so
// a reader of a walk tells a drawn time from one the cache took from the
// clock.
var drawnTimes = []int64{0, 1700000000, 1700000060, 1700003600, 1700086400}

func drawnInts(name string) []int64 {
	n := strings.ToLower(name)
	switch {
	case hasAny(n, "limit"):
		return []int64{1, 2, 50}
	case hasAny(n, "at", "time", "until", "since", "before", "expiration", "unix", "fetched"):
		return drawnTimes
	}
	return []int64{0, 1, 2, 3}
}

// drawnStrings is the set for a string named name in owner: the name
// says what it holds, and where it says nothing (a field called ID) the
// owner does.
func drawnStrings(owner, name string) []string {
	for _, n := range []string{strings.ToLower(name), strings.ToLower(owner)} {
		switch {
		case hasAny(n, "workspace", "team"):
			return []string{"T1", "T2"}
		case hasAny(n, "thread"):
			return []string{"1700000000.000100", "1700000060.000200", "t-abcdefghijk1", ""}
		case hasAny(n, "channel"):
			return []string{"C1", "C2", ""}
		case hasAny(n, "user"):
			return []string{"U1", "U2"}
		case n == "ts" || strings.HasSuffix(n, "ts") || hasAny(n, "read", "since", "watermark", "latest", "oldest", "cursor"):
			return []string{"1700000000.000100", "1700000060.000200", "1700003600.000300", ""}
		case hasAny(n, "emoji"):
			return []string{"tada", "bike"}
		case hasAny(n, "session"):
			return []string{"session-1", "session-2"}
		case hasAny(n, "pane"):
			return []string{"pane-1", "pane-2"}
		case hasAny(n, "letter"):
			return []string{"a", "b"}
		case hasAny(n, "json"):
			return []string{"", `{"type":"message","text":"the till beeps"}`}
		case hasAny(n, "query", "text", "title", "prompt", "topic"):
			return []string{"", "the till beeps", "order tubes <@U1>"}
		}
	}
	return []string{"", "one", "two"}
}

func hasAny(s string, parts ...string) bool {
	for _, p := range parts {
		if strings.Contains(s, p) {
			return true
		}
	}
	return false
}

// modulePath is the module both this file and the cache package are in.
const modulePath = "github.com/gammons/slk/"

// constsOf is the string constants this build's sources declare with
// the named string type t (an agent's state, a session's state), so a
// drawn value of such a type is one slk writes.
func (g *picker) constsOf(t reflect.Type) []string {
	if consts, ok := g.consts[t]; ok {
		return consts
	}
	var consts []string
	dir := filepath.Join(g.src, strings.TrimPrefix(t.PkgPath(), modulePath))
	for _, f := range parseDir(dir) {
		for _, d := range f.Decls {
			gd, ok := d.(*ast.GenDecl)
			if !ok || gd.Tok != token.CONST {
				continue
			}
			for _, spec := range gd.Specs {
				vs := spec.(*ast.ValueSpec)
				if id, ok := vs.Type.(*ast.Ident); !ok || id.Name != t.Name() {
					continue
				}
				for _, val := range vs.Values {
					if lit, ok := val.(*ast.BasicLit); ok && lit.Kind == token.STRING {
						if s, err := strconv.Unquote(lit.Value); err == nil {
							consts = append(consts, s)
						}
					}
				}
			}
		}
	}
	sort.Strings(consts)
	g.consts[t] = consts
	return consts
}

// paramNames is the parameter names of each method of *DB in src's
// cache package.
func paramNames(src string) map[string][]string {
	names := map[string][]string{}
	for _, f := range parseDir(filepath.Join(src, "internal", "cache")) {
		for _, d := range f.Decls {
			fd, ok := d.(*ast.FuncDecl)
			if !ok || fd.Recv == nil || len(fd.Recv.List) != 1 {
				continue
			}
			star, ok := fd.Recv.List[0].Type.(*ast.StarExpr)
			if !ok {
				continue
			}
			if id, ok := star.X.(*ast.Ident); !ok || id.Name != "DB" {
				continue
			}
			var ps []string
			for _, field := range fd.Type.Params.List {
				if len(field.Names) == 0 {
					ps = append(ps, "")
				}
				for _, n := range field.Names {
					ps = append(ps, n.Name)
				}
			}
			names[fd.Name.Name] = ps
		}
	}
	return names
}

// parseDir is the non-test Go files of dir, parsed; none when dir is
// not there.
func parseDir(dir string) []*ast.File {
	paths, _ := filepath.Glob(filepath.Join(dir, "*.go"))
	sort.Strings(paths)
	var files []*ast.File
	fset := token.NewFileSet()
	for _, p := range paths {
		if strings.HasSuffix(p, "_test.go") {
			continue
		}
		if f, err := parser.ParseFile(fset, p, nil, parser.SkipObjectResolution); err == nil {
			files = append(files, f)
		}
	}
	return files
}
