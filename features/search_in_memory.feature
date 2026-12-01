Feature: In-memory search
  As a developer
  I want the same filter, sort and pagination semantics over plain rows as over the database
  So that mocks and unit tests behave like the SQL adapters

  There is no ArchiPy feature for this area; the scenarios follow the search scenarios of ArchiPy atomic_transactions_postgres.feature and the sql_search_postgres.feature of this repository, run against searchInMemory, matchesFilter and sortRows from core.
  The like operation matches as a case-sensitive substring in memory; it does not interpret SQL wildcards.
  Null values never satisfy an ordering comparison, sort first in ascending order and last in descending order.

  Background:
    Given the in-memory rows:
      | name  | rank | nickname | joined     |
      | alice | 1    | ali      | 2024-01-01 |
      | bob   | 2    | null     | 2024-02-01 |
      | carol | 3    | caz      | 2024-03-01 |
      | dave  | 4    | null     | 2024-04-01 |
      | Erin  | 5    | Eri      | 2024-05-01 |

  Scenario Outline: The <operation> filter on <field> with <value> keeps the matching rows
    When the rows are searched with the filter "<field>" "<operation>" <value>
    Then the matching names are "<names>"
    And the total count is <count>
    And the total count is not estimated

    Examples: Filter operations
      | field    | operation             | value     | names                   | count |
      | rank     | equal                 | 2         | bob                     | 1     |
      | rank     | not-equal             | 2         | alice,carol,dave,Erin   | 4     |
      | rank     | less-than             | 3         | alice,bob               | 2     |
      | rank     | less-than-or-equal    | 3         | alice,bob,carol         | 3     |
      | rank     | greater-than          | 3         | dave,Erin               | 2     |
      | rank     | greater-than-or-equal | 3         | carol,dave,Erin         | 3     |
      | rank     | in-list               | [1, 5]    | alice,Erin              | 2     |
      | rank     | not-in-list           | [1, 5]    | bob,carol,dave          | 3     |
      | name     | like                  | "a"       | alice,carol,dave        | 3     |
      | name     | ilike                 | "E"       | alice,dave,Erin         | 3     |
      | name     | starts-with           | "c"       | carol                   | 1     |
      | name     | ends-with             | "e"       | alice,dave              | 2     |
      | name     | contains              | "AR"      | carol                   | 1     |
      | nickname | is-null               | null      | bob,dave                | 2     |
      | nickname | is-not-null           | null      | alice,carol,Erin        | 3     |
      | nickname | less-than             | "d"       | alice,carol,Erin        | 3     |
      | nickname | equal                 | null      | bob,dave                | 2     |
      | rank     | less-than             | 0         |                         | 0     |

  Scenario: A date filter compares by instant
    When the rows are searched with the date filter "joined" "greater-than" "2024-03-01"
    Then the matching names are "dave,Erin"

  Scenario: A date equality filter compares by instant
    When the rows are searched with the date filter "joined" "equal" "2024-02-01"
    Then the matching names are "bob"

  Scenario: Several filters must all match
    When the rows are searched with the filters:
      | field | operation    | value |
      | rank  | greater-than | 1     |
      | rank  | less-than    | 5     |
      | name  | contains     | "o"   |
    Then the matching names are "bob,carol"

  Scenario: A text operation matches no row whose column is not text
    When the rows are searched with the filter "rank" "starts-with" "1"
    Then the matching names are ""
    And the total count is 0

  Scenario: A text operation on a number column matches nothing for a text filter
    When the rows are searched through matchesFilter with the filter "rank" "contains" "1"
    Then the row does not match

  Scenario Outline: Sorting by <column> <order> orders the rows
    When the rows are searched sorted by <sorts>
    Then the matching names are "<names>"

    Examples: Sort orders
      | column   | order      | sorts                                           | names                 |
      | rank     | ASCENDING  | rank ASCENDING                                  | alice,bob,carol,dave,Erin |
      | rank     | DESCENDING | rank DESCENDING                                 | Erin,dave,carol,bob,alice |
      | name     | ASCENDING  | name ASCENDING                                  | Erin,alice,bob,carol,dave |
      | nickname | ASCENDING  | nickname ASCENDING, rank ASCENDING              | bob,dave,Erin,alice,carol |
      | nickname | DESCENDING | nickname DESCENDING, rank ASCENDING             | carol,alice,Erin,bob,dave |
      | joined   | DESCENDING | joined DESCENDING                               | Erin,dave,carol,bob,alice |
      | mixed    | mixed      | nickname ASCENDING, rank DESCENDING             | dave,bob,Erin,alice,carol |

  Scenario: Sorting does not change the order of the input rows
    When the rows are searched sorted by rank DESCENDING
    Then the input rows are still in their original order

  Scenario: No sort keeps the original order
    When the rows are searched without a query
    Then the matching names are "alice,bob,carol,dave,Erin"
    And the total count is 5

  Scenario Outline: Page <page> of size <size> returns <names>
    When the rows are searched sorted by rank ASCENDING on page <page> of size <size>
    Then the matching names are "<names>"
    And the total count is 5

    Examples: Pages
      | page | size | names           |
      | 1    | 2    | alice,bob       |
      | 2    | 2    | carol,dave      |
      | 3    | 2    | Erin            |
      | 4    | 2    |                 |
      | 1    | 10   | alice,bob,carol,dave,Erin |

  Scenario: The total count ignores pagination
    When the rows are searched with the filter "rank" "greater-than" 1 on page 1 of size 2
    Then the matching names are "bob,carol"
    And the total count is 4

  Scenario: Pagination beyond the item limit is out of range
    When the rows are searched sorted by rank ASCENDING on page 3 of size 2 limited to 4 items
    Then the operation should fail with OutOfRangeError

  Scenario: An invalid page is rejected
    When the rows are searched sorted by rank ASCENDING on page 0 of size 2
    Then the operation should fail with InvalidArgumentError

  Scenario Outline: An invalid filter <problem> is rejected before any row is read
    When the rows are searched with the filter "rank" "<operation>" <value>
    Then the operation should fail with InvalidArgumentError

    Examples: Invalid filters
      | problem                  | operation   | value |
      | with an unknown operation | between     | 1     |
      | list operation on a scalar | in-list     | 1     |
      | text operation on a number | contains    | 3     |

  Scenario: Matching a single row with matchesFilter
    When the row at rank 3 is matched against the filter "name" "equal" "carol"
    Then the row matches
