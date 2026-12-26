## Proving a change: `tools/prove.py`

Run `tools/prove.py` from a branch's worktree before asking for its
landing; its header has the flags and what counts as the change's tests.
Each test the change adds or edits must fail on main's files and pass on
the branch's, and only the checks the change calls for run. The table it
prints goes in the landing report. Why: a test written after the code can
pass without it, and nothing showed which tests did. The landing gate does
not run it. A one-file Go change took 9 s, and a one-file page change 20 s
plus two runs of the check of the file's name (`edit.js`: `edit`), on
main's page files and on the branch's. No file says which checks a page
file calls for, so a file no check is named for, `page.js` among them, is
refused until `--check` names the checks that cover it or `--area` an area
to run. For a page check, main's files are main's page files: the branch's
check runs on them through `PAGE_TEST_ASSETS`, one check after another,
each once. Rejected: a page file's whole area by default, which takes from
4 minutes to 2 hours on one machine, so the tool would not be run; and the
lanes for the run on main's page files, where a failing check runs a
second time alone once a slot is quiet, a wait that passed two minutes for
one check on a busy machine.
