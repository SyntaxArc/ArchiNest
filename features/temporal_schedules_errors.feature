@needs-temporal
Feature: Temporal Schedules, Timeouts and Errors
  Mirrors ArchiPy features/temporal_schedules_errors.feature. Differences: spans
  are collected by an in-memory exporter that stands in for the collector; the
  standalone activity part of the update-with-start scenario is left out, and
  that client span is named UpdateWithStartWorkflow:{update} by the SDK. Not
  ported: the scenarios that read Temporal SDK metrics from a collector or a
  scrape endpoint, and the two that depend on the Python tracer provider.

  Background:
    Given a Temporal test container is running
    And a Temporal adapter is configured
    And a Temporal worker manager is configured

  Scenario: Create and verify schedule
    Given a worker is started for task queue "test-queue" with ScheduledWorkflow
    When I create a schedule "test-schedule-1" for workflow "ScheduledWorkflow" with interval 2 seconds
    And I wait for 5 seconds
    Then the schedule "test-schedule-1" should have executed at least 1 time

  Scenario: Pause, unpause, trigger and list a schedule
    Given a worker is started for task queue "test-queue" with ScheduledWorkflow
    When I create a schedule "manage-schedule-1" for workflow "ScheduledWorkflow" with interval 3600 seconds
    And I pause schedule "manage-schedule-1" with note "maintenance"
    Then schedule "manage-schedule-1" should be paused
    When I unpause schedule "manage-schedule-1"
    And I trigger schedule "manage-schedule-1"
    Then schedule "manage-schedule-1" should not be paused
    And the schedule list should contain "manage-schedule-1"

  Scenario: Schedule with interval spec
    Given a worker is started for task queue "test-queue" with ScheduledWorkflow
    When I create a schedule "interval-schedule-1" with interval spec:
      | key      | value |
      | interval | 3     |
      | phase    | 0     |
    Then the schedule should be created successfully

  Scenario: Schedule with cron spec
    Given a worker is started for task queue "test-queue" with ScheduledWorkflow
    When I create a schedule "cron-schedule-1" with cron spec "* * * * *"
    Then the schedule should be created successfully

  Scenario: Schedule with overlap policy SKIP
    Given a worker is started for task queue "test-queue" with ScheduledWorkflow
    When I create a schedule "overlap-schedule-1" with overlap policy "SKIP"
    Then the schedule should be created successfully

  Scenario: Stop and delete schedule
    Given a worker is started for task queue "test-queue" with ScheduledWorkflow
    When I create a schedule "delete-schedule-1" for workflow "ScheduledWorkflow" with interval 10 seconds
    And I wait for 2 seconds
    And I stop schedule "delete-schedule-1"
    Then the schedule "delete-schedule-1" should be stopped

  Scenario: Workflow execution timeout
    Given a worker is started for task queue "test-queue" with TimeoutWorkflow
    When I execute workflow "TimeoutWorkflow" with argument 20 and execution timeout 2 seconds
    Then the workflow should timeout with execution timeout error

  Scenario: Workflow run timeout
    Given a worker is started for task queue "test-queue" with TimeoutWorkflow
    When I execute workflow "TimeoutWorkflow" with argument 15 and run timeout 2 seconds
    Then the workflow should timeout with run timeout error

  Scenario: Activity retry on failure
    Given a worker is started for task queue "test-queue" with RetryWorkflow
    When I execute workflow "RetryWorkflow" with argument true and max attempts 3
    Then the workflow result should contain "failed after retries"

  Scenario: Activity heartbeat timeout
    Given a worker is started for task queue "test-queue" with LongRunningWorkflow
    When I execute workflow "LongRunningWorkflow" with argument 3
    Then the workflow should complete successfully

  Scenario: Connection failure to Temporal server
    Given a Temporal adapter with invalid server configuration
    When I try to execute workflow "GreetingWorkflow" with argument "Test"
    Then I should receive a connection error
    And the error should be the ArchiPy WorkerConnectionError
    And the error additional data should hold the error type but not the raw SDK error

  Scenario: Start workflow with invalid workflow type
    Given a worker is started for task queue "test-queue" with GreetingWorkflow
    When I try to start workflow "NonExistentWorkflow" with argument "Test"
    Then I should receive a workflow not found error

  Scenario: Get handle for non-existent workflow
    When I try to get workflow handle for "non-existent-workflow-id"
    Then I should receive a workflow not found error

  Scenario: Signal non-existent workflow
    When I try to send signal "update_counter" with value 5 to workflow "non-existent-signal-workflow"
    Then I should receive a workflow not found error
    And the error should be the ArchiPy NotFoundError

  Scenario: Listing workflows with an invalid query raises an ArchiPy error
    When I try to list workflows with query "this is not a valid query ((("
    Then the error should be the ArchiPy TemporalError

  Scenario Outline: A managed worker whose shutdown <outcome> leads the manager to <tracking> it
    Given a Temporal worker manager is configured
    When I stop a managed worker whose shutdown <outcome>
    Then the manager should <tracking> the worker
    Examples: Shutdown outcomes
      | outcome   | tracking |
      | times out | keep     |
      | succeeds  | forget   |

  Scenario: Starting a running workflow ID again raises AlreadyExistsError
    Given a worker is started for task queue "test-queue" with SignalQueryWorkflow
    When I start workflow "SignalQueryWorkflow" with workflow id "dup-start-1"
    And I try to start workflow "SignalQueryWorkflow" with workflow id "dup-start-1" again
    Then the error should be the ArchiPy AlreadyExistsError
    And the AlreadyExistsError should carry the run ids of the running workflow

  Scenario: Worker start failure with invalid task queue
    When I try to start a worker with empty task queue
    Then I should receive a worker configuration error

  Scenario: Workflow with concurrent activity execution
    Given a worker is started for task queue "test-queue" with ConcurrentActivitiesWorkflow
    When I execute workflow "ConcurrentActivitiesWorkflow" with names:
      | name    |
      | Alice   |
      | Bob     |
      | Charlie |
    Then the workflow result should contain 3 greetings

  Scenario: Long-running workflow with heartbeat
    Given a worker is started for task queue "test-queue" with LongRunningWorkflow
    When I execute workflow "LongRunningWorkflow" with argument 5
    Then the workflow should complete successfully
    And the workflow result should contain "Completed after 5 seconds"

  Scenario: Data processing workflow
    Given a worker is started for task queue "test-queue" with DataProcessingWorkflow
    When I execute workflow "DataProcessingWorkflow" with data:
      | key  | value |
      | name | Alice |
      | age  | 30    |
      | city | NYC   |
    Then the workflow result should contain processed data
    And the processed data should have item count 3

  Scenario: Connect with extended SDK client configuration
    Given Temporal adapter is configured with client identity "archipy-bdd-client"
    And a Temporal worker manager is configured with worker debug mode enabled
    And a worker is started for task queue "test-queue" with GreetingWorkflow
    When I execute workflow "GreetingWorkflow" with argument "ConfigTest"
    Then the workflow result should be "Hello, ConfigTest!"
    And the temporal adapter config should have client identity "archipy-bdd-client"
    And the temporal worker manager config should have debug mode enabled

  Scenario: Temporal tracing interceptor exports one trace for client and worker
    Given Temporal traces are exported to the collector
    And a worker is started for task queue "otel-trace-queue" with GreetingWorkflow
    When I execute workflow "GreetingWorkflow" with argument "trace"
    Then the collector should have exported Temporal workflow and activity spans:
      | name                            |
      | StartWorkflow:GreetingWorkflow  |
      | RunWorkflow:GreetingWorkflow    |
      | StartActivity:greeting_activity |
      | RunActivity:greeting_activity   |
    And the exported Temporal spans should share one trace id
    And the exported RunActivity span should carry messaging attributes for task queue "otel-trace-queue"
    And the exported RunWorkflow span should carry messaging attributes for task queue "otel-trace-queue"
    And the exported StartWorkflow span should carry messaging "send" attributes for task queue "otel-trace-queue"
    And the exported StartActivity span should carry messaging "send" attributes for task queue "otel-trace-queue"

  Scenario Outline: Temporal tracing exports a saga with retries, an update, a query and the <signal> signal
    Given Temporal traces are exported to the collector
    And a worker is started for task queue "otel-saga-queue" with OrderSagaWorkflow
    When I start the order saga "otel-saga-<signal>" with payment succeeding on attempt 3 and shipping failure false requiring approval
    And I wait for 1 seconds
    And I add the note "trace" to the order saga "otel-saga-<signal>"
    And I query workflow "otel-saga-<signal>" with query "get_state"
    And I send signal "<signal>" to workflow "otel-saga-<signal>"
    Then the order saga "otel-saga-<signal>" should end <status> after steps <steps> with compensations <compensations>
    And the collector should have exported Temporal workflow and activity spans:
      | name                            |
      | StartWorkflow:OrderSagaWorkflow |
      | RunWorkflow:OrderSagaWorkflow   |
      | StartActivity:reserve_inventory |
      | RunActivity:charge_payment      |
      | <last_span>                     |
    And the exported Temporal spans should share one trace id
    And the exported StartActivity span should carry messaging "send" attributes for task queue "otel-saga-queue"
    And the collector should have exported Temporal workflow and activity spans:
      | name                    |
      | HandleSignal:<signal>   |
      | HandleUpdate:add_note   |
      | HandleQuery:get_state   |
      | ValidateUpdate:add_note |
    And the exported HandleSignal span should carry messaging attributes for task queue "otel-saga-queue"
    And the exported ValidateUpdate span should carry messaging attributes for task queue "otel-saga-queue"
    And the collector should have exported Temporal workflow and activity spans:
      | name                         |
      | SignalWorkflow:<signal>      |
      | QueryWorkflow:get_state      |
      | StartWorkflowUpdate:add_note |
    And the exported SignalWorkflow span should carry messaging "send" attributes without a destination
    And the exported QueryWorkflow span should carry messaging "send" attributes without a destination
    And the exported StartWorkflowUpdate span should carry messaging "send" attributes without a destination
    Examples:
      | signal  | status      | steps                                                       | compensations                    | last_span                        |
      | approve | completed   | reserve_inventory,charge_payment,ship_order,notify_customer | none                             | RunWorkflow:NotificationWorkflow |
      | cancel  | compensated | reserve_inventory,charge_payment                            | refund_payment,release_inventory | RunActivity:release_inventory    |

  Scenario: Temporal tracing marks update-with-start as a send
    Given Temporal traces are exported to the collector
    And a worker is started for task queue "otel-send-queue" with OrderSagaWorkflow
    When I add the note "rush" to a new order saga "otel-saga-uws" with update-with-start
    Then the collector should have exported Temporal workflow and activity spans:
      | name                                           |
      | UpdateWithStartWorkflow:add_note |
    And the exported UpdateWithStartWorkflow span should carry messaging "send" attributes for task queue "otel-send-queue"

  Scenario: Temporal runtime manager reuses one runtime until it is reset
    Given Temporal traces are exported to the collector
    Then the Temporal runtime manager should reuse one runtime until it is reset
