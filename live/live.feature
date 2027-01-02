Feature: The live check

  Background:
    Given a git repository
    And a file "shelf.mjs" with:
      """
      console.log('saved')
      """
    And a file "live/holds.feature" with:
      """
      Feature: Holds
        Scenario: Save a hold
          When I run `shelf save`
          Then the exit code is 0
          And the output contains "saved"
          And the file "holds.json" exists
      """

  Scenario: A program that only says that it saved gives a warning
    Given a file ".skillsaw/config.json" with:
      """
      { "live": { "programs": { "shelf": "node {root}/shelf.mjs" } } }
      """
    When I run `skillsaw live verify`
    Then the exit code is 0
    And the output contains "no file is at "holds.json""
    And the output contains "warning: this check does not block"
    And no file changed

  Scenario: The same program fails when the check blocks
    Given a file ".skillsaw/config.json" with:
      """
      { "live": { "programs": { "shelf": "node {root}/shelf.mjs" }, "block": true } }
      """
    When I run `skillsaw live verify`
    Then the exit code is 1
    And the output contains "1 scenario: 0 passed, 1 failed"
    And no file changed
