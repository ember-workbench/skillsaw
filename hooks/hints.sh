#!/bin/sh
# PostToolUse of an edit: the structure hints. It starts the CLI only for a file that can have a hint,
# so an edit of a page, a document or a test does not wait. The CLI has the same two rules
# (`languageOf` and `isTest` in packages/cli/src/quality/spec.ts), and a test compares them.
input=$(cat)
# A quote in the text of the edit has a backslash, so only a key of the event can match.
file=$(printf '%s' "$input" | sed -n 's/.*"file_path" *: *"\([^"]*\)".*/\1/p' | head -n 1)

# The languages of packages/cli/assets/quality/metrics.json.
case $file in
  *.ts | *.tsx | *.js | *.jsx | *.mjs | *.cjs | *.gts | *.gjs) ;;
  *.py | *.rb | *.go | *.java | *.kt | *.kts | *.cs | *.rs | *.sol) ;;
  *) exit 0 ;;
esac

# A test file, by its name.
name=${file##*/}
case ${name%.*} in
  test_* | *[._-]test | *[._-]spec) exit 0 ;;
esac
case $name in
  test_* | *Test.java | *Tests.java | *Test.kt | *Tests.kt | *Test.cs | *Tests.cs | *.t.sol) exit 0 ;;
esac

# A test file, by a folder of the project. A folder above the project does not count.
case $file in
  "$CLAUDE_PROJECT_DIR"/*)
    case /${file#"$CLAUDE_PROJECT_DIR"/} in
      */test/* | */tests/* | */spec/* | */specs/* | */__tests__/* | */cypress/* | */e2e/*) exit 0 ;;
    esac
    ;;
esac

# Advice only: a failure of the CLI does not fail the edit.
printf '%s' "$input" | sh "$(dirname "$0")/cli.sh" hints --hook
exit 0
