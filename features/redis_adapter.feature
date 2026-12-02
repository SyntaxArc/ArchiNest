@redis @needs-redis @needs-redis-cluster
Feature: Redis Testing
  As a developer
  I want to test Redis operations against a real container
  So that I can ensure compatibility and reliability of the Redis adapter
  Mirrors ArchiPy redis_adapter.feature for the capabilities the ArchiNest RedisAdapter has. ArchiNest is asynchronous only, so the sync and async twins of each ArchiPy scenario collapse into one scenario and the "sync" wording is dropped. The mock rows live in redis_mock.feature and the cache, lock and rate limit scenarios in redis_cache_lock_rate_limit.feature.
  The cluster adapter type runs against a six node cluster (3 primaries, 3 replicas) started from the redis-cluster container on host networking, as ArchiPy does, selected by the needs-redis-cluster tag.
  Differences from ArchiPy: errors are CacheError subclasses on ioredis instead of redis-py errors, and there is no sentinel container.
  Not applicable to ArchiNest, because the adapter lacks the functionality: array commands (store and retrieve, ring buffer); ZUNION and ZINTER COUNT aggregators; hash subkey keyspace notifications; every search, vector, hybrid, alias, aggregation and reducer scenario (RediSearch); stream reads; list batch moves and set combination counts; set member expiration; sorted set member moves; bit positions, key flags, client records and sketch widths; client side caching; node backup; sharded pub/sub; cluster slot migration notifications and custom topology refresh settings; the RESP protocol switch of the mock; bytes keys, fields and members; TCP keepalive and health check interval settings; TLS warnings in the config; the sentinel discovery close; RESP2 negotiation without HELLO; the OpenTelemetry span scenarios of redis_adapter_apm.feature, because the adapter emits no spans; and the sync and async twins, because ArchiNest has one asynchronous API.

  @redis-keys
  Scenario Outline: Store and retrieve a simple key-value pair
    Given a configured <adapter_type>
    When I store the key "user-id" with value "12345" in <adapter_type>
    Then the store operation should succeed
    When I retrieve the value for key "user-id" from <adapter_type>
    Then the retrieved value should be "12345"

    Examples: Adapter Types
      | adapter_type |
      | container    |
      | cluster      |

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
      | container    |
      | cluster      |

  @redis-lists
  Scenario Outline: Manage a list of items
    Given a configured <adapter_type>
    When I add "apple, banana, orange" to the list "fruits" in <adapter_type>
    Then the list "fruits" should have 3 items
    When I fetch all items from the list "fruits" in <adapter_type>
    Then the list "fruits" should contain "apple, banana, orange"

    Examples: Adapter Types
      | adapter_type |
      | container    |
      | cluster      |

  @redis-hashes
  Scenario Outline: Handle a hash structure
    Given a configured <adapter_type>
    When I assign "name" to "Alice" in the hash "profile" in <adapter_type>
    Then the hash assignment should succeed
    When I retrieve the "name" field from the hash "profile" in <adapter_type>
    Then the retrieved field value should be "Alice"

    Examples: Adapter Types
      | adapter_type |
      | container    |
      | cluster      |

  @redis-sets
  Scenario Outline: Manage a set of colors
    Given a configured <adapter_type>
    When I add "red, green, blue" to the set "colors" in <adapter_type>
    Then the set "colors" should have 3 members
    When I fetch all members of the set "colors" in <adapter_type>
    Then the set "colors" should contain "red, green, blue"

    Examples: Adapter Types
      | adapter_type |
      | container    |
      | cluster      |

  @redis-cluster
  Scenario Outline: Cluster mock exposes cluster operations without a real cluster
    Given a configured <adapter_type>
    When I query every cluster operation in <adapter_type>
    Then the cluster operations should report no cluster data

    Examples: Adapter Types
      | adapter_type |
      | container    |

  @redis-cluster
  Scenario: The key slot is the real CRC16 key slot
    Then the key slot of "foo" should be 12182
    And the key slot of "123456789" should be 12739
    And the key slot of "" should be 0

  @redis-cluster
  Scenario Outline: Hash-tagged keys share slot on cluster
    Then the key slot of "<first>" should equal the key slot of "<second>"

    Examples: Hash tags
      | first         | second       |
      | {user}:1      | {user}:2     |
      | {order}:99    | x{order}y    |
      | a{tag}b{tag2} | c{tag}d      |

  @redis-cluster
  Scenario Outline: Slot lookup in valid range on cluster
    Then the key slot of "<key>" should be in the valid range

    Examples: Keys
      | key                    |
      | plain                  |
      | {tag}:value            |
      | ключ                   |
      | a-rather-long-key-name |

  @redis-cluster
  Scenario: Cluster reports healthy state
    Given a configured cluster
    When I query cluster info from the adapter
    Then cluster state should be ok

  @redis-keys @redis-cluster
  Scenario Outline: Hash-tagged keys round-trip on cluster
    Given a configured cluster
    When I store the key "<key>" with value "<value>" in cluster
    And I retrieve the value for key "<key>" from cluster
    Then the retrieved value should be "<value>"

    Examples: Hash-tagged keys
      | key        | value   |
      | {user}:1   | alice   |
      | {order}:99 | shipped |

  @redis-cluster
  Scenario Outline: Slot lookup in valid range on cluster
    Given a configured cluster
    When I get the cluster slot for key "<key>"
    Then the slot should be between 0 and 16383

    Examples: Keys
      | key      |
      | {user}:1 |
      | order:99 |

  @redis-cluster
  Scenario: Cluster topology has 3 masters and 3 replicas
    Given a configured cluster
    When I query cluster nodes from the adapter
    Then cluster should have 3 masters and 3 replicas

  @redis-cluster
  Scenario Outline: Hash-tagged keys share the cluster slot
    Given a configured cluster
    When I get the cluster slots for keys "<key1>" and "<key2>"
    Then both keys should share the same slot

    Examples: Hash-tagged key pairs
      | key1      | key2      |
      | {user}:1  | {user}:2  |
      | {order}:1 | {order}:2 |

  @redis-cluster
  Scenario Outline: Slot key inspection on cluster
    Given a configured cluster
    When I store the key "<key>" with value "<value>" in cluster
    And I inspect keys in the cluster slot for key "<key>"
    Then the cluster slot should contain at least 1 key
    And the cluster slot should include key "<key>"

    Examples: Keys
      | key        | value   |
      | {user}:1   | alice   |
      | {order}:99 | shipped |

  @redis-cluster @redis-routing
  Scenario Outline: Route multi-key commands across cluster primaries
    Given a configured <adapter_type>
    When I read and delete keys spanning two Redis shards
    Then both shards contribute to the Redis command replies

    Examples: Adapter Types
      | adapter_type |
      | cluster      |

  @redis-connection @redis-reconnect
  Scenario: Replace a server-closed connection
    Given a configured container
    When I replace the connection of the adapter by closing every client on the server
    Then the adapter reconnects and reads the stored value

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
      | container    |
      | cluster      |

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
      | container    |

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
      | container    |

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
      | container    |
      | cluster      |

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
      | container    |
      | cluster      |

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
      | container    |
      | cluster      |

  @redis-keys
  Scenario Outline: Report key type
    Given a configured <adapter_type>
    When I create a <redis_type> key "bdd-<redis_type>-key" in <adapter_type>
    And I check the type of key "bdd-<redis_type>-key" in <adapter_type>
    Then the key type should be "<redis_type>"

    Examples: Key types
      | adapter_type | redis_type |
      | container    | string     |
      | container    | list       |
      | container    | hash       |
      | container    | set        |
      | container    | zset       |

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
      | container    |
      | cluster      |

  @redis-keys
  Scenario Outline: Mset and mget multiple keys
    Given a configured <adapter_type>
    When I mset "{bdd-m}:1" to "val1" and "{bdd-m}:2" to "val2" in <adapter_type>
    And I mget keys "{bdd-m}:1" and "{bdd-m}:2" from <adapter_type>
    Then the mget values should be "val1,val2"

    Examples: Adapter Types
      | adapter_type |
      | container    |
      | cluster      |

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
      | container    |
      | cluster      |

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
      | container    |

  @redis-keys
  Scenario Outline: Deleting keys while scanning still visits every key
    Given a configured <adapter_type>
    When I store 60 numbered keys with the prefix "bdd-del" in <adapter_type>
    And I delete every key matching "bdd-del:*" while iterating in <adapter_type>
    Then the scanned keys should number 60
    And no key should match "bdd-del:*" in <adapter_type>

    Examples: Adapter Types
      | adapter_type |
      | container    |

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
      | container    |
      | cluster      |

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
      | container    |

  @redis-lists
  Scenario Outline: Lpush and lpop preserve order
    Given a configured <adapter_type>
    When I lpush "first, second" to list "bdd-mylist" in <adapter_type>
    Then the list "bdd-mylist" should have 2 items
    When I lpop from list "bdd-mylist" in <adapter_type>
    Then the popped value should be "second"

    Examples: Adapter Types
      | adapter_type |
      | container    |
      | cluster      |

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
      | container    |
      | cluster      |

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
      | container    |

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
      | container    |
      | cluster      |

  @redis-sets
  Scenario Outline: Set union across hash-tagged sets
    Given a configured <adapter_type>
    When I add "a, b" to the set "{bdd-su}:1" in <adapter_type>
    And I add "b, c" to the set "{bdd-su}:2" in <adapter_type>
    When I union sets "{bdd-su}:1" and "{bdd-su}:2" in <adapter_type>
    Then the set union should contain "a, b, c"

    Examples: Adapter Types
      | adapter_type |
      | container    |
      | cluster      |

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
      | container    |
      | cluster      |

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
      | container    |
      | cluster      |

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
      | container    |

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
      | container    |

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
      | container    |
      | cluster      |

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
      | container    |
      | cluster      |

  @redis-pubsub
  Scenario Outline: Publish message to channel
    Given a configured <adapter_type>
    When I publish "hello" to channel "bdd-test-channel" in <adapter_type>
    Then the publish count should be at least 0

    Examples: Adapter Types
      | adapter_type |
      | container    |
      | cluster      |

  @redis-pubsub
  Scenario Outline: Subscribe and receive published message
    Given a configured <adapter_type>
    When I subscribe to channel "bdd-pubsub-<adapter_type>-channel" in <adapter_type>
    And I publish "greeting" to channel "bdd-pubsub-<adapter_type>-channel" in <adapter_type>
    Then the subscribed message should be "greeting"

    Examples: Adapter Types
      | adapter_type |
      | container    |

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
      | container    |

  @redis-pipeline
  Scenario Outline: Pipeline executes commands atomically
    Given a configured <adapter_type>
    When I run pipeline setting "{<pipe_tag>}:k" to "v" and incrementing "{<pipe_tag>}:cnt" by 1 in <adapter_type>
    Then the pipeline results should be "True, 1, v"
    When I retrieve the value for key "{<pipe_tag>}:k" from <adapter_type>
    Then the retrieved value should be "v"

    Examples: Pipeline keys
      | adapter_type | pipe_tag     |
      | container    | bdd-p-cont   |
      | cluster      | bdd-p-clus   |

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
      | container    |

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
      | container    |
      | cluster      |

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
      | container    |

  @redis-connection
  Scenario Outline: Ping the server
    Given a configured <adapter_type>
    When I ping the server in <adapter_type>
    Then the ping should succeed

    Examples: Adapter Types
      | adapter_type |
      | container    |
      | cluster      |

  @redis-connection
  Scenario Outline: Health check reports the server state
    Given a configured <adapter_type>
    When I run the health check named "cache" in <adapter_type>
    Then the health check "cache" should be "up"
    When I run the health check against an unreachable Redis server
    Then the health check "redis" should be "down"

    Examples: Adapter Types
      | adapter_type |
      | container    |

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
      | container    |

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
      | container    |
      | cluster      |

  @redis-connection @redis-errors
  Scenario: Connection failures surface as CacheError
    When I read a key from an unreachable Redis server
    Then the operation should fail with CacheUnavailableError
    And the error code should be "CACHE_UNAVAILABLE"

  @redis-connection
  Scenario Outline: Closing the adapter releases its client
    Given a configured <adapter_type>
    When I close the <adapter_type> adapter directly
    Then the client connection should be closed

    Examples: Adapter Types
      | adapter_type |
      | container    |

  @redis-connection
  Scenario Outline: Protocol, client name and retry settings reach the client
    Given a configured <adapter_type>
    When I connect with protocol 2 and the client name "bdd-resp2" and 3 retry attempts
    Then the server should report the client name "bdd-resp2"
    And the client should use protocol 2 and at most 3 retries per request
    And a value stored through that connection should be readable

    Examples: Adapter Types
      | adapter_type |
      | container    |

  @redis-connection @redis-acl
  Scenario: A Redis ACL user can connect with its username
    Given a configured container
    When I create the ACL user "acl-reader" with password "acl-secret" and connect as that user
    Then the connected Redis user should be "acl-reader"

  @redis-connection @redis-tls @redis-config
  Scenario Outline: TLS settings reach the <mode> client
    Given a Redis config in <mode> mode with TLS and the username "acl-tls-user"
    When I build the Redis adapter from that config
    Then the client connection should use TLS with the CA bundle and hostname checking enabled
    And the client connection should use the username "acl-tls-user"

    Examples: Modes
      | mode       |
      | standalone |
      | sentinel   |

  @redis-connection @redis-config
  Scenario Outline: Retry and client name settings reach the <mode> client
    Given a Redis config in <mode> mode with 3 retries, the client name "archinest-app" and the sentinel username "sentinel-user"
    When I build the Redis adapter from that config
    Then the client connection should retry 3 times and carry the client name "archinest-app"
    And the sentinel connection should use the username "sentinel-user" when the mode is sentinel

    Examples: Modes
      | mode       |
      | standalone |
      | sentinel   |

  @redis-connection @redis-config
  Scenario Outline: The database reaches the <mode> client
    Given a Redis config in <mode> mode with database 3
    When I build the Redis adapter from that config
    Then the client connection should use database 3

    Examples: Modes
      | mode       |
      | standalone |
      | sentinel   |

  @redis-connection @redis-config
  Scenario: Unset retry settings keep the ioredis defaults
    Given a Redis config in standalone mode with default resilience settings
    When I build the Redis adapter from that config
    Then the client connection should not carry a client name or a retry limit

  @redis-config
  Scenario Outline: Invalid node addresses are rejected
    When I create a Redis <mode> config with the node "<node>"
    Then the Redis config should be rejected

    Examples: Nodes
      | mode     | node      |
      | sentinel | sentinel1 |
      | sentinel | host:port |
      | cluster  | host:abc  |
      | cluster  | :7000     |

  @redis-config
  Scenario Outline: Invalid TLS settings are rejected
    When I create a Redis config with <settings>
    Then the Redis config should be rejected

    Examples: Settings
      | settings                          |
      | a client certificate but no key   |
      | a CA bundle while TLS is disabled |

  @redis-config
  Scenario: Credentials stay out of the config repr
    When I create a Redis config with the password "s3cr3t-pw"
    Then the serialized Redis config should not contain "s3cr3t-pw"
    And the Redis config should still hold the password

  @redis-module
  Scenario: RedisModule wires the adapter, resource ports and services
    Given a Nest application importing RedisModule for the container
    Then the application should provide the Redis port, every resource port and the cache, lock and rate limit services
    When the application stores and reads a key through the injected keys and strings ports
    Then the injected ports should see the same value
    When the application is closed
    Then the adapter connection should be closed
