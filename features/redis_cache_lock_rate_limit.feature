@redis @needs-redis
Feature: Redis cache, lock and rate limit
  As a developer
  I want the cache-aside helpers, the distributed lock and the rate limiter to work against a real Redis
  So that decorated services behave the same in production as in unit tests
  Redis-backed counterpart of ArchiPy cache_decorator.feature: scenario names and Given/When/Then wording follow it where the behaviour matches, with the Cacheable, CachePut and CacheEvict decorators in place of the in-process ttl_cache decorator. ArchiPy has no distributed lock or rate limiter feature outside gRPC, so those scenarios are ArchiNest-specific.
  Differences from ArchiPy: entries live in Redis with a TTL instead of a per-process LRU, so there is no maxsize, no per_instance and no copy_results; the key builder renders numbers and numeric strings alike so equal values of different types share an entry; unserialisable arguments are hashed instead of bypassing the cache.

  @redis-cache
  Scenario: Basic method caching
    Given a catalog service whose methods use the cache decorators
    When I call the catalog method with argument 5
    Then the catalog method should be executed
    And the catalog result should be 10
    When I call the catalog method again with argument 5
    Then the catalog method should not be executed again
    And the catalog result should be 10

  @redis-cache
  Scenario: Different arguments create separate cache entries
    Given a catalog service whose methods use the cache decorators
    When I call the catalog method with argument 5
    Then the catalog method should be executed
    When I call the catalog method with argument 10
    Then the catalog method should be executed
    And the catalog execution count should be 2

  @redis-cache
  Scenario: Cache expiration after TTL
    Given a catalog service whose methods use the cache decorators
    When I call the short-lived catalog method with argument 5
    Then the catalog method should be executed
    When I pause for 1500 milliseconds
    And I call the short-lived catalog method with argument 5
    Then the catalog method should be executed again
    And the catalog execution count should be 2

  @redis-cache
  Scenario: Cache respects an explicit key function
    Given a catalog service whose methods use the cache decorators
    When I call the keyed catalog method with the arguments 1 and 2
    And I call the keyed catalog method with the arguments 1 and 3
    Then the catalog execution count should be 1

  @redis-cache
  Scenario: Null values are cached by default
    Given a catalog service whose methods use the cache decorators
    When I call the nullable catalog method with argument 1
    And I call the nullable catalog method with argument 1
    Then the catalog execution count should be 1
    And the catalog result should be null

  @redis-cache
  Scenario: Null values are skipped when cacheNull is false
    Given a catalog service whose methods use the cache decorators
    When I call the non-null catalog method with argument 1
    And I call the non-null catalog method with argument 1
    Then the catalog execution count should be 2

  @redis-cache
  Scenario: Exceptions are not cached
    Given a catalog service whose methods use the cache decorators
    When I call the failing catalog method
    Then the catalog call should fail with "catalog failure"
    When I call the failing catalog method
    Then the catalog execution count should be 2

  @redis-cache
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

  @redis-cache
  Scenario: Clear cache functionality
    Given a catalog service whose methods use the cache decorators
    When I call the catalog method with argument 5
    And I evict the catalog entry for argument 5
    And I call the catalog method with argument 5
    Then the catalog execution count should be 2

  @redis-cache
  Scenario: Clear all caches pattern
    Given a catalog service whose methods use the cache decorators
    When I call the catalog method with argument 1
    And I call the catalog method with argument 2
    And I evict every catalog entry
    Then the catalog cache should hold 0 entries
    When I call the catalog method with argument 1
    Then the catalog execution count should be 3

  @redis-cache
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

  @redis-cache
  Scenario: A cache put always runs the method and refreshes the entry
    Given a catalog service whose methods use the cache decorators
    When I call the catalog method with argument 5
    And I put the catalog entry for argument 5 with the result 99
    And I call the catalog method again with argument 5
    Then the catalog result should be 99
    And the catalog execution count should be 1

  @redis-cache
  Scenario: Concurrent callers share the cache without errors
    Given a catalog service whose methods use the cache decorators
    When 8 callers request the slow catalog method with argument 3 at once
    Then the catalog execution count should be 1
    And every concurrent caller should receive 6

  @redis-cache
  Scenario Outline: Cache keys render <kind> arguments deterministically
    Then the cache key of "<namespace>" with the <kind> argument "<argument>" should be "<key>"

    Examples: Argument kinds
      | kind    | namespace | argument         | key                     |
      | number  | user      | 42               | user:42                 |
      | string  | user      | alice            | user:alice              |
      | boolean | flag      | true             | flag:true               |
      | null    | thing     | null             | thing:null              |

  @redis-cache
  Scenario: Long string parts are replaced by a digest
    Then the cache key of "blob" with a string argument of 200 characters should end in a 16 character digest
    And two different long strings should produce two different keys

  @redis-cache
  Scenario: Equal values of different types share an entry
    Given a catalog service whose methods use the cache decorators
    When I call the catalog method with argument 5
    And I call the catalog method with the text argument "5"
    Then the catalog execution count should be 1

  @redis-cache
  Scenario: Object arguments are hashed in a stable order
    Then the cache key of an object with its fields in two orders should be identical
    And the cache key of a date should be its ISO time
    And a custom separator and part length are honoured

  @redis-cache
  Scenario: A cache decorator without the Redis module fails with a clear error
    When I call a cached method on an instance created outside the Nest container
    Then the operation should fail with Error
    And the failure message should mention "found no CacheService"

  @redis-cache
  Scenario: Decorators reject anything that is not a method
    Then decorating a property with Cacheable should fail with "can only decorate methods"

  @redis-cache-service
  Scenario: The cache service stores JSON under a prefix with a TTL
    Given a cache service with the prefix "bdd:" and a default TTL of 120 seconds
    When I set the cache entry "profile" to the JSON {"name":"Alice"}
    Then the cache entry "profile" should read back as {"name":"Alice"}
    And the raw Redis key "bdd:profile" should exist with a TTL between 100 and 120 seconds
    And the cache should report that "profile" exists
    When I delete the cache entry "profile"
    Then the cache should report that "profile" does not exist

  @redis-cache-service
  Scenario: Entries can be kept without a TTL or given a jittered one
    Given a cache service with the prefix "bdd:" and a default TTL of 120 seconds
    When I set the cache entry "forever" to the JSON 1 without a TTL
    Then the raw Redis key "bdd:forever" should have no expiry
    Given a cache service with a jitter ratio of 0.5 and a default TTL of 100 seconds
    When I set the cache entry "jittered" to the JSON 1
    Then the raw Redis key "jittered" should exist with a TTL between 100 and 150 seconds

  @redis-cache-service
  Scenario: Cache lookups load once and honour shouldCache
    Given a cache service with the prefix "bdd:" and a default TTL of 120 seconds
    When I get or set the cache entry "loaded" with a loader returning 7
    And I get or set the cache entry "loaded" with a loader returning 8
    Then the cache loader should have run 1 times
    And the loaded cache value should be 7
    When I get or set the cache entry "skipped" with a loader returning -1 that should not be cached
    Then the cache entry "skipped" should not exist

  @redis-cache-service
  Scenario: Entries that cannot be decoded are treated as a miss
    Given a cache service with the prefix "bdd:" and a default TTL of 120 seconds
    When the raw Redis key "bdd:broken" holds the text "not json"
    Then the cache entry "broken" should read back as undefined

  @redis-cache-service
  Scenario: Pattern deletion removes only matching entries
    Given a cache service with the prefix "bdd:" and a default TTL of 120 seconds
    When I set the cache entry "list:1" to the JSON 1
    And I set the cache entry "list:2" to the JSON 2
    And I set the cache entry "other" to the JSON 3
    And I delete the cache entries matching "list:*"
    Then the cache delete should have removed 2 entries
    And the cache entry "other" should read back as 3

  @redis-cache-service
  Scenario Outline: The cache service <mode> when Redis is unreachable
    Given a cache service over an unreachable Redis server that fails <mode>
    When I read and write the cache entry "down"
    Then the cache outcome should be "<outcome>"

    Examples: Failure modes
      | mode   | outcome            |
      | open   | continues uncached |
      | closed | CacheError         |

  @redis-lock
  Scenario: Acquire and release a lock
    Given a distributed lock service
    When I acquire the lock "bdd-resource"
    Then the lock should be held
    And the raw Redis key "lock:bdd-resource" should exist with a TTL between 1 and 30 seconds
    When I release the lock
    Then the lock should not be held
    And releasing the lock again should report false

  @redis-lock
  Scenario: A held lock refuses another holder
    Given a distributed lock service
    When I acquire the lock "bdd-resource"
    And another holder tries the lock "bdd-resource" without waiting
    Then the other holder should not get the lock
    When another holder acquires the lock "bdd-resource" for 100 milliseconds of waiting
    Then the operation should fail with ResourceLockedError
    And the error status should be 409

  @redis-lock
  Scenario: A waiting holder gets the lock after the release
    Given a distributed lock service
    When I acquire the lock "bdd-resource"
    And the lock is released after 150 milliseconds
    And another holder waits up to 3000 milliseconds for the lock "bdd-resource"
    Then the other holder should get the lock

  @redis-lock
  Scenario: A lock expires on its own and a stale handle cannot release the new owner
    Given a distributed lock service
    When I acquire the lock "bdd-resource" with a TTL of 100 milliseconds
    And I pause for 250 milliseconds
    Then the lock should not be held
    When another holder tries the lock "bdd-resource" without waiting
    Then the other holder should get the lock
    And releasing the lock again should report false
    And the other holder should still hold the lock

  @redis-lock
  Scenario: A lock can be extended only while held
    Given a distributed lock service
    When I acquire the lock "bdd-resource" with a TTL of 1000 milliseconds
    And I extend the lock to 60000 milliseconds
    Then the extension should be applied
    And the raw Redis key "lock:bdd-resource" should exist with a TTL between 50 and 60 seconds
    When I release the lock
    And I extend the lock to 60000 milliseconds
    Then the extension should be refused

  @redis-lock
  Scenario: Running work under a lock releases it afterwards and on failure
    Given a distributed lock service
    When I run work under the lock "bdd-resource" that returns "done"
    Then the work result should be "done"
    And the raw Redis key "lock:bdd-resource" should not exist
    When I run work under the lock "bdd-resource" that fails with "work failed"
    Then the operation should fail with Error
    And the raw Redis key "lock:bdd-resource" should not exist

  @redis-lock
  Scenario: WithLock serialises concurrent calls for the same key
    Given a service whose method uses WithLock keyed by its argument
    When 3 calls for the key 7 run at once
    Then the calls should have run one after another
    When 2 calls for different keys run at once
    Then the calls should have overlapped

  @redis-lock
  Scenario: WithLock gives up after its wait and the options are honoured
    Given a service whose method uses WithLock keyed by its argument
    When a call for the key 9 holds the lock while another call waits 50 milliseconds
    Then the operation should fail with ResourceLockedError
    And the lock key prefix option should be honoured

  @redis-rate-limit
  Scenario Outline: Rate limit windows are built from time components
    Then the window of <calls> calls with "<components>" should last <milliseconds> milliseconds

    Examples: Windows
      | calls | components              | milliseconds |
      | 5     | seconds 1               | 1000         |
      | 3     | minutes 1               | 60000        |
      | 2     | hours 1                 | 3600000      |
      | 1     | days 1                  | 86400000     |
      | 4     | minutes 1 seconds 30    | 90000        |
      | 6     | milliseconds 250        | 250          |

  @redis-rate-limit
  Scenario: The window shorthands cover a second, a minute, an hour and a day
    Then the shorthand windows for 7 calls should last 1000, 60000, 3600000 and 86400000 milliseconds

  @redis-rate-limit
  Scenario Outline: Invalid rate limit windows are rejected
    When I build a rate limit window with <input>
    Then the operation should fail with InvalidArgumentError

    Examples: Inputs
      | input                |
      | zero calls           |
      | a fractional count   |
      | a negative duration  |
      | no duration at all   |

  @redis-rate-limit
  Scenario: Calls within the limit are allowed and then rejected
    Given a rate limiter service
    When "client-1" consumes a window of 3 calls per minute 3 times
    Then every consumption should be allowed
    And the last consumption should report 0 remaining
    When "client-1" consumes a window of 3 calls per minute
    Then the consumption should be rejected
    And the rejection should advise a retry within 60 seconds

  @redis-rate-limit
  Scenario: The window resets after it elapses
    Given a rate limiter service
    When "client-1" consumes a window of 1 calls per 300 milliseconds
    And "client-1" consumes a window of 1 calls per 300 milliseconds
    Then the consumption should be rejected
    When I pause for 500 milliseconds
    And "client-1" consumes a window of 1 calls per 300 milliseconds
    Then the consumption should be allowed

  @redis-rate-limit
  Scenario: Several windows report the tightest one and stop at the first rejection
    Given a rate limiter service
    When "client-1" consumes the windows 10 calls per second and 2 calls per minute
    Then the consumption should be allowed with 1 remaining
    When "client-1" consumes the windows 10 calls per second and 2 calls per minute
    And "client-1" consumes the windows 10 calls per second and 2 calls per minute
    Then the consumption should be rejected
    And the rejection should come from the window of 2 calls

  @redis-rate-limit
  Scenario: A cost counts several calls at once and must be positive
    Given a rate limiter service
    When "client-1" consumes a window of 5 calls per minute with a cost of 3
    Then the consumption should be allowed with 2 remaining
    When "client-1" consumes a window of 5 calls per minute with a cost of 3
    Then the consumption should be rejected
    When "client-1" consumes a window of 5 calls per minute with a cost of 0
    Then the operation should fail with InvalidArgumentError
    When "client-1" consumes no windows
    Then the operation should fail with InvalidArgumentError

  @redis-rate-limit
  Scenario: Identifiers and scopes are counted separately
    Given a rate limiter service
    When "client-1" consumes a window of 1 calls per minute
    And "client-2" consumes a window of 1 calls per minute
    Then the consumption should be allowed
    When "client-1" consumes a window of 1 calls per minute in the scope "other"
    Then the consumption should be allowed
    When "client-1" consumes a window of 1 calls per minute
    Then the consumption should be rejected

  @redis-rate-limit
  Scenario: The counter can be peeked at and reset
    Given a rate limiter service
    When "client-1" consumes a window of 5 calls per minute 2 times
    Then the peeked count for "client-1" in a window of 5 calls per minute should be 2
    When I reset "client-1" for a window of 5 calls per minute
    Then the peeked count for "client-1" in a window of 5 calls per minute should be 0
    And the rate limit key for "client-1" should be "ratelimit:default:5x60000ms:client-1"

  @redis-rate-limit
  Scenario Outline: The rate limiter <mode> when Redis is unreachable
    Given a rate limiter over an unreachable Redis server that fails <mode>
    When "client-1" consumes a window of 1 calls per minute
    Then the rate limit outcome should be "<outcome>"

    Examples: Failure modes
      | mode   | outcome       |
      | open   | allowed    |
      | closed | CacheError |

  @redis-rate-limit @redis-http
  Scenario: The interceptor exposes headers and answers 429 with the stable error body
    Given an HTTP application with rate limited routes
    When I request "/things/open" 3 times
    Then the last response should be 200 with the rate limit headers limit 3 and remaining 0
    When I request "/things/open" 1 times
    Then the last response should be 429 with the code "RATE_LIMIT_EXCEEDED" and a Retry-After header

  @redis-rate-limit @redis-http
  Scenario: Handler limits, skips, costs and stacked windows
    Given an HTTP application with rate limited routes
    Then requesting "/things/strict" 2 times should answer "200,429"
    And requesting "/things/free" 10 times should always answer 200
    And requesting "/things/costly" 2 times should answer "200,429"
    And requesting "/things/stacked" 3 times should answer "200,200,429"
    And requesting "/plain" 1 times should answer "200" without rate limit headers

  @redis-rate-limit @redis-http
  Scenario: Callers are identified by a custom function or a forwarded address
    Given an HTTP application with rate limited routes
    Then requesting "/things/keyed" with the keys "a,b,a" should answer "200,200,429"
    And requesting "/things/open" with the forwarded addresses "client-a,client-b" should count them separately

  @redis-rate-limit @redis-http
  Scenario: Default windows, skipped paths and disabled headers
    Given an HTTP application with the default window 1 calls per minute, the skipped path "/plain/health" and no headers
    Then requesting "/plain" 2 times should answer "200,429"
    And requesting "/plain/health" 3 times should always answer 200
    And the last response should carry no rate limit headers
