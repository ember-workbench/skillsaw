Feature: The tags of the scenarios of a repo

  Scenario: A smoke scenario that writes data fails the check
    Given a git repository
    And a file "e2e/holds.feature" with:
      """
      Feature: Holds
        @smoke
        Scenario: Place a hold
          When the reader places a hold
      """
    And a file "e2e/holds.steps.ts" with:
      """
      When('the reader places a hold', async () => {
        writes()
      })
      """
    When I run `skillsaw tests check`
    Then the exit code is 1
    And the output contains "a smoke scenario is read-only"
    And no file changed
