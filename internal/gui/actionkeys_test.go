package gui

import (
	"reflect"
	"sort"
	"strings"
	"testing"
)

// The page sends an action as one JSON object: the Action's own keys,
// the Target's and the action's own fields side by side. A field whose
// key is already taken would read the other's value (a mention's
// channel read as the message's conversation), so no two share a key.
func TestActionKeysAreDistinct(t *testing.T) {
	keys := func(v any) []string {
		var out []string
		var walk func(reflect.Type)
		walk = func(ty reflect.Type) {
			for i := range ty.NumField() {
				f := ty.Field(i)
				name, _, _ := strings.Cut(f.Tag.Get("json"), ",")
				switch {
				case name == "-" || !f.IsExported():
				case f.Anonymous && name == "":
					walk(f.Type)
				case name == "":
					out = append(out, strings.ToLower(f.Name)) // json matches a key without its case
				default:
					out = append(out, strings.ToLower(name))
				}
			}
		}
		walk(reflect.TypeOf(v).Elem())
		return out
	}
	shared := keys(&Action{})
	types := make([]string, 0, len(actionArgs))
	for ty := range actionArgs {
		types = append(types, ty)
	}
	sort.Strings(types)
	for _, ty := range types {
		seen := map[string]bool{}
		for _, k := range append(shared, keys(actionArgs[ty]())...) {
			if seen[k] {
				t.Errorf("%s: the key %q is taken twice", ty, k)
			}
			seen[k] = true
		}
	}
}
