@needs-kafka
Feature: Kafka Adapter Operations Testing
  As a developer
  I want to test Kafka adapter operations
  So that I can ensure reliable messaging functionality

  Mirrors ArchiPy features/kafka_adapters.feature. ArchiPy sync and async scenarios are one scenario here. The two span
  scenarios are not applicable: @archinest/observability starts no instrumentation for the Kafka client.

  Background:
    Given a configured Kafka admin adapter

  Scenario: Create and verify a topic
    When I create a topic named "test-topic-create"
    Then the topic "test-topic-create" should exist
    And the topic list should include "test-topic-create"

  Scenario: Produce and consume a message
    Given a test topic named "test-topic"
    And a Kafka producer for topic "test-topic"
    And a Kafka consumer subscribed to topic "test-topic" with group "test-group"
    When I produce a message "Hello Kafka" to topic "test-topic"
    Then the consumer should receive message "Hello Kafka" from topic "test-topic" with group "test-group"

  Scenario: Validate producer health
    Given a Kafka producer for topic "test-topic"
    When I validate the producer health for topic "test-topic"
    Then the producer health check should pass

  Scenario: Closing the producer releases the underlying client
    Given a Kafka producer for topic "test-topic"
    When I close the producer for topic "test-topic"
    Then producing to the closed producer for topic "test-topic" should fail

  Scenario: Produce message with additional parameters
    Given a test topic named "test-topic2"
    And a Kafka producer for topic "test-topic2"
    And a Kafka consumer subscribed to topic "test-topic2" with group "test-group2"
    When I produce one message "Hello Kafka with key" with key "test-key" to topic "test-topic2"
    Then the consumer should receive message "Hello Kafka with key" from topic "test-topic2" with group "test-group2"

  Scenario: Delete a topic
    Given a topic named "test-topic-deletable" exists
    When I delete the topic "test-topic-deletable"
    Then the topic "test-topic-deletable" should not exist

  Scenario: Batch produce and consume multiple messages
    Given a test topic named "test-topic-batch"
    And a Kafka producer for topic "test-topic-batch"
    And a Kafka consumer subscribed to topic "test-topic-batch" with group "test-group-batch"
    When I produce 3 messages to topic "test-topic-batch"
    Then the consumer should receive 3 messages from topic "test-topic-batch" with group "test-group-batch"

  Scenario: Verify message key is preserved
    Given a test topic named "test-topic-key"
    And a Kafka producer for topic "test-topic-key"
    And a Kafka consumer subscribed to topic "test-topic-key" with group "test-group-key"
    When I produce one message "keyed-value" with key "my-key" to topic "test-topic-key"
    Then the consumer should receive 1 messages from topic "test-topic-key" with group "test-group-key"
    And the received message should have key "my-key"

  Scenario: Commit consumed message offset
    Given a test topic named "test-topic-commit"
    And a Kafka producer for topic "test-topic-commit"
    And a Kafka consumer subscribed to topic "test-topic-commit" with group "test-group-commit"
    When I produce a message "commit-me" to topic "test-topic-commit"
    Then the consumer should receive message "commit-me" from topic "test-topic-commit" with group "test-group-commit"
    And I commit the consumed offset for topic "test-topic-commit" with group "test-group-commit"
    And the commit should succeed

  Scenario Outline: Admin topic failures are raised to the caller: <operation> topic
    When I try to <operation> topic "<topic>"
    Then the Kafka operation should raise "<error>"

    Examples:
      | operation          | topic                   | error              |
      | create an existing | test-topic-exists-twice | AlreadyExistsError |
      | delete a missing   | test-topic-never-made   | NotFoundError      |

  Scenario: Commit without message (null commit)
    Given a test topic named "test-topic-null-commit"
    And a Kafka producer for topic "test-topic-null-commit"
    And a Kafka consumer subscribed to topic "test-topic-null-commit" with group "test-group-null-commit"
    When I produce a message "null-commit-test" to topic "test-topic-null-commit"
    Then the consumer should receive message "null-commit-test" from topic "test-topic-null-commit" with group "test-group-null-commit"
    When I commit without message for topic "test-topic-null-commit" with group "test-group-null-commit"
    Then the null commit should succeed

  Scenario: Batch consume multiple messages
    Given a test topic named "test-topic-batch-consume"
    And a Kafka producer for topic "test-topic-batch-consume"
    And a Kafka consumer subscribed to topic "test-topic-batch-consume" with group "test-group-batch-consume"
    When I produce 5 messages to topic "test-topic-batch-consume"
    Then the consumer should receive 5 messages from topic "test-topic-batch-consume" with group "test-group-batch-consume"
    And I commit the batch for topic "test-topic-batch-consume" with group "test-group-batch-consume"
    And the commit should succeed

  Scenario: Subscribe to topics by pattern
    Given a test topic named "test-pattern-orders"
    And a Kafka producer for topic "test-pattern-orders"
    When I subscribe to the pattern "^test-pattern-" with group "test-group-pattern"
    And I produce a message "matched" to topic "test-pattern-orders"
    Then the pattern consumer should receive message "matched"

  Scenario: Assign a partition from an offset
    Given a single partition topic named "test-topic-offset"
    And a Kafka producer for topic "test-topic-offset"
    When I produce 3 messages to topic "test-topic-offset"
    Then a consumer assigned to topic "test-topic-offset" at offset 2 should first receive "message-3"
