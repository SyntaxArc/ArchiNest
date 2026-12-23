@needs-kafka
Feature: Kafka Clients and Spans Testing
  As a developer
  I want to test Kafka adapter operations
  So that I can ensure reliable messaging functionality

  Mirrors ArchiPy features/kafka_clients_spans.feature. ArchiPy sync and async cases are one case here. Spans are read
  from the in-memory exporter of the observability package instead of a collector, and a consume span does not become
  the active span of the caller. The client has no partition end-of-file event, no RECONNECT_BACKOFF_MAX_MS,
  ENABLE_AUTO_OFFSET_STORE or message timeout option, and always has a socket timeout, which falls back to
  REQUEST_TIMEOUT_MS. A transaction needs no separate async client.

  Background:
    Given a configured Kafka admin adapter

  Scenario: Kafka consume span ends when the message is committed
    Given adapter spans are exported to the collector
    When I produce and consume a message on topic "span-topic-commit" through the Kafka adapters
    Then the collector should have a span whose name contains "span-topic-commit process"
    And no span of this thread should be left active

  Scenario: A batch consume produces one consume span that ends at the commit
    Given adapter spans are exported to the collector
    When I produce 3 messages on topic "span-topic-batch" and consume them as one batch
    Then the consume span of topic "span-topic-batch" should not have been exported yet
    When I commit the last message of the batch
    Then exactly one consume span of topic "span-topic-batch" should be exported with 3 links
    And no span of this thread should be left active

  Scenario: With auto commit the consume span stays open until the consumer is closed
    Given adapter spans are exported to the collector
    When I poll one message from topic "span-topic-auto" with auto commit enabled
    Then the consume span of topic "span-topic-auto" should not have been exported yet
    When the auto commit consumer is closed
    Then exactly one consume span of topic "span-topic-auto" should be exported with 1 links

  Scenario: Each polled message gets its own consume span that ends at its commit
    Given adapter spans are exported to the collector
    When 3 messages are produced on topic "span-topic-multi" and polled and committed one by one
    Then 3 consume spans of topic "span-topic-multi" should be exported
    And no span of this thread should be left active

  Scenario: Without commits each consume span ends at the next poll
    Given adapter spans are exported to the collector
    When 3 messages are produced on topic "span-topic-nocommit" and polled without committing
    Then 2 consume spans of topic "span-topic-nocommit" should be exported and the last one still open
    When the multi message consumer is closed
    Then 3 consume spans of topic "span-topic-nocommit" should be exported

  Scenario: Health check of a producer reports an unreachable broker as unavailable
    Given an unreachable Kafka broker
    When I validate the health of a producer on that broker
    Then the Kafka operation should raise "UnavailableError"

  Scenario Outline: Listing topics with the <adapter_kind> adapter fails when the broker is unreachable
    Given an unreachable Kafka broker
    When I list topics with the <adapter_kind> adapter on that broker
    Then the Kafka operation should raise one of "NetworkError, ServiceUnavailableError, ConnectionTimeoutError"

    Examples:
      | adapter_kind |
      | admin        |
      | producer     |

  Scenario Outline: A Kafka failure with code <code> is raised as <error>
    When the adapters handle a Kafka failure with code <code>
    Then the Kafka operation should raise "<error>"

    Examples:
      | code                       | error                   |
      | _MSG_TIMED_OUT             | ConnectionTimeoutError  |
      | _TIMED_OUT                 | ConnectionTimeoutError  |
      | REQUEST_TIMED_OUT          | ConnectionTimeoutError  |
      | _TRANSPORT                 | NetworkError            |
      | _ALL_BROKERS_DOWN          | ServiceUnavailableError |
      | BROKER_NOT_AVAILABLE       | ServiceUnavailableError |
      | _AUTHENTICATION            | UnauthenticatedError    |
      | SASL_AUTHENTICATION_FAILED | UnauthenticatedError    |
      | TOPIC_AUTHORIZATION_FAILED | PermissionDeniedError   |
      | GROUP_AUTHORIZATION_FAILED | PermissionDeniedError   |
      | _INVALID_ARG               | InvalidArgumentError    |

  Scenario: A transactional producer commits and aborts transactions
    Given a test topic named "test-topic-txn"
    When a transactional producer for topic "test-topic-txn" aborts "aborted-message" and then commits "committed-message"
    Then a read committed consumer on topic "test-topic-txn" with group "test-group-txn" should first receive "committed-message"

  Scenario: Transactions without a message end quietly
    Given a test topic named "test-topic-txn-empty"
    When a transactional producer for topic "test-topic-txn-empty" aborts and commits empty transactions and then commits "only-message"
    Then a read committed consumer on topic "test-topic-txn-empty" with group "test-group-txn-empty" should first receive "only-message"

  Scenario: A producer with no transactional id cannot be used for a transaction
    When I use a producer with no transactional id for a transaction
    Then the Kafka operation should raise "InvalidArgumentError"

  Scenario: A consumer whose subscription failed keeps failing instead of polling unsubscribed
    When I poll a consumer subscribed to an invalid topic pattern twice
    Then the Kafka operation should raise "InvalidArgumentError"

  Scenario Outline: A consumer that fails with <failure> leaves no client running
    When I create 3 consumers that fail with <failure>
    Then the Kafka operation should raise "InvalidArgumentError"
    And no librdkafka client should be left running

    Examples:
      | failure                 |
      | no topics               |
      | an invalid subscription |

  Scenario Outline: A consumer that <operation>s a message carrying <code> raises <error>
    When a consumer <operation>s a message that carries the Kafka error <code>
    Then the Kafka operation should raise "<error>"

    Examples:
      | operation | code              | error                   |
      | poll      | _ALL_BROKERS_DOWN | ServiceUnavailableError |
      | consume   | _AUTHENTICATION   | UnauthenticatedError    |

  Scenario Outline: A consumer skips a message carrying the harmless error <code>
    When a consumer <operation>s a message that carries the Kafka error <code>
    Then the consumer should have received nothing

    Examples:
      | operation | code                  |
      | consume   | UNKNOWN_TOPIC_OR_PART |

  Scenario: A producer serves delivery reports so a small queue does not overflow
    Given a test topic named "test-topic-small-queue"
    When I produce 200 messages to topic "test-topic-small-queue" without flushing through a queue limited to 5 messages
    Then the Kafka operation should raise nothing

  Scenario: A failed delivery is reported to the caller and logged without the payload
    Given an unreachable Kafka broker
    When a producer on that broker fails to deliver "secret-payload" with key "user-key" to topic "failed-delivery-topic"
    Then the delivery failure should be passed to the on_delivery callback
    And the logs should mention topic "failed-delivery-topic" but not "secret-payload"

  Scenario Outline: A producer distinguishes missing keys from empty keys
    Given a test topic named "test-topic-keyless-<case>"
    When a producer sends a message with <key_state> to topic "test-topic-keyless-<case>"
    Then the message on topic "test-topic-keyless-<case>" should have <key_state>

    Examples:
      | case  | key_state    |
      | none  | no key       |
      | empty | an empty key |

  Scenario Outline: A Kafka configuration with protocol <protocol>, mechanism <mechanism> and username <username> logs <outcome>
    When the Kafka settings are assembled with protocol <protocol>, mechanism <mechanism> and username <username> while warnings are collected
    Then <expectation>

    Examples:
      | protocol       | mechanism | username | outcome              | expectation                                                              |
      | SASL_PLAINTEXT | PLAIN     | user     | an unencrypted PLAIN | a configuration warning mentioning "unencrypted" should have been logged |
      | PLAINTEXT      | PLAIN     | user     | ignored credentials  | a configuration warning mentioning "ignored" should have been logged     |
      | SASL_SSL       | PLAIN     | user     | nothing              | no configuration warning should have been logged                         |

  Scenario: Closing a producer is bounded by the delivery timeout and can be repeated
    Given an unreachable Kafka broker
    When a producer with a pending message on that broker is closed twice
    Then the close should have finished within 15 seconds without an error

  Scenario: A producer honors the flush timeout
    Given an unreachable Kafka broker
    When a producer with a pending message on that broker is flushed with a timeout of 1 second
    Then the Kafka operation should raise "ConnectionTimeoutError"

  Scenario: A closed producer is not recreated by later calls
    When a producer is closed and then used
    Then the Kafka operation should raise "FailedPreconditionError"

  Scenario: The on_commit callback reports an asynchronous commit
    Given a test topic named "test-topic-on-commit"
    When a consumer with an on_commit callback commits a message of topic "test-topic-on-commit" asynchronously
    Then the on_commit callback should have reported a successful commit

  Scenario: A consumer reports its assigned partitions to the on_assign hook
    Given a test topic named "test-topic-on-assign"
    When a consumer subscribes to topic "test-topic-on-assign" with an on_assign callback
    Then the on_assign callback should have received partitions of topic "test-topic-on-assign"

  Scenario: Producing into a full local queue is reported as resource exhaustion
    Given an unreachable Kafka broker
    When I produce 2 messages with a producer whose queue holds only 1 message on that broker
    Then the Kafka operation should raise "ResourceExhaustedError"

  Scenario Outline: A <role> with an invalid setting raises a configuration error
    When I use a <role> configured with an invalid setting
    Then the Kafka operation should raise "ConfigurationError"

    Examples:
      | role     |
      | producer |
      | consumer |

  Scenario Outline: A SASL_SSL <role> with hostname verification <setting> verifies broker hostnames with <expected>
    When Kafka client settings are built for a <role> with hostname verification <setting>
    Then the Kafka broker hostname verification should be "<expected>"

    Examples:
      | role     | setting | expected |
      | client   | default | https    |
      | client   | none    | none     |
      | producer | default | https    |
      | producer | none    | none     |
      | consumer | default | https    |
      | consumer | none    | none     |

  Scenario Outline: Kafka client settings for protocol <protocol> with mechanism <mechanism> carry <present> and omit <absent>
    When Kafka client settings are built for protocol <protocol> with mechanism <mechanism>, username <username>, CA file <ca>, certificate <cert> and key <key>
    Then the Kafka client settings should include "<present>"
    And the Kafka client settings should not include "<absent>"

    Examples:
      | protocol       | mechanism     | username | ca     | cert       | key        | present                                             | absent                                 |
      | SSL            | -             | -        | -      | client.pem | client.key | ssl.certificate.location,ssl.key.location           | ssl.ca.location,sasl.username          |
      | SASL_PLAINTEXT | PLAIN         | user     | -      | -          | -          | sasl.mechanism,sasl.username,sasl.password          | ssl.ca.location                        |
      | SASL_PLAINTEXT | OAUTHBEARER   | -        | -      | -          | -          | security.protocol,sasl.mechanism                    | sasl.username,sasl.password            |
      | SASL_SSL       | GSSAPI        | -        | ca.pem | -          | -          | sasl.mechanism,ssl.ca.location                      | sasl.username,ssl.certificate.location |
      | SASL_SSL       | SCRAM-SHA-512 | user     | -      | -          | -          | sasl.username,ssl.endpoint.identification.algorithm | ssl.ca.location                        |
      | PLAINTEXT      | -             | -        | -      | -          | -          | security.protocol                                   | sasl.mechanism,ssl.ca.location         |
      | ssl            | -             | -        | ca.pem | -          | -          | security.protocol,ssl.ca.location                   | sasl.mechanism,sasl.username           |
      | sasl_ssl       | plain         | user     | ca.pem | -          | -          | sasl.mechanism,sasl.username,ssl.ca.location        | ssl.certificate.location               |

  Scenario Outline: A <role> built with Kafka setting <setting> set to <value> passes <option> to librdkafka as <expected>
    When Kafka client settings are built for a <role> with Kafka setting <setting> set to <value>
    Then the Kafka client option "<option>" should be "<expected>"

    Examples:
      | role     | setting                 | value      | option                  | expected   |
      | client   | CLIENT_ID               | my-app     | client.id               | my-app     |
      | producer | CLIENT_ID               | my-app     | client.id               | my-app     |
      | consumer | CLIENT_ID               | my-app     | client.id               | my-app     |
      | client   | CONNECTIONS_MAX_IDLE_MS | 60000      | connections.max.idle.ms | 60000      |
      | producer | SOCKET_TIMEOUT_MS       | 20000      | socket.timeout.ms       | 20000      |
      | producer | RETRY_BACKOFF_MS        | 250        | retry.backoff.ms        | 250        |
      | consumer | GROUP_INSTANCE_ID       | instance-1 | group.instance.id       | instance-1 |
      | producer | SOCKET_TIMEOUT_MS       | unset      | socket.timeout.ms       | 30000      |
      | consumer | GROUP_INSTANCE_ID       | unset      | group.instance.id       | absent     |
      | producer | GROUP_INSTANCE_ID       | instance-1 | group.instance.id       | absent     |

  Scenario Outline: Listing topics with the <adapter_kind> adapter waits for the configured timeout of <timeout_ms> ms
    Given an unreachable Kafka broker
    When I list topics with the <adapter_kind> adapter on that broker with the default timeout set to <timeout_ms> ms
    Then listing topics should have waited at least <seconds> seconds

    Examples:
      | adapter_kind | timeout_ms | seconds |
      | admin        | 2500       | 2.5     |
      | producer     | 1500       | 1.5     |

  Scenario Outline: A Kafka configuration with protocol <protocol>, mechanism <mechanism> and username <username> is rejected
    When a Kafka configuration is validated with protocol <protocol>, mechanism <mechanism> and username <username>
    Then the Kafka configuration should be rejected as incomplete

    Examples:
      | protocol       | mechanism     | username |
      | SASL_PLAINTEXT | -             | user     |
      | SASL_SSL       | PLAIN         | -        |
      | SASL_SSL       | SCRAM-SHA-256 | -        |
      | sasl_ssl       | plain         | -        |
      | Sasl_Plaintext | scram-sha-512 | -        |

  Scenario Outline: A Kafka configuration with protocol <protocol> is rejected as unknown
    When a Kafka configuration is validated with protocol <protocol>, mechanism - and username -
    Then the Kafka configuration should be rejected as an unknown protocol

    Examples:
      | protocol |
      | TLS      |
      | kerberos |

  Scenario Outline: A consumer created with <arguments> is rejected
    When I create a consumer with <arguments>
    Then the Kafka operation should raise "InvalidArgumentError"

    Examples:
      | arguments                  |
      | no topics or partitions    |
      | both topics and partitions |

  Scenario: A consumer assigned to a partition reads its messages
    Given a single partition topic named "test-topic-assign"
    And a Kafka producer for topic "test-topic-assign"
    When I produce a message "assigned-message" to topic "test-topic-assign"
    Then a consumer assigned to partition 0 of topic "test-topic-assign" should receive message "assigned-message"

  Scenario: A consumer polls a single message
    Given a test topic named "test-topic-poll"
    And a Kafka producer for topic "test-topic-poll"
    When I produce a message "polled-message" to topic "test-topic-poll"
    Then a consumer polling topic "test-topic-poll" with group "test-group-poll" should receive message "polled-message"

  Scenario: A consumer polling an empty topic receives nothing
    Given a test topic named "test-topic-poll-empty"
    Then a consumer polling the empty topic "test-topic-poll-empty" with group "test-group-poll-empty" should receive nothing

  Scenario: Closing a producer delivers the messages still queued
    Given a test topic named "test-topic-close"
    When a producer for topic "test-topic-close" produces "closed-message" without flushing and is closed
    Then a consumer polling topic "test-topic-close" with group "test-group-close" should receive message "closed-message"

  Scenario: A producer lists a single topic
    Given a test topic named "test-topic-list"
    Then a producer for topic "test-topic-list" should list that topic
