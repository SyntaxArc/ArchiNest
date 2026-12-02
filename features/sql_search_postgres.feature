@needs-postgres
Feature: SQL Search on PostgreSQL
  Mirrors the search scenarios of ArchiPy atomic_transactions_postgres.feature and runs each one against both ArchiNest drivers: searchPrisma for @archinest/postgres-prisma and TypeOrmAdapter.search for @archinest/postgres-typeorm. The driver column of every Scenario Outline selects the driver.
  Differences from ArchiPy: filter operations carry ArchiNest names (the ArchiPy EQUAL is the filter operation equal), text operations escape LIKE wildcards, and a missing sort falls back to ordering by uuid so pages stay stable.
  The Prisma driver always counts exactly, so the count threshold, estimate and count cache scenarios of ArchiPy apply only to the TypeORM driver, and the count cache does not exist in ArchiNest.
  ArchiPy search DTO scenarios are expressed through SearchInputDto, which feeds both drivers.
  Not applicable: the count cache scenarios (reuse, TTL, separate searches, async), the select distinct and grouped search shapes, and a search with its own limit, because ArchiNest has no count cache and returns whole entities.

  Scenario Outline: Search returns the total count across pages
    Given the <driver> search database is initialized
    And 25 searchable entities exist with description prefix "search-total"
    When I search page <page> of size 10 for entities with description prefix "search-total"
    Then the search should return <rows> rows and a total of 25
    And the total should be exact

    Examples:
      | driver  | page | rows |
      | prisma  | 1    | 10   |
      | prisma  | 3    | 5    |
      | prisma  | 4    | 0    |
      | typeorm | 1    | 10   |
      | typeorm | 3    | 5    |
      | typeorm | 4    | 0    |

  Scenario Outline: A first page that is not full skips the count query
    Given the <driver> search database is initialized
    And 25 searchable entities exist with description prefix "search-short"
    When I search page 1 of size 50 for entities with description prefix "search-short"
    Then the search should return 25 rows and a total of 25
    And 0 COUNT queries should have run

    Examples:
      | driver  |
      | prisma  |
      | typeorm |

  Scenario Outline: A full page runs one count query
    Given the <driver> search database is initialized
    And 25 searchable entities exist with description prefix "search-full"
    When I search page 1 of size 10 for entities with description prefix "search-full"
    Then the search should return 10 rows and a total of 25
    And 1 COUNT queries should have run

    Examples:
      | driver  |
      | prisma  |
      | typeorm |

  Scenario Outline: Every page counts because there is no count cache
    Given the <driver> search database is initialized
    And 25 searchable entities exist with description prefix "search-nocache"
    When I search page 1 of size 10 for entities with description prefix "search-nocache"
    And I search page 2 of size 10 for entities with description prefix "search-nocache"
    Then the search should return 10 rows and a total of 25
    And 2 COUNT queries should have run

    Examples:
      | driver  |
      | prisma  |
      | typeorm |

  Scenario Outline: Search filters match the expected entities
    Given the <driver> search database is initialized
    And entities exist with these descriptions: apple,banana,cherry,NULL
    When I filter the descriptions with <operation> and value "<value>"
    Then the filter should match <count> entities

    Examples:
      | driver  | operation             | value        | count |
      | prisma  | EQUAL                 | apple        | 1     |
      | prisma  | NOT_EQUAL             | apple        | 2     |
      | prisma  | LESS_THAN             | banana       | 1     |
      | prisma  | LESS_THAN_OR_EQUAL    | banana       | 2     |
      | prisma  | GREATER_THAN          | banana       | 1     |
      | prisma  | GREATER_THAN_OR_EQUAL | banana       | 2     |
      | prisma  | LIKE                  | an           | 1     |
      | prisma  | LIKE                  | AN           | 0     |
      | prisma  | ILIKE                 | AN           | 1     |
      | prisma  | STARTS_WITH           | ch           | 1     |
      | prisma  | ENDS_WITH             | ana          | 1     |
      | prisma  | CONTAINS              | RR           | 1     |
      | prisma  | IS_NULL               | x            | 1     |
      | prisma  | IS_NOT_NULL           | x            | 3     |
      | prisma  | IN_LIST               | apple,cherry | 2     |
      | prisma  | NOT_IN_LIST           | apple        | 2     |
      | prisma  | LIKE                  | %            | 0     |
      | typeorm | EQUAL                 | apple        | 1     |
      | typeorm | NOT_EQUAL             | apple        | 2     |
      | typeorm | LESS_THAN             | banana       | 1     |
      | typeorm | LESS_THAN_OR_EQUAL    | banana       | 2     |
      | typeorm | GREATER_THAN          | banana       | 1     |
      | typeorm | GREATER_THAN_OR_EQUAL | banana       | 2     |
      | typeorm | LIKE                  | an           | 1     |
      | typeorm | LIKE                  | AN           | 0     |
      | typeorm | ILIKE                 | AN           | 1     |
      | typeorm | STARTS_WITH           | ch           | 1     |
      | typeorm | ENDS_WITH             | ana          | 1     |
      | typeorm | CONTAINS              | RR           | 1     |
      | typeorm | IS_NULL               | x            | 1     |
      | typeorm | IS_NOT_NULL           | x            | 3     |
      | typeorm | IN_LIST               | apple,cherry | 2     |
      | typeorm | NOT_IN_LIST           | apple        | 2     |
      | typeorm | LIKE                  | %            | 0     |

  Scenario Outline: A filter on a null value uses IS NULL semantics
    Given the <driver> search database is initialized
    And entities exist with these descriptions: apple,banana,NULL
    When I filter the descriptions with EQUAL and a null value
    Then the filter should match <count> entities

    Examples:
      | driver  | count |
      | prisma  | 1     |
      | typeorm | 1     |

  Scenario Outline: Sorting orders the matching entities
    Given the <driver> search database is initialized
    And entities exist with these descriptions: banana,apple,cherry
    When I sort the descriptions <order>
    Then the sorted descriptions should be "<expected>"

    Examples:
      | driver  | order      | expected            |
      | prisma  | ASCENDING  | apple,banana,cherry |
      | prisma  | DESCENDING | cherry,banana,apple |
      | typeorm | ASCENDING  | apple,banana,cherry |
      | typeorm | DESCENDING | cherry,banana,apple |

  Scenario Outline: Several sort keys break ties in order
    Given the <driver> search database is initialized
    And entities exist with these descriptions: same,same,same,other
    When I sort by description ascending and then rank descending
    Then the sorted ranks should be "3,2,1,0"

    Examples:
      | driver  |
      | prisma  |
      | typeorm |

  Scenario Outline: Filter, sort and pagination combine with an exact total
    Given the <driver> search database is initialized
    And 45 searchable entities exist with description prefix "combined"
    When I search ranks below 15 sorted descending on page 2 of size 5
    Then the ranks should be "9,8,7,6,5" with a total of 15

    Examples:
      | driver  |
      | prisma  |
      | typeorm |

  Scenario Outline: Pages are stable by uuid when no sort is given
    Given the <driver> search database is initialized
    And 25 searchable entities exist with description prefix "stable"
    When I read 3 pages of size 10 without a sort
    Then the pages should be disjoint and ordered by uuid

    Examples:
      | driver  |
      | prisma  |
      | typeorm |

  Scenario Outline: Invalid searches are rejected with <error>
    Given the <driver> search database is initialized
    When I run a search with <problem>
    Then the operation should fail with <error>

    Examples:
      | driver  | problem          | error                |
      | prisma  | an unknown field | InvalidArgumentError |
      | prisma  | an unknown sort  | InvalidArgumentError |
      | prisma  | page zero        | InvalidArgumentError |
      | prisma  | a deep page      | OutOfRangeError      |
      | prisma  | a list filter without a list | InvalidArgumentError |
      | typeorm | an unknown field | InvalidArgumentError |
      | typeorm | an unknown sort  | InvalidArgumentError |
      | typeorm | page zero        | InvalidArgumentError |
      | typeorm | a deep page      | OutOfRangeError      |
      | typeorm | a list filter without a list | InvalidArgumentError |

  Scenario Outline: A search input DTO drives the search
    Given the <driver> search database is initialized
    And 25 searchable entities exist with description prefix "dto"
    When the search input DTO with page "2" and page size "5" is validated and searched
    Then the search should return 5 rows and a total of 25

    Examples:
      | driver  |
      | prisma  |
      | typeorm |

  Scenario Outline: An invalid search input DTO is rejected before any query
    Given the <driver> search database is initialized
    When the search input DTO with page "0" and page size "5" is validated
    Then the operation should fail with InvalidArgumentError

    Examples:
      | driver  |
      | prisma  |
      | typeorm |

  Scenario: The total stays exact when it is below the count threshold
    Given the typeorm search database is initialized
    And 25 searchable entities exist with description prefix "search-below"
    When I search page 1 of size 10 for entities with description prefix "search-below" and count threshold 100
    Then the search should return 10 rows and a total of 25
    And the total should be exact

  Scenario: The total is above the count threshold when there are more rows than the threshold
    Given the typeorm search database is initialized
    And 25 searchable entities exist with description prefix "search-above"
    And the table statistics are refreshed
    When I search page 1 of size 10 for entities with description prefix "search-above" and count threshold 10
    Then the search should return 10 rows and a total of at least 11
    And the total should be estimated

  Scenario: The estimate above the count threshold is close to the real total
    Given the typeorm search database is initialized
    And 25 searchable entities exist with description prefix "search-estimate"
    And the table statistics are refreshed
    When I search page 1 of size 10 for entities with description prefix "search-estimate" and count threshold 10
    Then the search should return 10 rows and a total of 25
    And the total should be estimated

  Scenario: A total equal to the count threshold is exact
    Given the typeorm search database is initialized
    And 25 searchable entities exist with description prefix "search-edge"
    When I search page 1 of size 10 for entities with description prefix "search-edge" and count threshold 25
    Then the search should return 10 rows and a total of 25
    And the total should be exact

  Scenario: The configured count threshold applies when the search sets none
    Given the typeorm search database is initialized with a count threshold of 10
    And 25 searchable entities exist with description prefix "search-config"
    And the table statistics are refreshed
    When I search page 1 of size 10 for entities with description prefix "search-config"
    Then the search should return 10 rows and a total of at least 11
    And the total should be estimated

  Scenario: A caller where clause is combined with the filters
    Given the prisma search database is initialized
    And entities exist with these descriptions: apple,avocado,banana
    When I search ranks from 1 upwards with the caller where clause for descriptions starting with "a"
    Then the search should return 1 rows and a total of 1

  Scenario: The maximum number of items can be lowered per search
    Given the prisma search database is initialized
    When I search page 3 of size 10 with a maximum of 20 items
    Then the operation should fail with OutOfRangeError
    And the error status should be 400

  Scenario: A search over a join counts the distinct rows
    Given the typeorm search database is initialized
    And an author with posts titled "x,y,z" exists
    When I search the posts of that author through a query builder with a page size of 2
    Then the posts should be "x,y" with a total of 3
