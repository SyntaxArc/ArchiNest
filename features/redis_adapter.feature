@redis @needs-redis
Feature: Redis Testing
  As a developer
  I want to test Redis operations with both mocks and real containers
  So that I can ensure compatibility and reliability across different environments
  Mirrors ArchiPy redis_adapter.feature for the capabilities the ArchiNest RedisAdapter has. ArchiNest is asynchronous only, so the sync and async twins of each ArchiPy scenario collapse into one scenario and the "sync" wording is dropped. The mock rows share every Given/When/Then with the container and cluster rows, so the mock needs no Docker while the container and cluster rows run against real servers.
  The cluster adapter type runs against a six node cluster (3 primaries, 3 replicas) started from the redis-cluster container on host networking, as ArchiPy does. Scenarios with a cluster row carry the needs-redis-cluster tag, so the cluster container only starts when one of them runs.
  Differences from ArchiPy: errors are CacheError subclasses on ioredis instead of redis-py errors, and there is no sentinel container. The mock has no RESP protocol switch, so the ZPOPMAX reply shaping scenario does not apply; its cluster mode replies come from a single-node mock and it stores no data per logical database.
  ArchiNest-only scenarios follow the mirrored ones: the mock-only behaviour (controllable clock, cluster mode replies, Nest testing module, command contract table), the distributed lock and the rate limiter. The cache-aside scenarios live in cache_decorator.feature.
  Not applicable to ArchiNest, because the adapter lacks the functionality: array commands (store and retrieve, ring buffer); ZUNION and ZINTER COUNT aggregators; hash subkey keyspace notifications; every search, vector, hybrid, alias, aggregation and reducer scenario (RediSearch); list batch moves and set combination counts; set member expiration; sorted set member moves; bit positions, key flags, client records and sketch widths; client side caching; node backup; sharded pub/sub; cluster slot migration notifications and custom topology refresh settings; the RESP protocol switch of the mock; bytes keys, fields and members; TCP keepalive and health check interval settings; TLS warnings in the config; the sentinel discovery close; RESP2 negotiation without HELLO; the RediSearch span scenarios; the Elastic APM scenarios of redis_adapter_apm.feature; and the sync and async twins, because ArchiNest has one asynchronous API.

  @redis-keys @needs-redis-cluster
  Scenario Outline: Store and retrieve a simple key-value pair
    Given a configured <adapter_type>
    When I store the key "user-id" with value "12345" in <adapter_type>
    Then the store operation should succeed
    When I retrieve the value for key "user-id" from <adapter_type>
    Then the retrieved value should be "12345"

    Examples: Adapter Types
      | adapter_type |
      | mock         |
      | container    |
      | cluster      |

  @redis-keys @needs-redis-cluster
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
      | container    |
      | cluster      |

  @redis-lists @needs-redis-cluster
  Scenario Outline: Manage a list of items
    Given a configured <adapter_type>
    When I add "apple, banana, orange" to the list "fruits" in <adapter_type>
    Then the list "fruits" should have 3 items
    When I fetch all items from the list "fruits" in <adapter_type>
    Then the list "fruits" should contain "apple, banana, orange"

    Examples: Adapter Types
      | adapter_type |
      | mock         |
      | container    |
      | cluster      |

  @redis-hashes @needs-redis-cluster
  Scenario Outline: Handle a hash structure
    Given a configured <adapter_type>
    When I assign "name" to "Alice" in the hash "profile" in <adapter_type>
    Then the hash assignment should succeed
    When I retrieve the "name" field from the hash "profile" in <adapter_type>
    Then the retrieved field value should be "Alice"

    Examples: Adapter Types
      | adapter_type |
      | mock         |
      | container    |
      | cluster      |

  @redis-sets @needs-redis-cluster
  Scenario Outline: Manage a set of colors
    Given a configured <adapter_type>
    When I add "red, green, blue" to the set "colors" in <adapter_type>
    Then the set "colors" should have 3 members
    When I fetch all members of the set "colors" in <adapter_type>
    Then the set "colors" should contain "red, green, blue"

    Examples: Adapter Types
      | adapter_type |
      | mock         |
      | container    |
      | cluster      |

  @redis-cluster @needs-redis-cluster
  Scenario: Cluster reports healthy state
    Given a configured cluster
    When I query cluster info from the adapter
    Then cluster state should be ok

  @redis-cluster
  Scenario Outline: Cluster mock exposes cluster operations without a real cluster
    Given a configured <adapter_type>
    When I query every cluster operation in <adapter_type>
    Then the cluster operations should report no cluster data

    Examples: Adapter Types
      | adapter_type |
      | container    |

  @redis-keys @redis-cluster @needs-redis-cluster
  Scenario Outline: Hash-tagged keys round-trip on cluster
    Given a configured cluster
    When I store the key "<key>" with value "<value>" in cluster
    And I retrieve the value for key "<key>" from cluster
    Then the retrieved value should be "<value>"

    Examples: Hash-tagged keys
      | key        | value   |
      | {user}:1   | alice   |
      | {order}:99 | shipped |

  @redis-cluster @needs-redis-cluster
  Scenario Outline: Slot lookup in valid range on cluster
    Given a configured cluster
    When I get the cluster slot for key "<key>"
    Then the slot should be between 0 and 16383

    Examples: Keys
      | key      |
      | {user}:1 |
      | order:99 |

  @redis-cluster @needs-redis-cluster
  Scenario: Cluster topology has 3 masters and 3 replicas
    Given a configured cluster
    When I query cluster nodes from the adapter
    Then cluster should have 3 masters and 3 replicas

  @redis-cluster @needs-redis-cluster
  Scenario Outline: Hash-tagged keys share slot on cluster
    Given a configured cluster
    When I get the cluster slots for keys "<key1>" and "<key2>"
    Then both keys should share the same slot

    Examples: Hash-tagged key pairs
      | key1      | key2      |
      | {user}:1  | {user}:2  |
      | {order}:1 | {order}:2 |

  @redis-cluster @needs-redis-cluster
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

  @redis-keys @needs-redis-cluster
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
      | container    |
      | cluster      |

  @redis-keys @needs-redis-cluster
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
      | container    |
      | cluster      |

  @redis-keys @needs-redis-cluster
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
      | container    |
      | cluster      |

  @redis-keys @needs-redis-cluster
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
      | mock         | string     |
      | mock         | list       |
      | mock         | hash       |
      | mock         | set        |
      | mock         | zset       |
      | container    | string     |
      | container    | list       |
      | container    | hash       |
      | container    | set        |
      | container    | zset       |

  @redis-keys @needs-redis-cluster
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
      | container    |
      | cluster      |

  @redis-keys @needs-redis-cluster
  Scenario Outline: Mset and mget multiple keys
    Given a configured <adapter_type>
    When I mset "{bdd-m}:1" to "val1" and "{bdd-m}:2" to "val2" in <adapter_type>
    And I mget keys "{bdd-m}:1" and "{bdd-m}:2" from <adapter_type>
    Then the mget values should be "val1,val2"

    Examples: Adapter Types
      | adapter_type |
      | mock         |
      | container    |
      | cluster      |

  @redis-keys @needs-redis-cluster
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
      | container    |
      | cluster      |

  @redis-lists @needs-redis-cluster
  Scenario Outline: Lpush and lpop preserve order
    Given a configured <adapter_type>
    When I lpush "first, second" to list "bdd-mylist" in <adapter_type>
    Then the list "bdd-mylist" should have 2 items
    When I lpop from list "bdd-mylist" in <adapter_type>
    Then the popped value should be "second"

    Examples: Adapter Types
      | adapter_type |
      | mock         |
      | container    |
      | cluster      |

  @redis-lists @needs-redis-cluster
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
      | container    |
      | cluster      |

  @redis-sets @needs-redis-cluster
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
      | container    |
      | cluster      |

  @redis-sets @needs-redis-cluster
  Scenario Outline: Set union across hash-tagged sets
    Given a configured <adapter_type>
    When I add "a, b" to the set "{bdd-su}:1" in <adapter_type>
    And I add "b, c" to the set "{bdd-su}:2" in <adapter_type>
    When I union sets "{bdd-su}:1" and "{bdd-su}:2" in <adapter_type>
    Then the set union should contain "a, b, c"

    Examples: Adapter Types
      | adapter_type |
      | mock         |
      | container    |
      | cluster      |

  @redis-sorted-sets @needs-redis-cluster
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
      | container    |
      | cluster      |

  @redis-hashes @needs-redis-cluster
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
      | container    |
      | cluster      |

  @redis-pubsub @needs-redis-cluster
  Scenario Outline: Publish message to channel
    Given a configured <adapter_type>
    When I publish "hello" to channel "bdd-test-channel" in <adapter_type>
    Then the publish count should be at least 0

    Examples: Adapter Types
      | adapter_type |
      | mock         |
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
      | mock         |
      | container    |

  @redis-pipeline @needs-redis-cluster
  Scenario Outline: Pipeline executes commands atomically
    Given a configured <adapter_type>
    When I run pipeline setting "{<pipe_tag>}:k" to "v" and incrementing "{<pipe_tag>}:cnt" by 1 in <adapter_type>
    Then the pipeline results should be "True, 1, v"
    When I retrieve the value for key "{<pipe_tag>}:k" from <adapter_type>
    Then the retrieved value should be "v"

    Examples: Pipeline keys
      | adapter_type | pipe_tag   |
      | mock         | bdd-p-mock |
      | container    | bdd-p-cont |
      | cluster      | bdd-p-clus |

  @redis-keys @needs-redis-cluster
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
      | container    |
      | cluster      |

  @redis-hashes @needs-redis-cluster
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
      | container    |
      | cluster      |

  @redis-sets @needs-redis-cluster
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
      | container    |
      | cluster      |

  @redis-keys @needs-redis-cluster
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
      | container    |
      | cluster      |

  @redis-connection @needs-redis-cluster
  Scenario Outline: Ping the server
    Given a configured <adapter_type>
    When I ping the server in <adapter_type>
    Then the ping should succeed

    Examples: Adapter Types
      | adapter_type |
      | mock         |
      | container    |
      | cluster      |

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
  Scenario Outline: Invalid TLS settings are rejected
    When I create a Redis config with <settings>
    Then the Redis config should be rejected

    Examples: Settings
      | settings                          |
      | a client certificate but no key   |
      | a CA bundle while TLS is disabled |

  @redis-connection
  Scenario Outline: Closing the adapter releases its client
    Given a configured <adapter_type>
    When I close the <adapter_type> adapter directly
    Then the client connection should be closed

    Examples: Adapter Types
      | adapter_type |
      | container    |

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
  Scenario: Credentials stay out of the config repr
    When I create a Redis config with the password "s3cr3t-pw"
    Then the serialized Redis config should not contain "s3cr3t-pw"
    And the Redis config should still hold the password

  @redis-errors @needs-redis-cluster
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
      | container    |
      | cluster      |

  @redis-connection @redis-errors
  Scenario: Connection failures surface as CacheError
    When I read a key from an unreachable Redis server
    Then the operation should fail with CacheUnavailableError
    And the error code should be "CACHE_UNAVAILABLE"

  @redis-cluster @redis-routing @needs-redis-cluster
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

  @redis-cluster
  Scenario: The key slot is the real CRC16 key slot
    Then the key slot of "foo" should be 12182
    And the key slot of "123456789" should be 12739
    And the key slot of "" should be 0

  @redis-cluster
  Scenario Outline: Hash-tagged keys share a slot without a cluster connection
    Then the key slot of "<first>" should equal the key slot of "<second>"

    Examples: Hash tags
      | first         | second    |
      | {user}:1      | {user}:2  |
      | {order}:99    | x{order}y |
      | a{tag}b{tag2} | c{tag}d   |

  @redis-cluster
  Scenario Outline: Key slots are in the valid range without a cluster connection
    Then the key slot of "<key>" should be in the valid range

    Examples: Keys
      | key                    |
      | plain                  |
      | {tag}:value            |
      | ключ                   |
      | a-rather-long-key-name |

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
      | mock         |
      | container    |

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
      | mock         |
      | container    |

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
      | container    |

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
      | container    |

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
      | mock         |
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
      | mock         |
      | container    |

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
      | container    |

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
      | container    |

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
      | mock         |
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

  @redis-module
  Scenario: RedisModule wires the adapter, resource ports and services
    Given a Nest application importing RedisModule for the container
    Then the application should provide the Redis port, every resource port and the cache, lock and rate limit services
    When the application stores and reads a key through the injected keys and strings ports
    Then the injected ports should see the same value
    When the application is closed
    Then the adapter connection should be closed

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
      | command                   | reply         |
      | strings.set k v           | true          |
      | strings.get k             | "v"           |
      | strings.get missing       | null          |
      | strings.incrBy c 5        | 5             |
      | strings.mget k missing    | ["v",null]    |
      | lists.rpush l a b c       | 3             |
      | lists.lrange l 0 -1       | ["a","b","c"] |
      | lists.lpop l 2            | ["a","b"]     |
      | sets.sadd s a b a         | 2             |
      | sets.sismember s a        | true          |
      | hashes.hset h f v         | 1             |
      | hashes.hgetall h          | {"f":"v"}     |
      | sortedSets.zadd z a=1,b=2 | 2             |
      | sortedSets.zrange z 0 -1  | ["a","b"]     |
      | sortedSets.zscore z b     | 2             |
      | keys.type z               | "zset"        |
      | keys.delete k c           | 2             |
      | keys.exists k c           | 0             |

  @redis-mock
  Scenario Outline: The mock supports <resource> commands with the contract reply
    Given a configured mock
    When I execute the mock command "<command>"
    Then the mock reply should be "<reply>"

    Examples: Commands
      | resource    | command                     | reply |
      | strings     | strings.append k abc        | 3     |
      | strings     | strings.decrBy n 2          | -2    |
      | lists       | lists.llen nothing          | 0     |
      | sets        | sets.scard nothing          | 0     |
      | hashes      | hashes.hlen nothing         | 0     |
      | sorted sets | sortedSets.zcard nothing    | 0     |
      | keys        | keys.ttl nothing            | -2    |
      | pubsub      | pubsub.publish nobody hello | 0     |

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
      | calls | components           | milliseconds |
      | 5     | seconds 1            | 1000         |
      | 3     | minutes 1            | 60000        |
      | 2     | hours 1              | 3600000      |
      | 1     | days 1               | 86400000     |
      | 4     | minutes 1 seconds 30 | 90000        |
      | 6     | milliseconds 250     | 250          |

  @redis-rate-limit
  Scenario: The window shorthands cover a second, a minute, an hour and a day
    Then the shorthand windows for 7 calls should last 1000, 60000, 3600000 and 86400000 milliseconds

  @redis-rate-limit
  Scenario Outline: Invalid rate limit windows are rejected
    When I build a rate limit window with <input>
    Then the operation should fail with InvalidArgumentError

    Examples: Inputs
      | input               |
      | zero calls          |
      | a fractional count  |
      | a negative duration |
      | no duration at all  |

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
      | mode   | outcome    |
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

  @redis-streams @needs-redis-cluster
  Scenario Outline: Read appended stream entries in order
    Given a configured <adapter_type>
    When I append the entries "kind=created" and "kind=updated" to the stream "{orders}:events" in <adapter_type>
    Then reading the stream "{orders}:events" from the start in <adapter_type> should return the kinds "created,updated"
    And the stream "{orders}:events" in <adapter_type> should have 2 entries
    When I trim the stream "{orders}:events" to 1 entry in <adapter_type>
    Then reading the stream "{orders}:events" from the start in <adapter_type> should return the kinds "updated"

    Examples: Adapter Types
      | adapter_type |
      | mock         |
      | container    |
      | cluster      |

  @redis-streams @needs-redis-cluster
  Scenario Outline: A consumer group delivers each entry to one consumer until it is acknowledged
    Given a configured <adapter_type>
    And a consumer group "workers" on the stream "{orders}:jobs" in <adapter_type>
    When I append the entries "kind=first" and "kind=second" to the stream "{orders}:jobs" in <adapter_type>
    And the consumer "alice" of "workers" reads 1 entry of "{orders}:jobs" from <adapter_type>
    And the consumer "bob" of "workers" reads 1 entry of "{orders}:jobs" from <adapter_type>
    Then the consumer "alice" should have received "first"
    And the consumer "bob" should have received "second"
    And the group "workers" of "{orders}:jobs" should have 2 pending entries in <adapter_type>
    When the consumer "alice" acknowledges its entries of "{orders}:jobs" for "workers" in <adapter_type>
    Then the group "workers" of "{orders}:jobs" should have 1 pending entries in <adapter_type>
    When the consumer "carol" claims the pending entries of "workers" on "{orders}:jobs" in <adapter_type>
    Then the consumer "carol" should have received "second"

    Examples: Adapter Types
      | adapter_type |
      | mock         |
      | container    |
      | cluster      |

  @redis-streams
  Scenario Outline: A blocking read returns the entry appended while it waits
    Given a configured <adapter_type>
    When a blocking read waits on the stream "live" of <adapter_type>
    And I append the entries "kind=late" and "kind=later" to the stream "live" in <adapter_type>
    Then the blocking read should return the kind "late"

    Examples: Adapter Types
      | adapter_type |
      | mock         |
      | container    |

  @redis-observability @needs-otel-collector
  Scenario: Redis adapter commands emit spans
    Given adapter spans are exported to the collector
    When I set and get a key through the Redis adapter
    Then the collector should have a span with attribute "db.system.name" containing "redis"
    And the collector should have a span with attribute "db.query.text" containing "span-probe"
