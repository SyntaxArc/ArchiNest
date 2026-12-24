@needs-temporal
Feature: Temporal Adapter Operations
  Mirrors ArchiPy features/temporal_adapter.feature. Differences: most fixture
  workflows are functions loaded from a workflows module, and the Workflow
  decorators have their own scenarios below; failure types are a Temporal
  workflowFailureErrorTypes entry, so the ValueError scenario uses RangeError;
  payloads are JSON, so the Pydantic scenario sends a plain object. Not ported:
  the Python span-hook scenario, the environment-info outline, the
  TransactionalActivity.with_db_type outline (withTransactionRunner takes the runner of
  the other database), and the payload warning size rows of the client option
  outline.

  Background:
    Given a Temporal test container is running
    And a Temporal adapter is configured
    And a Temporal worker manager is configured

  Scenario: Start and get workflow handle
    Given a worker is started for task queue "test-queue" with GreetingWorkflow
    When I start workflow "GreetingWorkflow" with argument "Alice" and workflow id "test-greeting-1"
    Then I should be able to get workflow handle for "test-greeting-1"
    And the workflow handle should have workflow id "test-greeting-1"

  Scenario: Starting a running workflow ID again with USE_EXISTING returns the same run
    Given a worker is started for task queue "test-queue" with SignalQueryWorkflow
    When I start workflow "SignalQueryWorkflow" with workflow id "test-id-policy-1" twice using conflict policy USE_EXISTING
    Then both starts should return the same run id

  Scenario: Configured client and worker interceptors see workflow and activity calls
    Given a Temporal adapter and worker manager are configured with a counting interceptor
    And a worker is started for task queue "test-queue" with GreetingWorkflow
    When I execute workflow "GreetingWorkflow" with argument "Intercepted"
    Then the counting interceptor should have seen 1 workflow start and 1 activity execution

  Scenario: Execute workflow and wait for result
    Given a worker is started for task queue "test-queue" with GreetingWorkflow
    When I execute workflow "GreetingWorkflow" with argument "Bob"
    Then the workflow result should be "Hello, Bob!"

  Scenario: BaseWorkflow runs activities with config defaults inside the sandbox
    Given a worker is started for task queue "test-queue" with BaseGreetingWorkflow
    When I execute workflow "BaseGreetingWorkflow" with argument "Zed"
    Then the workflow result should be "Hello, Zed!"

  Scenario: Cancel running workflow
    Given a worker is started for task queue "test-queue" with SignalQueryWorkflow
    When I start workflow "SignalQueryWorkflow" with workflow id "test-cancel-1"
    And I wait for 1 seconds
    And I cancel workflow "test-cancel-1"
    Then the workflow "test-cancel-1" should be cancelled

  Scenario: Cancel running workflow with a reason
    Given a worker is started for task queue "test-queue" with SignalQueryWorkflow
    When I start workflow "SignalQueryWorkflow" with workflow id "test-cancel-reason-1"
    And I request cancellation of workflow "test-cancel-reason-1" with reason "user abort"
    Then the cancel request of workflow "test-cancel-reason-1" should carry reason "user abort"

  Scenario: Terminate running workflow
    Given a worker is started for task queue "test-queue" with SignalQueryWorkflow
    When I start workflow "SignalQueryWorkflow" with workflow id "test-terminate-1"
    And I wait for 1 seconds
    And I terminate workflow "test-terminate-1" with reason "Test termination"
    Then the workflow "test-terminate-1" should be terminated

  Scenario: List workflows with query filter
    Given a worker is started for task queue "test-queue" with GreetingWorkflow
    When I execute workflow "GreetingWorkflow" with argument "Charlie"
    And I list workflows with query "WorkflowType='GreetingWorkflow'"
    Then the workflow list should contain at least 1 workflow

  Scenario: Pydantic payloads round trip through a workflow
    Given a worker is started for task queue "test-queue" with EchoOrderWorkflow
    When I execute workflow "EchoOrderWorkflow" with order "order-7" totalling 12.50
    Then the echoed order should equal the sent order

  Scenario: List workflows stops at the limit
    Given a worker is started for task queue "test-queue" with GreetingWorkflow
    When I execute workflow "GreetingWorkflow" with argument "Limit-1"
    And I execute workflow "GreetingWorkflow" with argument "Limit-2"
    And I list workflows with query "WorkflowType='GreetingWorkflow'" and limit 1
    Then the workflow list should contain exactly 1 workflow

  Scenario: Describe workflow execution
    Given a worker is started for task queue "test-queue" with GreetingWorkflow
    When I execute workflow "GreetingWorkflow" with argument "Diana" and workflow id "test-describe-1"
    And I describe workflow "test-describe-1"
    Then the workflow description should have workflow id "test-describe-1"
    And the workflow description should have type "GreetingWorkflow"

  Scenario: Start workflow with custom timeouts
    Given a worker is started for task queue "test-queue" with TimeoutWorkflow
    When I start workflow "TimeoutWorkflow" with argument 2 and custom timeouts:
      | key               | value |
      | execution_timeout | 30    |
      | run_timeout       | 20    |
      | task_timeout      | 10    |
    Then the workflow should start successfully

  Scenario: Start workflow with memo and search attributes
    Given a worker is started for task queue "test-queue" with GreetingWorkflow
    When I start workflow "GreetingWorkflow" with argument "Eve" and metadata:
      | type              | value          |
      | memo              | test_memo      |
      | search_attributes | test_attribute |
    Then the workflow should start successfully

  Scenario: Order saga retries the payment and completes
    Given a worker is started for task queue "test-queue" with OrderSagaWorkflow
    When I execute the order saga with payment succeeding on attempt 3 and shipping failure false
    Then the order saga should end completed after steps reserve_inventory,charge_payment,ship_order,notify_customer with compensations none

  Scenario: Order saga reverts the completed activities when shipping fails
    Given a worker is started for task queue "test-queue" with OrderSagaWorkflow
    When I execute the order saga with payment succeeding on attempt 2 and shipping failure true
    Then the order saga should end compensated after steps reserve_inventory,charge_payment with compensations refund_payment,release_inventory

  Scenario Outline: Order saga is driven by an update, a query and the <signal> signal
    Given a worker is started for task queue "test-queue" with OrderSagaWorkflow
    When I start the order saga "test-saga-<signal>" with payment succeeding on attempt 2 and shipping failure false requiring approval
    And I wait for 1 seconds
    And I add the note "gift wrap" to the order saga "test-saga-<signal>"
    And I query workflow "test-saga-<signal>" with query "get_state"
    And I send signal "<signal>" to workflow "test-saga-<signal>"
    Then the update result should be 1
    And the order saga "test-saga-<signal>" should end <status> after steps <steps> with compensations <compensations>
    Examples:
      | signal  | status      | steps                                                       | compensations                    |
      | approve | completed   | reserve_inventory,charge_payment,ship_order,notify_customer | none                             |
      | cancel  | compensated | reserve_inventory,charge_payment                            | refund_payment,release_inventory |

  Scenario: Order saga update validator rejects a blank note
    Given a worker is started for task queue "test-queue" with OrderSagaWorkflow
    When I start the order saga "test-saga-blank" with payment succeeding on attempt 1 and shipping failure false requiring approval
    And I wait for 1 seconds
    And I try to add a blank note to the order saga "test-saga-blank"
    And I send signal "approve" to workflow "test-saga-blank"
    Then the blank note should be rejected by the update validator
    And the order saga "test-saga-blank" should end completed after steps reserve_inventory,charge_payment,ship_order,notify_customer with compensations none

  Scenario: Order saga starts and updates in one update-with-start request
    Given a worker is started for task queue "test-queue" with OrderSagaWorkflow
    When I add the note "rush" to a new order saga "test-saga-uws" with update-with-start
    Then the update result should be 1
    And the order saga should end completed after steps reserve_inventory,charge_payment,ship_order,notify_customer with compensations none

  Scenario: Send signal to running workflow
    Given a worker is started for task queue "test-queue" with SignalQueryWorkflow
    When I start workflow "SignalQueryWorkflow" with workflow id "test-signal-1"
    And I wait for 1 seconds
    And I send signal "update_counter" with value 5 to workflow "test-signal-1"
    And I send signal "complete" to workflow "test-signal-1"
    Then the workflow "test-signal-1" should complete successfully

  Scenario: Query workflow state during execution
    Given a worker is started for task queue "test-queue" with SignalQueryWorkflow
    When I start workflow "SignalQueryWorkflow" with workflow id "test-query-1"
    And I wait for 1 seconds
    And I query workflow "test-query-1" with query "get_counter"
    Then the query result should be 0

  Scenario: Multiple signals in sequence
    Given a worker is started for task queue "test-queue" with SignalQueryWorkflow
    When I start workflow "SignalQueryWorkflow" with workflow id "test-multi-signal-1"
    And I wait for 1 seconds
    And I send signals to workflow "test-multi-signal-1":
      | signal_name    | value  |
      | update_counter | 5      |
      | update_counter | 10     |
      | set_status     | active |
    And I send signal "complete" to workflow "test-multi-signal-1"
    Then the workflow "test-multi-signal-1" should complete successfully

  Scenario: Signal with complex data
    Given a worker is started for task queue "test-queue" with SignalQueryWorkflow
    When I start workflow "SignalQueryWorkflow" with workflow id "test-complex-signal-1"
    And I wait for 1 seconds
    And I send signal "set_status" with value "processing" to workflow "test-complex-signal-1"
    And I query workflow "test-complex-signal-1" with query "get_status"
    Then the query result should be "processing"

  Scenario: Query before and after signal
    Given a worker is started for task queue "test-queue" with SignalQueryWorkflow
    When I start workflow "SignalQueryWorkflow" with workflow id "test-query-signal-1"
    And I wait for 1 seconds
    And I query workflow "test-query-signal-1" with query "get_counter"
    Then the query result should be 0
    When I send signal "update_counter" with value 15 to workflow "test-query-signal-1"
    And I wait for 1 seconds
    And I query workflow "test-query-signal-1" with query "get_counter"
    Then the query result should be 15

  Scenario: Start worker with workflows and activities
    When I start a worker for task queue "worker-test-queue" with workflows and activities
    Then the worker should be running
    And the worker should have 1 or more registered workflows
    And the worker should have 1 or more registered activities

  Scenario: Multiple workers on different task queues
    When I start a worker for task queue "queue-1" with workflows and activities
    And I start a worker for task queue "queue-2" with workflows and activities
    Then the worker manager should have 2 workers
    And each worker should be on a different task queue

  Scenario: Worker with poller autoscaling and an activity rate limit runs workflows
    Given a Temporal worker manager is configured with poller autoscaling and 50 activities per second
    And a worker is started for task queue "test-queue" with GreetingWorkflow
    When I execute workflow "GreetingWorkflow" with argument "Tuned"
    Then the workflow result should be "Hello, Tuned!"

  Scenario Outline: A worker with eager activity reservations set to <value> reserves <expected> per workflow task
    Given a Temporal worker manager is configured with eager activity reservations set to <value>
    And a worker is started for task queue "test-queue" with GreetingWorkflow
    Then the worker should reserve <expected> eager activities per workflow task
    Examples: Eager activity reservations
      | value | expected |
      | 5     | 5        |
      | none  | 3        |

  Scenario: Worker joins a Worker Deployment version
    When I start a worker for task queue "deployment-queue" in deployment "orders" with build id "v2.0.0"
    Then the worker should be running
    And the worker should have build_id "v2.0.0"

  Scenario: Stop worker gracefully
    When I start a worker for task queue "stop-test-queue" with workflows and activities
    Then the worker should be running
    When I stop the worker
    Then the worker should be stopped

  Scenario: Worker handle reports a run that ended outside the handle
    When I start a worker for task queue "run-ended-queue" with workflows and activities
    Then the worker should be running
    When the worker run ends without the handle
    Then the worker should be stopped
    And the worker should have no run error

  Scenario: Get worker statistics
    When I start a worker for task queue "stats-queue" with workflows and activities
    And I get worker statistics
    Then the worker stats should show worker is running
    And the worker stats should show task queue "stats-queue"

  Scenario: Shutdown all workers
    When I start a worker for task queue "shutdown-queue-1" with workflows and activities
    And I start a worker for task queue "shutdown-queue-2" with workflows and activities
    Then the worker manager should have 2 workers
    When I shutdown all workers
    Then the worker manager should have 0 workers

  Scenario: Concurrent first calls share one Temporal client
    When 5 callers get the client of a new Temporal adapter at once
    Then they should all receive the same client

  Scenario: A Temporal Runtime that cannot be built raises a ConfigurationError
    When I build a Temporal Runtime exporting metrics to "not a url"
    Then building the Temporal Runtime should raise a ConfigurationError

  Scenario: A Temporal Runtime requested again with different settings warns and is reused
    When I request a Temporal Runtime again with different settings
    Then a warning should name the ignored Temporal Runtime settings

  Scenario Outline: An activity raising <error> is <outcome>
    When a base activity raising <error> runs in an activity environment
    Then the activity failure should be <outcome>
    Examples: Activity errors
      | error                      | outcome                  |
      | InvalidArgumentError       | non-retryable            |
      | NotFoundError              | non-retryable            |
      | InternalError              | left to the retry policy |
      | DatabaseDeadlockError      | left to the retry policy |
      | DatabaseSerializationError | left to the retry policy |
      | DatabaseTimeoutError       | left to the retry policy |
      | RateLimitExceededError     | left to the retry policy |
      | ConnectionTimeoutError     | left to the retry policy |

  Scenario Outline: <kind> activity subclasses register under distinct activity names
    When I read the activity names registered for the <kind> activity subclasses
    Then the activity names should be distinct and the later one should be <later_name>
    Examples: Activity kinds
      | kind   | later_name                          |
      | plain  | SecondPlainActivity.execute         |
      | atomic | SecondAtomicActivity.execute_atomic |

  Scenario Outline: A failed activity raising <error> with redaction <redaction> is converted with the intended visibility
    When an activity raising <error> with redaction <redaction> fails and its failure is converted
    Then the converted failure should <visibility> the card number
    Examples: Failure serialisation
      | error                | redaction | visibility  |
      | InvalidArgumentError | off       | not contain |
      | InternalError        | off       | contain     |
      | InternalError        | on        | not contain |

  Scenario Outline: A workflow timeout override of <override> resolves to <resolved>
    When I resolve a workflow timeout override of <override> against a configured 120 seconds
    Then the resolved workflow timeout should be <resolved>
    Examples: Timeout overrides
      | override | resolved |
      | none     | 120      |
      | 30       | 30       |
      | 0        | none     |

  Scenario: A worker configured with ValueError as a failure type fails the workflow at once
    Given a worker is started for task queue "failure-types-queue" that fails workflows on ValueError
    When I execute workflow "ValueErrorWorkflow" on task queue "failure-types-queue"
    Then the workflow execution should fail

  Scenario Outline: Replaying a recorded GreetingWorkflow history with <definition> is <outcome>
    Given a worker is started for task queue "test-queue" with GreetingWorkflow
    When I execute workflow "GreetingWorkflow" with argument "Replay" and workflow id "<workflow_id>"
    And I replay the history of workflow "<workflow_id>" with <definition>
    Then the replay should be <outcome>
    Examples: Workflow definitions
      | definition              | workflow_id     | outcome          |
      | the same definition     | replay-same-1   | deterministic    |
      | a changed activity call | replay-change-1 | nondeterministic |

  Scenario Outline: A <days>-day timer completes at once in a time-skipping environment
    When I run DailyReminderWorkflow for <days> days in a time-skipping test environment
    Then the time-skipping result should be "reminded after <days> days"
    Examples: Timer lengths
      | days |
      | 1    |
      | 30   |

  Scenario: BaseWorkflow schedules activities without a heartbeat timeout by default
    Given a worker is started for task queue "test-queue" with BaseGreetingWorkflow
    When I execute workflow "BaseGreetingWorkflow" with argument "Beat" and workflow id "no-heartbeat-1"
    Then the activities scheduled by workflow "no-heartbeat-1" should have no heartbeat timeout

  Scenario: Workflows started without an ID get a time-ordered UUIDv7
    Given a worker is started for task queue "test-queue" with GreetingWorkflow
    When I start workflow "GreetingWorkflow" with argument "Seven" and no workflow id
    Then the generated workflow id should be a version 7 UUID

  Scenario Outline: Activity cache key is a stable content digest
    When I build the activity cache key for input "<input>"
    Then the activity cache key should be "CacheKeyActivity:<digest>"
    Examples: Cache keys
      | input    | digest                                                           |
      | order-42 | 90140eb1a898639024d3752994bf84b1d40cfe639f70bcbdf7d047bf72274a1d |
      | alice    | 0a50500b2a3435fe7472877eb22d48d47a228e946b0b991ab7402a8d00f6b32d |

  Scenario Outline: The Temporal client option <option> follows <setting>
    When a Temporal adapter is built with <setting> set to <value>
    Then its client option <option> should be <expected>
    Examples: Client options
      | setting            | value  | option           | expected                                                            |
      | CONNECT_TIMEOUT    | 5      | connect_timeout  | 5000 ms                                                             |
      | CONNECT_TIMEOUT    | none   | connect_timeout  | absent                                                              |
      | GRPC_COMPRESSION   | gzip   | grpc_compression | gzip                                              |
      | GRPC_COMPRESSION   | "none" | grpc_compression | identity                                                |
      | GRPC_COMPRESSION   | none   | grpc_compression | absent                                                              |

  Scenario: Listing workflows resumes from the next page token
    Given a worker is started for task queue "page-queue" with GreetingWorkflow
    When I execute workflow "GreetingWorkflow" with argument "first"
    And I execute workflow "GreetingWorkflow" with argument "second"
    Then listing completed "GreetingWorkflow" runs on the queue "page-queue" page by page should give 2 different runs

  Scenario: A workflow class runs with an activity from a provider
    Given a module with a ledger activity provider and a worker for the order workflows
    When I run the OrderWorkflow for order "o-1" with items "tea, rice"
    Then the workflow result should be "charged o-1 for 2 items"

  Scenario: A child workflow is started by its custom name
    Given a module with a ledger activity provider and a worker for the order workflows
    When I execute workflow "order.parent" with argument "o-2"
    Then the workflow result should be "child o-2"

  Scenario: A transactional activity runs in the transaction of the runner it is given
    When a transactional activity is run on the "reporting" database with withTransactionRunner
    Then only the "reporting" runner should have been used

  Scenario: A prebuilt bundle keeps the workflow settings it was built with
    Given a worker is started for task queue "test-queue" with a bundle built with an execution timeout of 42 seconds
    When I execute workflow "Defaults" on task queue "test-queue"
    Then the workflow result should be the number 42

