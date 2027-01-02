Feature: The commands of the CLI

  Scenario: A command that is not there changes nothing
    When I run `skillsaw nope`
    Then the exit code is 2
    And the error output contains "skillsaw has no command "nope""
    And no file changed

  Scenario: The help of a command changes nothing
    When I run `skillsaw live --help`
    Then the exit code is 0
    And the output contains "I run `<command>`"
    And no file changed
