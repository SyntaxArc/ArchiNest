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
  Redis-backed counterpart: the Cacheable, CachePut and CacheEvict decorators and the CacheService keep entries in Redis with a TTL instead of a per-process LRU, so there is no maxSize, no perInstance and no copyResults; the key builder renders numbers and numeric strings alike so equal values of different types share an entry; unserialisable arguments are hashed instead of bypassing the cache. Their scenarios follow the TtlCache ones, carry the needs-redis tag and reuse the TtlCache wording where the behaviour matches.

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

  @redis @needs-redis @redis-cache
  Scenario: Basic method caching
    Given a catalog service whose methods use the cache decorators
    When I call the catalog method with argument 5
    Then the catalog method should be executed
    And the catalog result should be 10
    When I call the catalog method again with argument 5
    Then the catalog method should not be executed again
    And the catalog result should be 10

  @redis @needs-redis @redis-cache
  Scenario: Different arguments create separate cache entries with the Redis cache decorators
    Given a catalog service whose methods use the cache decorators
    When I call the catalog method with argument 5
    Then the catalog method should be executed
    When I call the catalog method with argument 10
    Then the catalog method should be executed
    And the catalog execution count should be 2

  @redis @needs-redis @redis-cache
  Scenario: Cache expiration after TTL with the Redis cache decorators
    Given a catalog service whose methods use the cache decorators
    When I call the short-lived catalog method with argument 5
    Then the catalog method should be executed
    When I pause for 1500 milliseconds
    And I call the short-lived catalog method with argument 5
    Then the catalog method should be executed again
    And the catalog execution count should be 2

  @redis @needs-redis @redis-cache
  Scenario: Cache respects an explicit key function
    Given a catalog service whose methods use the cache decorators
    When I call the keyed catalog method with the arguments 1 and 2
    And I call the keyed catalog method with the arguments 1 and 3
    Then the catalog execution count should be 1

  @redis @needs-redis @redis-cache
  Scenario: Null values are cached by default
    Given a catalog service whose methods use the cache decorators
    When I call the nullable catalog method with argument 1
    And I call the nullable catalog method with argument 1
    Then the catalog execution count should be 1
    And the catalog result should be null

  @redis @needs-redis @redis-cache
  Scenario: Null values are skipped when cacheNull is false
    Given a catalog service whose methods use the cache decorators
    When I call the non-null catalog method with argument 1
    And I call the non-null catalog method with argument 1
    Then the catalog execution count should be 2

  @redis @needs-redis @redis-cache
  Scenario: Exceptions are not cached with the Redis cache decorators
    Given a catalog service whose methods use the cache decorators
    When I call the failing catalog method
    Then the catalog call should fail with "catalog failure"
    When I call the failing catalog method
    Then the catalog execution count should be 2

  @redis @needs-redis @redis-cache
  Scenario: Condition and unless decide what is cached
    Given a catalog service whose methods use the cache decorators
    When I call the conditional catalog method with argument 0
    And I call the conditional catalog method with argument 0
    Then the catalog execution count should be 2
    When I call the conditional catalog method with argument 60
    And I call the conditional catalog method with argument 60
    Then the catalog execution count should be 4
    When I call the conditional catalog method with argument 7
    And I call the conditional catalog method with argument 7
    Then the catalog execution count should be 5

  @redis @needs-redis @redis-cache
  Scenario: Clear cache functionality with the Redis cache decorators
    Given a catalog service whose methods use the cache decorators
    When I call the catalog method with argument 5
    And I evict the catalog entry for argument 5
    And I call the catalog method with argument 5
    Then the catalog execution count should be 2

  @redis @needs-redis @redis-cache
  Scenario: Clear all caches pattern with the Redis cache decorators
    Given a catalog service whose methods use the cache decorators
    When I call the catalog method with argument 1
    And I call the catalog method with argument 2
    And I evict every catalog entry
    Then the catalog cache should hold 0 entries
    When I call the catalog method with argument 1
    Then the catalog execution count should be 3

  @redis @needs-redis @redis-cache
  Scenario: Evict entries by pattern and before invocation
    Given a catalog service whose methods use the cache decorators
    When I call the catalog method with argument 11
    And I call the catalog method with argument 12
    And I call the catalog method with argument 21
    And I evict the catalog entries matching the prefix "1"
    Then the catalog cache should hold 1 entries
    When I call the failing evicting catalog method for argument 21
    Then the catalog call should fail with "evicted then failed"
    And the catalog cache should hold 0 entries

  @redis @needs-redis @redis-cache
  Scenario: A cache put always runs the method and refreshes the entry
    Given a catalog service whose methods use the cache decorators
    When I call the catalog method with argument 5
    And I put the catalog entry for argument 5 with the result 99
    And I call the catalog method again with argument 5
    Then the catalog result should be 99
    And the catalog execution count should be 1

  @redis @needs-redis @redis-cache
  Scenario: Concurrent callers share the cache without errors with the Redis cache decorators
    Given a catalog service whose methods use the cache decorators
    When 8 callers request the slow catalog method with argument 3 at once
    Then the catalog execution count should be 1
    And every concurrent caller should receive 6

  @redis @needs-redis @redis-cache
  Scenario Outline: Cache keys render <kind> arguments deterministically
    Then the cache key of "<namespace>" with the <kind> argument "<argument>" should be "<key>"

    Examples: Argument kinds
      | kind    | namespace | argument | key        |
      | number  | user      | 42       | user:42    |
      | string  | user      | alice    | user:alice |
      | boolean | flag      | true     | flag:true  |
      | null    | thing     | null     | thing:null |

  @redis @needs-redis @redis-cache
  Scenario: Long string parts are replaced by a digest
    Then the cache key of "blob" with a string argument of 200 characters should end in a 16 character digest
    And two different long strings should produce two different keys

  @redis @needs-redis @redis-cache
  Scenario: Equal values of different types share an entry
    Given a catalog service whose methods use the cache decorators
    When I call the catalog method with argument 5
    And I call the catalog method with the text argument "5"
    Then the catalog execution count should be 1

  @redis @needs-redis @redis-cache
  Scenario: Object arguments are hashed in a stable order
    Then the cache key of an object with its fields in two orders should be identical
    And the cache key of a date should be its ISO time
    And a custom separator and part length are honoured

  @redis @needs-redis @redis-cache
  Scenario: A cache decorator without the Redis module fails with a clear error
    When I call a cached method on an instance created outside the Nest container
    Then the operation should fail with Error
    And the failure message should mention "found no CacheService"

  @redis @needs-redis @redis-cache
  Scenario: Decorators reject anything that is not a method
    Then decorating a property with Cacheable should fail with "can only decorate methods"

  @redis @needs-redis @redis-cache-service
  Scenario: The cache service stores JSON under a prefix with a TTL
    Given a cache service with the prefix "bdd:" and a default TTL of 120 seconds
    When I set the cache entry "profile" to the JSON {"name":"Alice"}
    Then the cache entry "profile" should read back as {"name":"Alice"}
    And the raw Redis key "bdd:profile" should exist with a TTL between 100 and 120 seconds
    And the cache should report that "profile" exists
    When I delete the cache entry "profile"
    Then the cache should report that "profile" does not exist

  @redis @needs-redis @redis-cache-service
  Scenario: Entries can be kept without a TTL or given a jittered one
    Given a cache service with the prefix "bdd:" and a default TTL of 120 seconds
    When I set the cache entry "forever" to the JSON 1 without a TTL
    Then the raw Redis key "bdd:forever" should have no expiry
    Given a cache service with a jitter ratio of 0.5 and a default TTL of 100 seconds
    When I set the cache entry "jittered" to the JSON 1
    Then the raw Redis key "jittered" should exist with a TTL between 100 and 150 seconds

  @redis @needs-redis @redis-cache-service
  Scenario: Cache lookups load once and honour shouldCache
    Given a cache service with the prefix "bdd:" and a default TTL of 120 seconds
    When I get or set the cache entry "loaded" with a loader returning 7
    And I get or set the cache entry "loaded" with a loader returning 8
    Then the cache loader should have run 1 times
    And the loaded cache value should be 7
    When I get or set the cache entry "skipped" with a loader returning -1 that should not be cached
    Then the cache entry "skipped" should not exist

  @redis @needs-redis @redis-cache-service
  Scenario: Entries that cannot be decoded are treated as a miss
    Given a cache service with the prefix "bdd:" and a default TTL of 120 seconds
    When the raw Redis key "bdd:broken" holds the text "not json"
    Then the cache entry "broken" should read back as undefined

  @redis @needs-redis @redis-cache-service
  Scenario: Pattern deletion removes only matching entries
    Given a cache service with the prefix "bdd:" and a default TTL of 120 seconds
    When I set the cache entry "list:1" to the JSON 1
    And I set the cache entry "list:2" to the JSON 2
    And I set the cache entry "other" to the JSON 3
    And I delete the cache entries matching "list:*"
    Then the cache delete should have removed 2 entries
    And the cache entry "other" should read back as 3

  @redis @needs-redis @redis-cache-service
  Scenario Outline: The cache service <mode> when Redis is unreachable
    Given a cache service over an unreachable Redis server that fails <mode>
    When I read and write the cache entry "down"
    Then the cache outcome should be "<outcome>"

    Examples: Failure modes
      | mode   | outcome            |
      | open   | continues uncached |
      | closed | CacheError         |
