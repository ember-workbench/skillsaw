#!/bin/sh
# PostToolUse of an edit: the structure hints, the lint errors and the review guides of the file.
# It starts the CLI only for a file that can have one of them, so most edits of a page or a
# document do not wait. The CLI has the exact rules (`languageOf` and `isTest` in
# packages/cli/src/quality/spec.ts, `guidesFor` in packages/cli/src/review-guide/match.ts), and
# a test compares them.
input=$(cat)
# A quote in the text of the edit has a backslash, so only a key of the event can match.
file=$(printf '%s' "$input" | sed -n 's/.*"file_path" *: *"\([^"]*\)".*/\1/p' | head -n 1)
[ -n "$file" ] || exit 0

# True for a file of code, also for a test.
is_code() {
  # The languages of packages/cli/assets/quality/metrics.json, and the templates of Ember.
  case $file in
    *.ts | *.tsx | *.js | *.jsx | *.mjs | *.cjs | *.gts | *.gjs) ;;
    *.py | *.rb | *.go | *.java | *.kt | *.kts | *.cs | *.rs | *.sol | *.hbs) ;;
    *) return 1 ;;
  esac
}

# True for a source file that is not a test: it can have a structure hint.
is_source() {
  is_code || return 1
  case $file in *.hbs) return 1 ;; esac
  name=${file##*/}
  case ${name%.*} in
    test_* | *[._-]test | *[._-]spec) return 1 ;;
  esac
  case $name in
    test_* | *Test.java | *Tests.java | *Test.kt | *Tests.kt | *Test.cs | *Tests.cs | *.t.sol) return 1 ;;
  esac
  # A test folder of the project. A folder above the project does not count.
  case $file in
    "$CLAUDE_PROJECT_DIR"/*)
      case /${file#"$CLAUDE_PROJECT_DIR"/} in
        */test/* | */tests/* | */spec/* | */specs/* | */__tests__/* | */cypress/* | */e2e/*) return 1 ;;
      esac
      ;;
  esac
}

# True when one of the paths is there: a pattern with no match stays as it is.
any() {
  for path; do [ -e "$path" ] && return 0; done
  return 1
}

# True when a review guide can match the file: there is a guide folder with a guide, or a REVIEW.md
# in a folder of the file. The REVIEW.md of the root is not the guide of an area.
can_have_guide() {
  any "$HOME"/.claude/review-guides/*.md && return 0
  # The plugin has guides in each repo, and all of them are for code.
  is_code && [ -n "$CLAUDE_PLUGIN_ROOT" ] && any "$CLAUDE_PLUGIN_ROOT"/review-guides/*.md && return 0
  dir=$file
  while [ "$dir" != "${dir%/*}" ]; do
    dir=${dir%/*}
    any "$dir"/.claude/review-guides/*.md "$dir"/.agents/review-guides/*.md && return 0
    [ "$dir" = "$CLAUDE_PROJECT_DIR" ] && return 1
    any "$dir"/[Rr][Ee][Vv][Ii][Ee][Ww].[Mm][Dd] && return 0
  done
  return 1
}

case $file in
  *\\*) ;; # A Windows path. This script cannot read its folders, so the CLI does.
  *) is_source || can_have_guide || exit 0 ;;
esac

# Advice only: a failure of the CLI does not fail the edit.
printf '%s' "$input" | sh "$(dirname "$0")/cli.sh" hints --hook
exit 0
