@redis @redis-mock
Feature: Redis Mock Testing
  As a developer
  I want the in-memory Redis mock to behave like the Redis adapter
  So that unit tests can replace the server without changing what they assert
  Mirrors the mock rows of ArchiPy redis_adapter.feature. The shared scenarios use the same Given/When/Then wording as redis_adapter.feature with the mock adapter type and need no Docker. The final scenarios cover mock-only behaviour: the controllable clock, the cluster mode replies, the Nest testing module and the command contract table.
  Differences from ArchiPy: the ArchiNest mock has no RESP protocol switch, so the ZPOPMAX reply shaping scenario does not apply; cluster mode replies come from a single-node mock; the mock stores no data per logical database.

  @redis-keys
  Scenario Outline: Store and retrieve a simple key-value pair
    Given a configured <adapter_type>
    When I store the key "user-id" with value "12345" in <adapter_type>
    Then the store operation should succeed
    When I retrieve the value for key "user-id" from <adapter_type>
    Then the retrieved value should be "12345"

    Examples: Adapter Types
      | adapter_type |
      | mock         |

  @redis-keys
  Scenario Outline: Remove a key
    Given a configured <adapter_type>
    When I store the key "session-token" with value "abcde" in <adapter_type>
    Then the store operation should succeed
    When I remove the key "session-token" from <adapter_type>
    Then the remove operation should delete one key
    When I check if "session-token" exists in <adapter_type>
    Then the key should not exist

    Examples: Adapter Types
      | adapter_type |
      | mock         |

  @redis-lists
  Scenario Outline: Manage a list of items
    Given a configured <adapter_type>
    When I add "apple, banana, orange" to the list "fruits" in <adapter_type>
    Then the list "fruits" should have 3 items
    When I fetch all items from the list "fruits" in <adapter_type>
    Then the list "fruits" should contain "apple, banana, orange"

    Examples: Adapter Types
      | adapter_type |
      | mock         |

  @redis-hashes
  Scenario Outline: Handle a hash structure
    Given a configured <adapter_type>
    When I assign "name" to "Alice" in the hash "profile" in <adapter_type>
    Then the hash assignment should succeed
    When I retrieve the "name" field from the hash "profile" in <adapter_type>
    Then the retrieved field value should be "Alice"

    Examples: Adapter Types
      | adapter_type |
      | mock         |

  @redis-sets
  Scenario Outline: Manage a set of colors
    Given a configured <adapter_type>
    When I add "red, green, blue" to the set "colors" in <adapter_type>
    Then the set "colors" should have 3 members
    When I fetch all members of the set "colors" in <adapter_type>
    Then the set "colors" should contain "red, green, blue"

    Examples: Adapter Types
      | adapter_type |
      | mock         |

  @redis-keys
  Scenario Outline: Store key with expiry and verify TTL
    Given a configured <adapter_type>
    When I store the key "bdd-ttl-key" with value "expires" and expiry 60 seconds in <adapter_type>
    Then the store with expiry should succeed
    When I check the TTL for key "bdd-ttl-key" in <adapter_type>
    Then the TTL should be between 1 and 60
    When I check the PTTL for key "bdd-ttl-key" in <adapter_type>
    Then the PTTL should be positive

    Examples: Adapter Types
      | adapter_type |
      | mock         |

  @redis-keys
  Scenario Outline: Expiry can be changed and removed
    Given a configured <adapter_type>
    When I store the key "bdd-expiry-key" with value "v" in <adapter_type>
    And I set the expiry of key "bdd-expiry-key" to 50 seconds in <adapter_type>
    Then the expiry change should be applied
    When I check the TTL for key "bdd-expiry-key" in <adapter_type>
    Then the TTL should be between 45 and 50
    When I persist the key "bdd-expiry-key" in <adapter_type>
    Then the expiry change should be applied
    When I check the TTL for key "bdd-expiry-key" in <adapter_type>
    Then the TTL should be -1
    When I set the expiry of key "bdd-absent-key" to 5 seconds in <adapter_type>
    Then the expiry change should not be applied

    Examples: Adapter Types
      | adapter_type |
      | mock         |

  @redis-keys
  Scenario Outline: Conditional set options
    Given a configured <adapter_type>
    When I store the key "bdd-cond" with value "1" only if absent in <adapter_type>
    Then the store operation should succeed
    When I store the key "bdd-cond" with value "2" only if absent in <adapter_type>
    Then the store operation should be refused
    When I store the key "bdd-cond-other" with value "x" only if present in <adapter_type>
    Then the store operation should be refused
    When I retrieve the value for key "bdd-cond" from <adapter_type>
    Then the retrieved value should be "1"

    Examples: Adapter Types
      | adapter_type |
      | mock         |

  @redis-keys
  Scenario Outline: GetSet returns old value
    Given a configured <adapter_type>
    When I store the key "bdd-gs-key" with value "old" in <adapter_type>
    And I getset key "bdd-gs-key" to value "new" in <adapter_type>
    Then the getset old value should be "old"
    When I retrieve the value for key "bdd-gs-key" from <adapter_type>
    Then the retrieved value should be "new"

    Examples: Adapter Types
      | adapter_type |
      | mock         |

  @redis-keys
  Scenario Outline: GetDel returns value and removes key
    Given a configured <adapter_type>
    When I store the key "bdd-gd-key" with value "gone" in <adapter_type>
    And I getdel key "bdd-gd-key" in <adapter_type>
    Then the getdel value should be "gone"
    When I check if "bdd-gd-key" exists in <adapter_type>
    Then the key should not exist

    Examples: Adapter Types
      | adapter_type |
      | mock         |

  @redis-keys
  Scenario Outline: Append extends string value
    Given a configured <adapter_type>
    When I store the key "bdd-app-key" with value "hello" in <adapter_type>
    And I append " world" to key "bdd-app-key" in <adapter_type>
    Then the append length should be 11
    When I retrieve the value for key "bdd-app-key" from <adapter_type>
    Then the retrieved value should be "hello world"

    Examples: Adapter Types
      | adapter_type |
      | mock         |

  @redis-keys
  Scenario Outline: Report key type
    Given a configured <adapter_type>
    When I create a <redis_type> key "bdd-<redis_type>-key" in <adapter_type>
    And I check the type of key "bdd-<redis_type>-key" in <adapter_type>
    Then the key type should be "<redis_type>"

    Examples: Key types
      | adapter_type | redis_type |
      | mock         | string     |
      | mock         | list       |
      | mock         | hash       |
      | mock         | set        |
      | mock         | zset       |

  @redis-keys
  Scenario Outline: Increment and decrement counter
    Given a configured <adapter_type>
    When I increment key "bdd-counter" by 5 in <adapter_type>
    Then the counter value should be 5
    When I increment key "bdd-counter" by -2 in <adapter_type>
    Then the counter value should be 3
    When I decrement key "bdd-counter" by 1 in <adapter_type>
    Then the counter value should be 2
    When I increment key "bdd-float" by the fraction 1.5 in <adapter_type>
    And I increment key "bdd-float" by the fraction 0.25 in <adapter_type>
    Then the counter value should be 1.75

    Examples: Adapter Types
      | adapter_type |
      | mock         |

  @redis-keys
  Scenario Outline: Mset and mget multiple keys
    Given a configured <adapter_type>
    When I mset "{bdd-m}:1" to "val1" and "{bdd-m}:2" to "val2" in <adapter_type>
    And I mget keys "{bdd-m}:1" and "{bdd-m}:2" from <adapter_type>
    Then the mget values should be "val1,val2"

    Examples: Adapter Types
      | adapter_type |
      | mock         |

  @redis-keys
  Scenario Outline: Find keys by pattern and scan
    Given a configured <adapter_type>
    When I mset "{bdd-scan}:1" to "a" and "{bdd-scan}:2" to "b" in <adapter_type>
    And I find keys matching "{bdd-scan}:*" in <adapter_type>
    Then the found keys should include "{bdd-scan}:1" and "{bdd-scan}:2"
    When I scan keys matching "{bdd-scan}:*" in <adapter_type>
    Then the scanned keys should include "{bdd-scan}:1" and "{bdd-scan}:2"

    Examples: Adapter Types
      | adapter_type |
      | mock         |

  @redis-keys
  Scenario Outline: Scan keys page by page and by type
    Given a configured <adapter_type>
    When I store 25 numbered keys with the prefix "bdd-page" in <adapter_type>
    And I scan keys matching "bdd-page:*" page by page with a count of 10 in <adapter_type>
    Then the scanned keys should number 25
    When I iterate keys matching "bdd-page:*" with a count of 7 in <adapter_type>
    Then the scanned keys should number 25
    When I create a list key "bdd-page-list" in <adapter_type>
    And I iterate keys of type "list" in <adapter_type>
    Then the scanned keys should be exactly "bdd-page-list"

    Examples: Adapter Types
      | adapter_type |
      | mock         |

  @redis-keys
  Scenario Outline: Deleting keys while scanning still visits every key
    Given a configured <adapter_type>
    When I store 60 numbered keys with the prefix "bdd-del" in <adapter_type>
    And I delete every key matching "bdd-del:*" while iterating in <adapter_type>
    Then the scanned keys should number 60
    And no key should match "bdd-del:*" in <adapter_type>

    Examples: Adapter Types
      | adapter_type |
      | mock         |

  @redis-keys
  Scenario Outline: Count and delete several keys
    Given a configured <adapter_type>
    When I mset "{bdd-hot-keys}:1" to "a" and "{bdd-hot-keys}:2" to "b" in <adapter_type>
    And I count the existing keys "{bdd-hot-keys}:1" and "{bdd-hot-keys}:2" in <adapter_type>
    Then the existing key count should be 2
    When I delete the keys "{bdd-hot-keys}:1" and "{bdd-hot-keys}:2" in <adapter_type>
    Then the deleted key count should be 2
    When I count the existing keys "{bdd-hot-keys}:1" and "{bdd-hot-keys}:2" in <adapter_type>
    Then the existing key count should be 0

    Examples: Adapter Types
      | adapter_type |
      | mock         |

  @redis-keys
  Scenario Outline: Compare and act on a key value
    Given a configured <adapter_type>
    When I store the key "bdd-lease" with value "token-a" and expiry 1 seconds in <adapter_type>
    And I delete the key "bdd-lease" only if it equals "token-b" in <adapter_type>
    Then the conditional key change should not be applied
    When I extend the key "bdd-lease" to 60000 milliseconds only if it equals "token-a" in <adapter_type>
    Then the conditional key change should be applied
    When I delete the key "bdd-lease" only if it equals "token-a" in <adapter_type>
    Then the conditional key change should be applied
    When I check if "bdd-lease" exists in <adapter_type>
    Then the key should not exist

    Examples: Adapter Types
      | adapter_type |
      | mock         |

  @redis-lists
  Scenario Outline: Lpush and lpop preserve order
    Given a configured <adapter_type>
    When I lpush "first, second" to list "bdd-mylist" in <adapter_type>
    Then the list "bdd-mylist" should have 2 items
    When I lpop from list "bdd-mylist" in <adapter_type>
    Then the popped value should be "second"

    Examples: Adapter Types
      | adapter_type |
      | mock         |

  @redis-lists
  Scenario Outline: Rpop and lrem modify list
    Given a configured <adapter_type>
    When I add "a, b, a, c" to the list "bdd-rlist" in <adapter_type>
    When I rpop from list "bdd-rlist" in <adapter_type>
    Then the popped value should be "c"
    When I lrem 1 "a" from list "bdd-rlist" in <adapter_type>
    Then the list "bdd-rlist" should have 2 items
    When I lset index 0 to "x" in list "bdd-rlist" in <adapter_type>
    And I fetch all items from the list "bdd-rlist" in <adapter_type>
    Then the list "bdd-rlist" should contain "x, a"

    Examples: Adapter Types
      | adapter_type |
      | mock         |

  @redis-lists
  Scenario Outline: Pop several list items and drop an emptied list
    Given a configured <adapter_type>
    When I add "a, b, c, d, e" to the list "bdd-multi" in <adapter_type>
    And I lpop 2 items from list "bdd-multi" in <adapter_type>
    Then the popped values should be "a, b"
    When I rpop 5 items from list "bdd-multi" in <adapter_type>
    Then the popped values should be "e, d, c"
    When I check if "bdd-multi" exists in <adapter_type>
    Then the key should not exist
    When I lpop from list "bdd-multi" in <adapter_type>
    Then there should be no popped value
    When I lset index 9 to "x" in list "bdd-multi" in <adapter_type>
    Then the operation should fail with CacheError

    Examples: Adapter Types
      | adapter_type |
      | mock         |

  @redis-sets
  Scenario Outline: Set membership and removal
    Given a configured <adapter_type>
    When I add "alpha, beta" to the set "bdd-myset" in <adapter_type>
    When I check if "alpha" is a member of set "bdd-myset" in <adapter_type>
    Then the set membership should be true
    When I check if "gamma" is a member of set "bdd-myset" in <adapter_type>
    Then the set membership should be false
    When I remove "alpha" from set "bdd-myset" in <adapter_type>
    Then the set "bdd-myset" should have 1 members
    When I spop from set "bdd-myset" in <adapter_type>
    Then the set "bdd-myset" should have 0 members

    Examples: Adapter Types
      | adapter_type |
      | mock         |

  @redis-sets
  Scenario Outline: Set union across hash-tagged sets
    Given a configured <adapter_type>
    When I add "a, b" to the set "{bdd-su}:1" in <adapter_type>
    And I add "b, c" to the set "{bdd-su}:2" in <adapter_type>
    When I union sets "{bdd-su}:1" and "{bdd-su}:2" in <adapter_type>
    Then the set union should contain "a, b, c"

    Examples: Adapter Types
      | adapter_type |
      | mock         |

  @redis-sets
  Scenario Outline: Scan and pop set members
    Given a configured <adapter_type>
    When I add "apple, apricot, banana, cherry" to the set "bdd-hot-set" in <adapter_type>
    And I scan the set "bdd-hot-set" for members matching "ap*" in <adapter_type>
    Then the set scan should return "apple, apricot"
    When I iterate the set "bdd-hot-set" for members matching "*an*" in <adapter_type>
    Then the set scan should return "banana"
    When I pop 2 members from the set "bdd-hot-set" in <adapter_type>
    Then the popped member count should be 2
    And the set "bdd-hot-set" should have 2 members

    Examples: Adapter Types
      | adapter_type |
      | mock         |

  @redis-sorted-sets
  Scenario Outline: Manage sorted set members
    Given a configured <adapter_type>
    When I zadd members "alice=10,bob=20" to sorted set "bdd-leaderboard" in <adapter_type>
    Then the sorted set "bdd-leaderboard" should have 2 members
    When I get zscore of "alice" in sorted set "bdd-leaderboard" in <adapter_type>
    Then the zscore should be 10.0
    When I get zrank of "bob" in sorted set "bdd-leaderboard" in <adapter_type>
    Then the zrank should be 1
    When I zrange sorted set "bdd-leaderboard" from 0 to -1 in <adapter_type>
    Then the zrange members should be "alice, bob"
    When I zrevrange sorted set "bdd-leaderboard" from 0 to -1 in <adapter_type>
    Then the zrange members should be "bob, alice"
    When I zrangebyscore sorted set "bdd-leaderboard" from 10 to 20 in <adapter_type>
    Then the zrange members should be "alice, bob"
    When I zcount sorted set "bdd-leaderboard" from 10 to 15 in <adapter_type>
    Then the zcount should be 1
    When I zincrby 5 "alice" in sorted set "bdd-leaderboard" in <adapter_type>
    Then the zscore should be 15.0
    When I zrem "bob" from sorted set "bdd-leaderboard" in <adapter_type>
    Then the sorted set "bdd-leaderboard" should have 1 members
    When I zpopmax from sorted set "bdd-leaderboard" in <adapter_type>
    Then the zpop result should be "alice"

    Examples: Adapter Types
      | adapter_type |
      | mock         |

  @redis-sorted-sets
  Scenario Outline: Sorted set add options and score ranges
    Given a configured <adapter_type>
    When I zadd members "a=1,b=2,c=3,d=4" to sorted set "bdd-zopts" in <adapter_type>
    And I zadd members "a=10,e=5" to sorted set "bdd-zopts" with the option "nx" in <adapter_type>
    Then the zadd added count should be 1
    When I get zscore of "a" in sorted set "bdd-zopts" in <adapter_type>
    Then the zscore should be 1.0
    When I zadd members "a=11" to sorted set "bdd-zopts" with the option "xx" in <adapter_type>
    And I get zscore of "a" in sorted set "bdd-zopts" in <adapter_type>
    Then the zscore should be 11.0
    When I zadd members "a=5" to sorted set "bdd-zopts" with the option "gt" in <adapter_type>
    And I get zscore of "a" in sorted set "bdd-zopts" in <adapter_type>
    Then the zscore should be 11.0
    When I zadd members "a=5" to sorted set "bdd-zopts" with the option "lt" in <adapter_type>
    And I get zscore of "a" in sorted set "bdd-zopts" in <adapter_type>
    Then the zscore should be 5.0
    When I zrangebyscore sorted set "bdd-zopts" from "-inf" to "(3" in <adapter_type>
    Then the zrange members should be "b"
    When I zrange sorted set "bdd-zopts" with scores from 0 to 1 in <adapter_type>
    Then the zrange scored members should be "b=2,c=3"
    When I zpopmin 2 from sorted set "bdd-zopts" in <adapter_type>
    Then the zpop result should be "b, c"

    Examples: Adapter Types
      | adapter_type |
      | mock         |

  @redis-sorted-sets
  Scenario Outline: Combine sorted sets with an aggregator
    Given a configured <adapter_type>
    When I zadd members "a=1,b=2,c=3,d=4" to sorted set "{bdd-zc}:1" in <adapter_type>
    And I zadd members "b=10,c=20,x=1" to sorted set "{bdd-zc}:2" in <adapter_type>
    And I zunion "{bdd-zc}:1" and "{bdd-zc}:2" with aggregate "MAX" in <adapter_type>
    Then the zrange scored members should be "a=1,x=1,d=4,b=10,c=20"
    When I zinter "{bdd-zc}:1" and "{bdd-zc}:2" with aggregate "SUM" in <adapter_type>
    Then the zrange scored members should be "b=12,c=23"

    Examples: Adapter Types
      | adapter_type |
      | mock         |

  @redis-hashes
  Scenario Outline: Hash field operations
    Given a configured <adapter_type>
    When I hset mapping "name=Alice,email=alice@test.com" in hash "bdd-user" in <adapter_type>
    Then the hash "bdd-user" should have 2 fields
    When I check if field "name" exists in hash "bdd-user" in <adapter_type>
    Then the hash field exists should be true
    When I hmget fields "name,email" from hash "bdd-user" in <adapter_type>
    Then the hmget values should be "Alice,alice@test.com"
    When I fetch all fields from hash "bdd-user" in <adapter_type>
    Then the hash keys should be "email, name"
    And the hash values should be "alice@test.com, Alice"
    When I delete field "email" from hash "bdd-user" in <adapter_type>
    Then the hash "bdd-user" should have 1 fields

    Examples: Adapter Types
      | adapter_type |
      | mock         |

  @redis-hashes
  Scenario Outline: Read a whole hash and list its values
    Given a configured <adapter_type>
    When I hset mapping "name=Alice,city=Paris" in hash "bdd-hot-hash" in <adapter_type>
    And I read the whole hash "bdd-hot-hash" in <adapter_type>
    Then the whole hash should be "name=Alice,city=Paris"
    When I list the values of hash "bdd-hot-hash" in <adapter_type>
    Then the hash value list should be "Alice, Paris"
    When I read the whole hash "bdd-hot-missing" in <adapter_type>
    Then the whole hash should be empty
    When I increment the field "visits" of hash "bdd-hot-hash" by 4 in <adapter_type>
    Then the hash increment result should be 4

    Examples: Adapter Types
      | adapter_type |
      | mock         |

  @redis-pubsub
  Scenario Outline: Publish message to channel
    Given a configured <adapter_type>
    When I publish "hello" to channel "bdd-test-channel" in <adapter_type>
    Then the publish count should be at least 0

    Examples: Adapter Types
      | adapter_type |
      | mock         |

  @redis-pubsub
  Scenario Outline: Subscribe and receive published message
    Given a configured <adapter_type>
    When I subscribe to channel "bdd-pubsub-<adapter_type>-channel" in <adapter_type>
    And I publish "greeting" to channel "bdd-pubsub-<adapter_type>-channel" in <adapter_type>
    Then the subscribed message should be "greeting"

    Examples: Adapter Types
      | adapter_type |
      | mock         |

  @redis-pubsub
  Scenario Outline: Pattern subscribers receive the matching channel and pattern
    Given a configured <adapter_type>
    When I subscribe to the pattern "bdd-news-*" in <adapter_type>
    And I publish "extra" to channel "bdd-news-sport" in <adapter_type>
    Then the subscribed message should be "bdd-news-*|bdd-news-sport:extra"
    When I unsubscribe in <adapter_type>
    And I publish "late" to channel "bdd-news-sport" in <adapter_type>
    Then no further message should arrive

    Examples: Adapter Types
      | adapter_type |
      | mock         |

  @redis-pipeline
  Scenario Outline: Pipeline executes commands atomically
    Given a configured <adapter_type>
    When I run pipeline setting "{<pipe_tag>}:k" to "v" and incrementing "{<pipe_tag>}:cnt" by 1 in <adapter_type>
    Then the pipeline results should be "True, 1, v"
    When I retrieve the value for key "{<pipe_tag>}:k" from <adapter_type>
    Then the retrieved value should be "v"

    Examples: Pipeline keys
      | adapter_type | pipe_tag     |
      | mock         | bdd-p-mock   |

  @redis-pipeline
  Scenario Outline: Pipelines queue every command family and report failures
    Given a configured <adapter_type>
    When I run a pipeline across every resource in <adapter_type>
    Then the mixed pipeline results should be "true,v,3,1,1,2,1,2,1,true"
    When I run a pipeline without a transaction in <adapter_type>
    Then the plain pipeline results should be "1,0,0,0"
    When I run a pipeline that increments the non-numeric key "bdd-pipe-err" in <adapter_type>
    Then the operation should fail with CacheError

    Examples: Adapter Types
      | adapter_type |
      | mock         |

  @redis-keys
  Scenario Outline: INCREX respects upper bound for rate limiting
    Given a configured <adapter_type>
    When I increx key "bdd-rl" by 1 with upper bound 3 and expiry 60 seconds in <adapter_type>
    Then the increx counter should be 1
    And the increx applied increment should be 1
    When I increx key "bdd-rl" by 1 with upper bound 3 and expiry 60 seconds in <adapter_type>
    Then the increx counter should be 2
    When I increx key "bdd-rl" by 1 with upper bound 3 and expiry 60 seconds in <adapter_type>
    Then the increx counter should be 3
    When I increx key "bdd-rl" by 1 with upper bound 3 and expiry 60 seconds in <adapter_type>
    Then the increx counter should be 3
    And the increx applied increment should be 0

    Examples: Adapter Types
      | adapter_type |
      | mock         |

  @redis-keys
  Scenario Outline: INCREX saturates, floats and rejects conflicting options
    Given a configured <adapter_type>
    When I store the key "bdd-sat" with value "9" in <adapter_type>
    And I increx key "bdd-sat" by 5 with upper bound 10 saturating in <adapter_type>
    Then the increx counter should be 10
    And the increx applied increment should be 1
    When I increx key "bdd-sat" by -50 with lower bound 0 saturating in <adapter_type>
    Then the increx counter should be 0
    And the increx applied increment should be -10
    When I increx key "bdd-never" by 5 with upper bound 0 in <adapter_type>
    Then the increx applied increment should be 0
    When I check if "bdd-never" exists in <adapter_type>
    Then the key should not exist
    When I increx key "bdd-float" by the fraction 0.5 in <adapter_type>
    Then the increx counter should be 0.5
    When I increx key "bdd-bad" with both an integer and a fractional step in <adapter_type>
    Then the operation should fail with TypeError
    When I increx key "bdd-bad" with both expiry options in <adapter_type>
    Then the operation should fail with TypeError

    Examples: Adapter Types
      | adapter_type |
      | mock         |

  @redis-connection
  Scenario Outline: Ping the server
    Given a configured <adapter_type>
    When I ping the server in <adapter_type>
    Then the ping should succeed

    Examples: Adapter Types
      | adapter_type |
      | mock         |

  @redis-connection
  Scenario Outline: Read and write server configuration and flush the database
    Given a configured <adapter_type>
    When I set the config "maxmemory-policy" to "noeviction" in <adapter_type>
    Then the config read of "maxmemory-policy" should be "noeviction" in <adapter_type>
    When I store the key "bdd-flush" with value "1" in <adapter_type>
    And I flush the database in <adapter_type>
    And I check if "bdd-flush" exists in <adapter_type>
    Then the key should not exist

    Examples: Adapter Types
      | adapter_type |
      | mock         |

  @redis-errors
  Scenario Outline: Server errors surface as CacheError
    Given a configured <adapter_type>
    When I increment the non-numeric key "{bdd-err}:k" in <adapter_type>
    Then the operation should fail with CacheError
    When I read the string key "{bdd-err}:k" as a hash in <adapter_type>
    Then the operation should fail with CacheWrongTypeError
    And the error code should be "CACHE_WRONG_TYPE"

    Examples: Adapter Types
      | adapter_type |
      | mock         |

  @redis-mock
  Scenario: The mock expires keys when its clock advances
    Given a configured mock
    When I store the key "bdd-clock" with value "v" and expiry 60 seconds in mock
    And I advance the mock clock by 30 seconds
    Then the key "bdd-clock" should still exist in the mock
    When I advance the mock clock by 31 seconds
    Then the key "bdd-clock" should be gone from the mock
    And the mock should hold 0 keys

  @redis-mock
  Scenario: The mock reports its size and flushes everything
    Given a configured mock
    When I mset "a" to "1" and "b" to "2" in mock
    Then the mock should hold 2 keys
    When I flush the database in mock
    Then the mock should hold 0 keys

  @redis-mock @redis-cluster
  Scenario: The mock cluster uses the real CRC16 key slot
    Given a configured mock in cluster mode
    When I ask the mock cluster for the key slot of "foo"
    Then the mock cluster answer should be 12182
    When I mset "{bdd-slot}:1" to "a" and "{bdd-slot}:2" to "b" in mock
    And I ask the mock cluster to count the keys in the slot of "{bdd-slot}:1"
    Then the mock cluster answer should be 2
    When I ask the mock cluster for the keys in the slot of "{bdd-slot}:1"
    Then the mock cluster keys should be "{bdd-slot}:1, {bdd-slot}:2"

  @redis-mock @redis-cluster
  Scenario: The mock exposes cluster topology only in cluster mode
    Given a configured mock in cluster mode
    When I read the mock cluster topology
    Then the mock cluster state should be "ok" with 1 node covering slots 0 to 16383
    Given a configured mock
    When I query every cluster operation in mock
    Then the cluster operations should report no cluster data

  @redis-mock
  Scenario: The mock follows the server error contract
    Given a configured mock
    When I increment the non-numeric key "bdd-err" in mock
    Then the operation should fail with CacheError
    When I read the string key "bdd-err" as a hash in mock
    Then the operation should fail with CacheWrongTypeError
    And the error code should be "CACHE_WRONG_TYPE"
    When I increx key "bdd-bad" with both an integer and a fractional step in mock
    Then the operation should fail with TypeError

  @redis-mock
  Scenario: The mock health check reports its mode
    Given a configured mock
    When I run the health check named "cache" in mock
    Then the health check "cache" should be "up"
    And the mock health check should report the mode "STANDALONE"

  @redis-mock
  Scenario: Closing the mock drops its subscribers
    Given a configured mock
    When I subscribe to channel "bdd-closing" in mock
    And I close the mock
    And I publish "late" to channel "bdd-closing" in mock
    Then the publish count should be at least 0
    And no message should have been delivered

  @redis-mock @redis-module
  Scenario: The Nest testing module provides the mock behind every port
    Given a Nest application importing RedisModule for testing
    Then the testing application should provide the mock through the Redis port and the resource ports
    When the testing application caches a value and takes a lock and consumes a rate limit
    Then the cache, the lock and the rate limiter should work against the mock

  @redis-mock
  Scenario: The mock replies like the documented command contract
    Given a configured mock
    When I execute these mock commands in order
      | command                              | reply                      |
      | strings.set k v                      | true                       |
      | strings.get k                        | "v"                        |
      | strings.get missing                  | null                       |
      | strings.incrBy c 5                   | 5                          |
      | strings.mget k missing               | ["v",null]                 |
      | lists.rpush l a b c                  | 3                          |
      | lists.lrange l 0 -1                  | ["a","b","c"]              |
      | lists.lpop l 2                       | ["a","b"]                  |
      | sets.sadd s a b a                    | 2                          |
      | sets.sismember s a                   | true                       |
      | hashes.hset h f v                    | 1                          |
      | hashes.hgetall h                     | {"f":"v"}                  |
      | sortedSets.zadd z a=1,b=2            | 2                          |
      | sortedSets.zrange z 0 -1             | ["a","b"]                  |
      | sortedSets.zscore z b                | 2                          |
      | keys.type z                          | "zset"                     |
      | keys.delete k c                      | 2                          |
      | keys.exists k c                      | 0                          |

  @redis-mock
  Scenario Outline: The mock supports <resource> commands with the contract reply
    Given a configured mock
    When I execute the mock command "<command>"
    Then the mock reply should be "<reply>"

    Examples: Commands
      | resource    | command                       | reply |
      | strings     | strings.append k abc          | 3     |
      | strings     | strings.decrBy n 2            | -2    |
      | lists       | lists.llen nothing            | 0     |
      | sets        | sets.scard nothing            | 0     |
      | hashes      | hashes.hlen nothing           | 0     |
      | sorted sets | sortedSets.zcard nothing      | 0     |
      | keys        | keys.ttl nothing              | -2    |
      | pubsub      | pubsub.publish nobody hello   | 0     |
