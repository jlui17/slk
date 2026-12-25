# Third-party material in internal/gui

## The built-in themes T3 Chat, Grove, Ocean, Ember and Iris

The colours in `builtinthemes.go` are from T3 Code
(<https://github.com/pingdotgg/t3code>, `packages/shared/src/themePalettes.ts`
at commit `90b91e17`), cut to the roles the page reads. A colour marked
"T3 Code:" in that file was changed from T3 Code's value, which the mark
gives: the lightness of a text colour, so that it reads at 4.5:1 or
more, and the accent of T3 Chat, Grove and Ember, which is the page's own
blue (the page draws state in the accent, and never in a red or a green).
T3 Code is under the MIT licence below. The licence does not cover
T3 Code's names and marks; the themes keep their names only to say which
palette each is.

    MIT License

    Copyright (c) 2026 T3 Tools Inc.

    Permission is hereby granted, free of charge, to any person obtaining a copy
    of this software and associated documentation files (the "Software"), to deal
    in the Software without restriction, including without limitation the rights
    to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
    copies of the Software, and to permit persons to whom the Software is
    furnished to do so, subject to the following conditions:

    The above copyright notice and this permission notice shall be included in all
    copies or substantial portions of the Software.

    THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
    IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
    FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
    AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
    LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
    OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
    SOFTWARE.
