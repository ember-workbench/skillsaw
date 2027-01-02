Feature: Notes

  Background:
    Given a git repository

  Scenario: A new note gets its page, and its row in each index
    When I run `skillsaw note new "Hold quota" --owner "Ada"`
    Then the exit code is 0
    And the file "docs/notes/*-hold-quota/index.html" contains "Hold quota"
    And the file "docs/notes/index.html" contains "Hold quota"
    And only these files changed:
      | docs/notes/*-hold-quota/index.html |
      | docs/notes/index.html              |
      | docs/index.html                    |
      | docs/links.json                    |
      | docs/tree.json                     |
    When I run `skillsaw index all`
    Then the exit code is 0
    And no file changed

  Scenario: A note with no owner makes no page
    Given a file "~/.gitconfig" with:
      """
      """
    When I run `skillsaw note new "Hold quota"`
    Then the exit code is 2
    And the error output contains "--owner is necessary"
    And no file changed
