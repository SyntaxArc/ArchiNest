Feature: TTL Cache Decorator
  As a developer
  I want to cache method results with TTL expiration
  So that I can improve performance by avoiding redundant computations

  Mirrors ArchiPy cache_decorator.feature with TtlCache. Not applicable from ArchiPy: decorators importing without the cache extra and the async count cache reporting the missing extra (ArchiNest has no extras). ArchiPy decorators.feature (retry, timeout, execution time logging, deprecation and export scenarios) has no ArchiNest counterpart because core offers TtlCache only.

  Mirrors ArchiPy cache_decorator.feature for the TtlCache decorator in core.
  ArchiNest decorates methods only, so the function scenarios use a method of a small class.
  JavaScript has no keyword arguments, so the keyword argument scenarios use positional and object arguments.
  Equal numbers of different types do not exist in JavaScript, so the type scenarios use strings and numbers.
  Concurrent callers of an async method are not coalesced, so that scenario checks results and later hits.
  There is no optional cache extra in ArchiNest, so the import scenarios are replaced by method target checks.

  Scenario: Basic function caching
    Given a function decorated with TtlCache
    When I call the function with argument 5
    Then the function should be executed
    And the cached result should be 10
    When I call the function again with argument 5
    Then the function should not be executed again
    And the cached result should be 10

  Scenario: Different arguments create separate cache entries
    Given a function decorated with TtlCache
    When I call the function with argument 5
    Then the function should be executed
    When I call the function with argument 10
    Then the function should be executed
    And the execution count should be 2

  Scenario: Cache expiration after TTL
    Given a function decorated with TtlCache with TTL 1 seconds
    When I call the function with argument 5
    Then the function should be executed
    When I wait for 1.5 seconds
    And I call the function with argument 5
    Then the function should be executed again
    And the execution count should be 2

  Scenario: The TTL can be computed when the decorator is applied
    Given a function decorated with TtlCache with a TTL computed as 1 seconds
    When I call the function with argument 5
    And I wait for 1.5 seconds
    And I call the function with argument 5
    Then the function should be executed again
    And the execution count should be 2

  Scenario: Cache respects maxsize limit
    Given a function decorated with TtlCache with maxSize 3
    When I call the function with arguments 1, 2, 3, 4
    Then the execution count should be 4
    When I call the function with argument 1
    Then the function should be executed again
    And the execution count should be 5

  Scenario: The least recently used entry is evicted first
    Given a function decorated with TtlCache with maxSize 3
    When I call the function with arguments 1, 2, 3, 1, 4
    Then the execution count should be 4
    When I call the function with argument 1
    Then the function should not be executed again
    When I call the function with argument 2
    Then the function should be executed again

  Scenario: The default maxSize keeps one hundred entries
    Given a function decorated with TtlCache
    When I call the function with 101 different arguments
    Then the cache should hold 100 entries
    When I call the function with argument 0
    Then the function should be executed again

  Scenario: Instance method caching
    Given a class with a cached method
    When I create an instance and call the cached method with argument 5
    Then the method should be executed
    And the cached result should be 10
    When I call the cached method again with argument 5
    Then the method should not be executed again
    And the cached result should be 10

  Scenario: Cache shared across instances
    Given a class with a cached method
    When I create two instances
    And I call the cached method on instance 1 with argument 5
    Then the method should be executed
    When I call the cached method on instance 2 with argument 5
    Then the method should not be executed again
    And both instances should return the same result

  Scenario Outline: Instance state dependent results with perInstance <per_instance>
    Given a class whose cached method returns its instance value with perInstance <per_instance>
    When I read the cached method on instances holding values 1 and 2
    Then the two instances should return "<expected>"
    When I clear the cache of the first instance and change both instance values to 7
    Then the instances should return "<after_clear>"

    Examples:
      | per_instance | expected | after_clear |
      | false        | 1,1      | 7,7         |
      | true         | 1,2      | 7,2         |

  Scenario Outline: Mutating a result with copyResults <copy_results>
    Given a function returning a list decorated with TtlCache copyResults <copy_results>
    When I call the list function and mutate the result
    Then calling the list function again should return "<expected>"

    Examples:
      | copy_results | expected |
      | false        | 0,1,mut  |
      | true         | 0,1      |

  Scenario: Clear cache functionality
    Given a function decorated with TtlCache
    When I call the function with argument 5
    Then the function should be executed
    When I clear the cache
    And I call the function with argument 5
    Then the function should be executed again
    And the execution count should be 2

  Scenario: The cache size is observable
    Given a function decorated with TtlCache
    When I call the function with arguments 1, 2, 3, 3
    Then the cache should hold 3 entries
    When I clear the cache
    Then the cache should hold 0 entries

  Scenario: Clear all caches pattern
    Given a class with multiple cached methods
    When I call both cached methods
    Then both methods should be executed
    When I clear all caches
    And I call both cached methods again
    Then both methods should be executed again

  Scenario: None values are cached
    Given a function that returns undefined decorated with TtlCache
    When I call the function with argument 5
    Then the function should be executed
    And the cached result should be undefined
    When I call the function again with argument 5
    Then the function should not be executed again
    And the cached result should be undefined

  Scenario: Exceptions are not cached
    Given a function that raises exceptions decorated with TtlCache
    When I call the function with argument 5
    Then an exception should be raised
    And the function should be executed
    When I call the function with argument 5
    Then an exception should be raised
    And the function should be executed again

  Scenario: Async exceptions are not cached
    Given an async function that raises exceptions decorated with TtlCache
    When I await the function with argument 5
    Then an exception should be raised
    When I await the function with argument 5
    Then an exception should be raised
    And the function should be executed again
    And the execution count should be 2

  Scenario: Object arguments are keyed by their content
    Given a function with multiple parameters decorated with TtlCache
    When I call the function with positional 5 and object y=10
    Then the function should be executed
    And the cached result should be 15
    When I call the function with positional 5 and object y=10
    Then the function should not be executed again
    And the cached result should be 15
    When I call the function with positional 5 and object y=20
    Then the function should be executed again
    And the cached result should be 25

  Scenario: Object property order does not matter
    Given a function that echoes its arguments decorated with TtlCache
    When I call the echo function with the object {"a":1,"b":2}
    And I call the echo function with the object {"b":2,"a":1}
    Then the execution count should be 1

  Scenario: Method identity is preserved
    Given a class with a cached method
    When I create an instance
    Then the cached method should maintain identity consistency

  Scenario: Cache with different argument types
    Given a function that echoes its arguments decorated with TtlCache
    When I call the echo function with the string "test"
    Then the function should be executed
    When I call the echo function with the number 5
    Then the function should be executed
    When I call the echo function with the string "test"
    Then the function should not be executed again
    And the execution count should be 2

  Scenario: Equal looking values of different types are cached separately
    Given a function that echoes its arguments decorated with TtlCache
    When I call the echo function with the number 1
    Then the function should be executed
    When I call the echo function with the string "1"
    Then the function should be executed

  Scenario: Unkeyable arguments bypass the cache instead of failing
    Given a function that echoes its arguments decorated with TtlCache
    When I call the echo function with a function argument
    Then the function should be executed
    When I call the echo function with a function argument
    Then the function should be executed again
    And the execution count should be 2

  Scenario: Async functions are cached by their awaited result
    Given an async function decorated with TtlCache
    When I await the function with argument 5
    Then the function should be executed
    And the cached result should be 10
    When I await the function with argument 5
    Then the function should not be executed again
    And the cached result should be 10

  Scenario: Concurrent callers share the cache without errors
    Given an async function decorated with TtlCache
    When 8 callers call the function with argument 5 concurrently
    Then no caller should have raised an error
    And every caller should have received 10
    When I await the function with argument 5
    Then the function should not be executed again

  Scenario: Same-named cached methods in a class hierarchy do not share bound state
    Given a parent and child class with same-named cached methods
    When I call the child method with argument 3
    Then the child method result should be "child:base:3"

  Scenario: Only methods can be decorated
    When TtlCache is applied to a property descriptor holding a number
    Then the operation should fail with TypeError

  Scenario: Clearing an undecorated method is rejected
    Given a class with a plain method
    When I clear the cache of the plain method
    Then the operation should fail with TypeError
