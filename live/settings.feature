Feature: The settings of a repo

  Background:
    Given a git repository
    And a file ".skillsaw/config.json" with:
      """
      { "livery": { "name": "Shelfmark" }, "models": { "review": "opus" } }
      """

  Scenario: A new setting keeps the settings that are there
    When I run `skillsaw agents set --parallel 2 --build sonnet`
    Then the exit code is 0
    And the file ".skillsaw/config.json" contains ""parallel": 2"
    And the file ".skillsaw/config.json" contains ""build": "sonnet""
    And the file ".skillsaw/config.json" contains ""review": "opus""
    And the file ".skillsaw/config.json" contains "Shelfmark"
    And only these files changed:
      | .skillsaw/config.json |

  Scenario Outline: A bad setting changes nothing
    When I run `skillsaw agents set <flag> <value>`
    Then the exit code is 2
    And the error output contains "error:"
    And no file changed

    Examples:
      | flag       | value     |
      | --parallel | 0         |
      | --parallel | many      |
      | --build    | "a model" |
