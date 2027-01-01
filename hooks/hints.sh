#!/bin/sh
# PostToolUse of an edit: the structure hints, the lint errors and the review guides of the file.
# The CLI knows the languages, the test files and the guides. So this script starts it for each
# file that is not a document or data. A new language of the CLI needs no change here.
input=$(cat)
# A quote in the text of the edit has a backslash, so only a key of the event can match.
file=$(printf '%s' "$input" | sed -n 's/.*"file_path" *: *"\([^"]*\)".*/\1/p' | head -n 1)
[ -n "$file" ] || exit 0

# True for a document or data, and for a file with no extension. These edits do not wait. A type
# that is not in the list costs one start of the CLI (about 0.2 seconds).
is_document() {
  name=${file##*/}
  case ${name#.} in
    *.md | *.mdx | *.txt | *.html | *.htm | *.css | *.scss | *.svg) ;;
    *.json | *.jsonc | *.yaml | *.yml | *.toml | *.xml | *.csv | *.lock) ;;
    *.*) return 1 ;;
  esac
}

# True when one of the paths is there: a pattern with no match stays as it is.
any() {
  for path; do [ -e "$path" ] && return 0; done
  return 1
}

# True when a guide of the repo or of the user can match a document: there is a guide folder with a
# guide, or a REVIEW.md in a folder of the file. The REVIEW.md of the root is not the guide of an area.
can_have_guide() {
  any "$HOME"/.claude/review-guides/*.md && return 0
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
  *) is_document && ! can_have_guide && exit 0 ;;
esac

# The CLI has the guides. A CLI of 0.31.0 or before reads them in the folder of the plugin when it has
# this variable, and the plugin does not have them now.
unset CLAUDE_PLUGIN_ROOT

# Advice only: a failure of the CLI does not fail the edit.
printf '%s' "$input" | sh "$(dirname "$0")/cli.sh" hints --hook
exit 0
