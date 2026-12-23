package claudesession

import (
	"bytes"
	"encoding/json"
	"go/ast"
	"go/parser"
	"go/token"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"testing"
)

// The names slk and the claude host (tools/claude-host/host.py) say to
// each other are written once on each side. These tests fail when one
// side has a request, an event or a session id the other does not know.

// hostOnlyRequests are requests the host answers that slk never sends:
// tools/claude-host.sh sends them (host.py's own main).
var hostOnlyRequests = []string{"status", "shutdown"}

func hostSource(t *testing.T) string {
	t.Helper()
	b, err := os.ReadFile(filepath.Join("..", "..", "tools", "claude-host", "host.py"))
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func TestHostAnswersEveryRequestSlkSends(t *testing.T) {
	// What slk sends: the string each call of request and requestInto names.
	f, err := parser.ParseFile(token.NewFileSet(), "client.go", nil, 0)
	if err != nil {
		t.Fatal(err)
	}
	var sent []string
	ast.Inspect(f, func(n ast.Node) bool {
		call, ok := n.(*ast.CallExpr)
		if !ok || len(call.Args) < 2 {
			return true
		}
		sel, ok := call.Fun.(*ast.SelectorExpr)
		if !ok || sel.Sel.Name != "request" && sel.Sel.Name != "requestInto" {
			return true
		}
		if lit, ok := call.Args[1].(*ast.BasicLit); ok && lit.Kind == token.STRING {
			op, _ := strconv.Unquote(lit.Value)
			if !slices.Contains(sent, op) {
				sent = append(sent, op)
			}
		}
		return true
	})
	// What the host answers: each name its code compares a request's op with.
	var answered []string
	for _, m := range regexp.MustCompile(`\bop (?:==|(?:not )?in) (\(?"[^)\n:]*)`).FindAllStringSubmatch(hostSource(t), -1) {
		for _, q := range regexp.MustCompile(`"(\w+)"`).FindAllStringSubmatch(m[1], -1) {
			if !slices.Contains(answered, q[1]) {
				answered = append(answered, q[1])
			}
		}
	}
	if len(sent) < 5 || len(answered) < 5 {
		t.Fatalf("read too few names to compare: slk sends %v, the host answers %v", sent, answered)
	}
	for _, op := range sent {
		if !slices.Contains(answered, op) {
			t.Errorf("slk sends the request %q (client.go) and tools/claude-host/host.py answers none by that name: the host answers %v", op, answered)
		}
	}
	for _, op := range answered {
		if !slices.Contains(sent, op) && !slices.Contains(hostOnlyRequests, op) {
			t.Errorf("tools/claude-host/host.py answers the request %q and slk never sends it: send it from client.go, or list it in hostOnlyRequests (hostnames_test.go) with who does", op)
		}
	}
	for _, op := range hostOnlyRequests {
		if slices.Contains(sent, op) || !slices.Contains(answered, op) {
			t.Errorf("hostOnlyRequests lists %q, which is no longer a request only the host's own tool sends: take it off the list", op)
		}
	}
}

func TestSlkReadsEveryEventTheHostEmits(t *testing.T) {
	// What slk reads: Event's fields, less the three the host puts on every event.
	var read []string
	fields := reflect.TypeOf(Event{})
	for i := 0; i < fields.NumField(); i++ {
		name, _, _ := strings.Cut(fields.Field(i).Tag.Get("json"), ",")
		if name != "-" && name != "key" && name != "seq" && name != "n" {
			read = append(read, name)
		}
	}
	// What the host emits: the keys of each event it hands to emit, written
	// in the call or put on a value named event.
	host := hostSource(t)
	var emitted []string
	for _, pattern := range []string{`emit\([^{\n]*\{"(\w+)":`, `\bevent = \{"(\w+)": .*?\}, "(\w+)":`, `\bevent\["(\w+)"\] = `} {
		for _, m := range regexp.MustCompile(pattern).FindAllStringSubmatch(host, -1) {
			for _, key := range m[1:] {
				if !slices.Contains(emitted, key) {
					emitted = append(emitted, key)
				}
			}
		}
	}
	slices.Sort(read)
	slices.Sort(emitted)
	if !slices.Equal(read, emitted) {
		t.Errorf("the events slk reads and the events the host emits differ:\n  Event's fields (client.go): %v\n  host.py's emit calls:       %v\nan event one side lacks is dropped unread or never comes: give Event a field for it, or emit it from the host", read, emitted)
	}
}

func TestSessionIDIsTheHostsPattern(t *testing.T) {
	m := regexp.MustCompile(`(?m)^SESSION_ID_RE = re\.compile\(r"(.*)"\)$`).FindStringSubmatch(hostSource(t))
	if m == nil {
		t.Fatal("tools/claude-host/host.py has no SESSION_ID_RE = re.compile(r\"...\") line")
	}
	// The host matches the whole id (fullmatch); slk's pattern says so itself.
	if want := "^" + m[1] + "$"; sessionIDRE.String() != want {
		t.Errorf("slk makes session ids matching %s (sessionIDRE, record.go) and the host takes ids matching %s (SESSION_ID_RE, tools/claude-host/host.py): the host refuses an id of slk's unless the two are the same", sessionIDRE, want)
	}
}

// tools/claude-host/exit-line.json is a real exit line of the host
// (test_host.py holds it to what host.py writes). Exit reads every field
// of it and no field the host does not write: a field one side drops or
// adds fails on that side.
func TestSlkReadsEveryFieldOfTheHostsExitLine(t *testing.T) {
	b, err := os.ReadFile(filepath.Join("..", "..", "tools", "claude-host", "exit-line.json"))
	if err != nil {
		t.Fatal(err)
	}
	var e Exit
	d := json.NewDecoder(bytes.NewReader(b))
	d.DisallowUnknownFields()
	if err := d.Decode(&e); err != nil {
		t.Fatalf("the host's exit line has a field Exit does not read: %v", err)
	}
	var line map[string]json.RawMessage
	if err := json.Unmarshal(b, &line); err != nil {
		t.Fatal(err)
	}
	rt := reflect.TypeOf(e)
	for i := 0; i < rt.NumField(); i++ {
		name, _, _ := strings.Cut(rt.Field(i).Tag.Get("json"), ",")
		if name == "-" {
			continue
		}
		if _, ok := line[name]; !ok {
			t.Errorf("Exit reads %q (%s), which the host's exit line does not carry", name, rt.Field(i).Name)
		}
	}
	if e.Code == nil || *e.Code != 3 || e.Signal != nil || e.ByStop || e.Reason != "exited with code 3" || len(e.Stderr) != 2 || e.OutputHeld {
		t.Errorf("the host's exit line read as %+v", e)
	}
}
