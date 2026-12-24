Feature: Range and search input DTOs
  As a developer
  I want request ranges validated before they reach a query
  So that inverted, oversized or stale ranges are refused

  Mirrors ArchiPy range_dtos.feature. The range DTOs take from and to instead of from_ and to. Dates and datetimes are read from ISO 8601 text and text without an offset is UTC. A decimal range keeps its bounds as decimal text, so no precision is lost, and compares them exactly. An inverted range raises OutOfRangeError and an unreadable bound raises InvalidArgumentError.
  The range and search input scenarios of ArchiPy are mirrored first. The scenarios that follow cover PaginationDto, SortDto, FilterDto, SearchInputDto and the search output DTOs. Pagination beyond the item limit raises OutOfRangeError, a subclass of InvalidArgumentError; every other violation raises InvalidArgumentError with the violations in its details. Numeric strings are coerced to numbers, the whitespace around strings is stripped, and unknown properties are ignored, as in ArchiPy.
  ArchiPy has no feature file for its BaseDTO and BaseEntity, so the final scenarios, which cover BaseDto and the entity bases, follow the ArchiNest unit specs and the validation behaviour described in ARCHITECTURE.md. BaseDto validation ignores unknown properties and reports every violation in the details of an InvalidArgumentError. Entities are immutable value holders built from their props; UpdatableEntity adds updatedAt and DeletableEntity adds deletedAt and isDeleted.

  Scenario Outline: A <kind> range is checked for order
    When a <kind> range from <from> to <to> is built
    Then the range should be <outcome>

    Examples: Range orders
      | kind     | from                | to                  | outcome  |
      | integer  | 1                   | 5                   | accepted |
      | integer  | 5                   | 5                   | accepted |
      | integer  | 6                   | 5                   | rejected |
      | decimal  | 1.5                 | 2.5                 | accepted |
      | decimal  | 2.5                 | 1.5                 | rejected |
      | date     | 2024-01-01          | 2024-01-02          | accepted |
      | date     | 2024-01-02          | 2024-01-01          | rejected |
      | datetime | 2024-01-01T10:00:00 | 2024-01-01T11:00:00 | accepted |
      | datetime | 2024-01-01T11:00:00 | 2024-01-01T10:00:00 | rejected |

  Scenario Outline: A range with only <open_end> is accepted
    When an integer range with only <open_end> is built
    Then the range should be accepted

    Examples: Open ranges
      | open_end |
      | a start  |
      | an end   |
      | no ends  |

  Scenario Outline: A decimal range reads <value> as a decimal
    When a decimal range is built from the text "<value>" up to the text "10"
    Then the range should be <outcome>

    Examples: Decimal inputs
      | value | outcome  |
      | 2.50  | accepted |
      | abc   | rejected |

  Scenario Outline: An interval range of <interval> from <hours_ago_from> to <hours_ago_to> hours ago is <outcome>
    When an interval range of <interval> from <hours_ago_from> to <hours_ago_to> hours ago is built
    Then the range should be <outcome>

    Examples: Interval limits
      | interval | hours_ago_from | hours_ago_to | outcome  |
      | HOURS    | 25             | 1            | accepted |
      | HOURS    | 800            | 1            | rejected |
      | SECONDS  | 80             | 72           | rejected |
      | MINUTES  | 4              | 1            | rejected |
      | MINUTES  | 1              | 0            | accepted |

  Scenario: A search input holds a page and a sort
    When a search input with page 2 of size 10 and no sort is built
    Then the search input should hold page 2 of size 10

  Scenario: A search input without a page or a sort is accepted
    When a search input with no page and no sort is built
    Then the search input should hold no page

  Scenario: Pagination has defaults
    When I validate a PaginationDto from the payload {}
    Then the operation should succeed
    And the validated DTO has "page" equal to 1
    And the validated DTO has "pageSize" equal to 10
    And the validated DTO has "offset" equal to 0

  Scenario Outline: A page <page> of size <size> is <outcome>
    When I validate a PaginationDto from the payload {"page": <page>, "pageSize": <size>}
    Then the pagination is <outcome>

    Examples: Page bounds
      | page  | size | outcome  |
      | 1     | 1    | accepted |
      | 1     | 100  | accepted |
      | 100   | 100  | accepted |
      | 0     | 10   | rejected |
      | -1    | 10   | rejected |
      | 1     | 0    | rejected |
      | 1     | 101  | rejected |
      | 1.5   | 10   | rejected |
      | "3"   | 20   | accepted |
      | "abc" | 20   | rejected |

  Scenario Outline: The offset of page <page> with size <size> is <offset>
    When I validate a PaginationDto from the payload {"page": <page>, "pageSize": <size>}
    Then the validated DTO has "offset" equal to <offset>

    Examples: Offsets
      | page | size | offset |
      | 1    | 10   | 0      |
      | 2    | 10   | 10     |
      | 3    | 20   | 40     |
      | 100  | 100  | 9900   |

  Scenario: Pagination beyond the item limit is out of range
    When I validate a PaginationDto from the payload {"page": 101, "pageSize": 100}
    Then the operation should fail with OutOfRangeError
    And the error code should be "OUT_OF_RANGE"
    And the error status should be 400

  Scenario: The item limit can be lowered by a subclass
    Given a pagination DTO class limited to 50 items
    When I validate that pagination DTO from the payload {"page": 6, "pageSize": 10}
    Then the operation should fail with OutOfRangeError
    When I validate that pagination DTO from the payload {"page": 5, "pageSize": 10}
    Then the operation should succeed

  Scenario: Unknown pagination properties are ignored
    When I validate a PaginationDto from the payload {"page": 1, "limit": 5}
    Then the operation should succeed
    And the validated DTO has "limit" equal to undefined

  Scenario: Sorting defaults to newest first
    When I validate a SortDto from the payload {}
    Then the validated DTO has "column" equal to "createdAt"
    And the validated DTO has "order" equal to "DESCENDING"

  Scenario: The default sort can be built without a payload
    Then the default SortDto sorts "createdAt" in "DESCENDING" order

  Scenario Outline: The sort order <order> is <outcome>
    When I validate a SortDto from the payload {"column": "rank", "order": "<order>"}
    Then the sort is <outcome>

    Examples: Sort orders
      | order      | outcome  |
      | ASCENDING  | accepted |
      | DESCENDING | accepted |
      | up         | rejected |
      | ascending  | rejected |

  Scenario: A sort needs a column name
    When I validate a SortDto from the payload {"column": ""}
    Then the operation should fail with InvalidArgumentError

  Scenario Outline: A filter with operation <operation> is <outcome>
    When I validate a FilterDto from the payload {"field": "rank", "operation": "<operation>", "value": 5}
    Then the filter is <outcome>

    Examples: Filter operations
      | operation             | outcome  |
      | EQUAL                 | accepted |
      | NOT_EQUAL             | accepted |
      | LESS_THAN             | accepted |
      | LESS_THAN_OR_EQUAL    | accepted |
      | GREATER_THAN          | accepted |
      | GREATER_THAN_OR_EQUAL | accepted |
      | IN_LIST               | accepted |
      | NOT_IN_LIST           | accepted |
      | LIKE                  | accepted |
      | ILIKE                 | accepted |
      | STARTS_WITH           | accepted |
      | ENDS_WITH             | accepted |
      | CONTAINS              | accepted |
      | IS_NULL               | accepted |
      | IS_NOT_NULL           | accepted |
      | in-list               | accepted |
      | in_list               | accepted |
      | BETWEEN               | rejected |

  Scenario: A filter needs a field name
    When I validate a FilterDto from the payload {"field": "", "operation": "EQUAL", "value": 1}
    Then the operation should fail with InvalidArgumentError

  Scenario: A filter value is optional at the DTO level
    When I validate a FilterDto from the payload {"field": "deletedAt", "operation": "IS_NULL"}
    Then the operation should succeed

  Scenario: A search input is valid when empty and defaults nothing
    When I validate a SearchInputDto from the payload {}
    Then the operation should succeed
    And the validated DTO has "filters" equal to undefined
    And the validated DTO has "sort" equal to undefined
    And the validated DTO has "pagination" equal to undefined

  Scenario: A search input builds nested DTO instances with their defaults
    When I validate a SearchInputDto from the payload {"filters": [{"field": "rank", "operation": "LESS_THAN", "value": 5}], "sort": [{"column": "rank"}], "pagination": {"page": 2}}
    Then the validated DTO has "filters.0.operation" equal to "LESS_THAN"
    And the validated DTO has "sort.0.order" equal to "DESCENDING"
    And the validated DTO has "pagination.pageSize" equal to 10
    And the validated DTO has "pagination.offset" equal to 10
    And the nested search DTOs are instances of FilterDto, SortDto and PaginationDto

  Scenario Outline: A search input with <problem> is rejected
    When I validate a SearchInputDto from the payload <payload>
    Then the operation should fail with InvalidArgumentError

    Examples: Invalid search inputs
      | problem                     | payload                                            |
      | an unknown operation        | {"filters": [{"field": "a", "operation": "nope"}]} |
      | filters that are not a list | {"filters": "a"}                                   |
      | an invalid sort order       | {"sort": [{"column": "a", "order": "up"}]}         |
      | a sort that is not a list   | {"sort": {}}                                       |
      | a page below one            | {"pagination": {"page": 0}}                        |
      | a page size above 100       | {"pagination": {"pageSize": 500}}                  |

  Scenario: A search input reports the nested violations
    When I validate a SearchInputDto from the payload {"pagination": {"page": 0}}
    Then the DTO violations include "page must not be less than 1"

  Scenario: A search input throws out of range when the nested pagination passes the limit
    When I validate a SearchInputDto from the payload {"pagination": {"page": 101, "pageSize": 100}}
    Then the operation should fail with OutOfRangeError

  Scenario: A search input serializes back to a plain object
    When I validate a SearchInputDto from the payload {"filters": [{"field": "name", "operation": "CONTAINS", "value": "a"}], "pagination": {"page": 2, "pageSize": 5}}
    Then the plain form of the DTO has "pagination.page" equal to 2
    And the plain form of the DTO has "filters.0.field" equal to "name"

  Scenario Outline: The filter <operation> with <value> passes the filter check as <outcome>
    When a filter on "rank" with operation "<operation>" and <value> is checked
    Then the filter check is <outcome>

    Examples: Filter value rules
      | operation   | value        | outcome  |
      | EQUAL       | value 1      | accepted |
      | EQUAL       | no value     | rejected |
      | IS_NULL     | no value     | accepted |
      | IS_NOT_NULL | no value     | accepted |
      | IN_LIST     | value [1, 2] | accepted |
      | IN_LIST     | value 1      | rejected |
      | NOT_IN_LIST | value 1      | rejected |
      | NOT_IN_LIST | value []     | accepted |
      | CONTAINS    | value "a"    | accepted |
      | CONTAINS    | value 3      | rejected |
      | STARTS_WITH | value 3      | rejected |
      | nope        | value 1      | rejected |

  Scenario Outline: A pagination of page <page> and size <size> passes the pagination check as <outcome>
    When a pagination of page <page> and size <size> is checked against <limit> items
    Then the pagination check is <outcome>

    Examples: Pagination rules
      | page | size | limit | outcome      |
      | 2    | 20   | 10000 | accepted     |
      | 0    | 10   | 10000 | rejected     |
      | 1.5  | 10   | 10000 | rejected     |
      | 1    | 0    | 10000 | rejected     |
      | 1    | -3   | 10000 | rejected     |
      | 101  | 100  | 10000 | out of range |
      | 101  | 100  | 20000 | accepted     |

  Scenario: LIKE wildcards are escaped
    Then escaping the LIKE pattern "50%_off\" gives "50\%\_off\\"

  Scenario: The filter operations and sort orders are fixed sets
    Then the filter operations are "EQUAL, NOT_EQUAL, LESS_THAN, LESS_THAN_OR_EQUAL, GREATER_THAN, GREATER_THAN_OR_EQUAL, IN_LIST, NOT_IN_LIST, LIKE, ILIKE, STARTS_WITH, ENDS_WITH, CONTAINS, IS_NULL, IS_NOT_NULL"
    And the sort orders are "ASCENDING, DESCENDING"

  Scenario: A DTO is built from a plain object with its defaults applied
    When I build the sample DTO from the payload {"email": "a@b.co"}
    Then the built DTO is an instance of the sample DTO
    And the validated DTO has "name" equal to "anonymous"
    And the validated DTO has "email" equal to "a@b.co"

  Scenario: Building does not validate
    When I build the sample DTO from the payload {"email": "nope"}
    Then the operation should succeed
    And the validated DTO has "email" equal to "nope"

  Scenario: A DTO serializes to a plain object
    When I build the sample DTO from the payload {"email": "a@b.co", "name": "n"}
    Then the plain form of the DTO has "email" equal to "a@b.co"
    And the plain form of the DTO has "name" equal to "n"
    And the JSON form of the DTO is {"email":"a@b.co","name":"n"}

  Scenario: A valid payload passes validation
    When I validate the sample DTO from the payload {"email": "a@b.co"}
    Then the operation should succeed
    And the validated DTO has "email" equal to "a@b.co"

  Scenario: An invalid payload is reported as an InvalidArgumentError
    When I validate the sample DTO from the payload {"email": "nope"}
    Then the operation should fail with InvalidArgumentError
    And the error code should be "INVALID_ARGUMENT"
    And the error status should be 400
    And the DTO violations include "email must be an email"

  Scenario: Unknown properties are ignored
    When I validate the sample DTO from the payload {"email": "a@b.co", "extra": 1}
    Then the operation should succeed
    And the validated DTO has "extra" equal to undefined

  Scenario: The whitespace around strings is stripped
    When I validate the sample DTO from the payload {"email": " a@b.co "}
    Then the operation should succeed
    And the validated DTO has "email" equal to "a@b.co"

  Scenario: The violations of nested objects are reported
    When I validate the nested sample DTO from the payload {"address": {"zip": "x"}}
    Then the operation should fail with InvalidArgumentError
    And the DTO violations include "zip must be an integer number"

  Scenario: A nested object is built as its own DTO class
    When I validate the nested sample DTO from the payload {"address": {"zip": 12345}}
    Then the validated DTO has "address.zip" equal to 12345
    And the nested address is an instance of the address DTO

  Scenario: A validation pipe with the defaults treats a body as BaseDto does
    When a validation pipe with the DTO defaults receives the payload {"email": " a@b.co ", "extra": 1}
    Then the operation should succeed
    And the validated DTO has "email" equal to "a@b.co"
    And the validated DTO has "extra" equal to undefined

  Scenario Outline: A <kind> entity exposes what it was built with
    Given a <kind> entity built with a deletion timestamp of <deleted>
    Then the entity identity is "11111111-1111-4111-8111-111111111111"
    And the entity creation timestamp is "2026-01-01T00:00:00.000Z"
    And the entity <has_updated> an update timestamp
    And the entity deletion state is <is_deleted>

    Examples: Entity kinds
      | kind      | deleted    | has_updated    | is_deleted     |
      | base      | none       | does not carry | not-applicable |
      | updatable | none       | carries        | not-applicable |
      | deletable | none       | carries        | false          |
      | deletable | 2026-02-01 | carries        | true           |

  Scenario Outline: A search output with <total> rows over a threshold of <threshold> is estimated <estimated>
    When a search output of kind <kind> with <total> rows and a threshold of <threshold> is built
    Then the search output total should be <total>
    And the search output estimate flag should be <estimated>

    Examples: Search outputs
      | kind      | total | threshold | estimated |
      | estimated | 5     | 10        | false     |
      | estimated | 11    | 10        | true      |
      | exact     | 11    | 10        | false     |
