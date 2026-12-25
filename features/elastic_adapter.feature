@needs-elasticsearch
Feature: Elasticsearch Operations Testing
  As a developer
  I want to test Elasticsearch operations using the adapter pattern
  So that I can ensure proper interaction with the Elasticsearch cluster through our standardized interface

  Mirrors ArchiPy features/elastic_adapter.feature. ArchiPy sync and async cases are one case here. A response is the
  reply body, so a missing document is reported by its found flag instead of a status line. Spans come from the
  client itself and carry db.system.

  Background:
    Given an Elasticsearch cluster is running
    And document type "test-doc" is configured for index "test-index"

  Scenario: Index a new document
    Given a valid Elasticsearch client connection
    And index "test-index" exists
    When I index a document with id "1" and content '{"title": "Test Document", "content": "This is a test"}' into "test-index"
    Then the indexing operation should succeed
    And the document should be retrievable by id "1" from "test-index"

  Scenario: Search for documents
    Given a valid Elasticsearch client connection
    And index "test-index" exists
    And a document exists in "test-index" with id "1" and content '{"title": "Test Document", "content": "This is a test"}'
    When I search for "Test Document" in "test-index"
    Then the search should return at least 1 hit
    And the hit should contain field "title" with value "Test Document"

  Scenario: Update a document
    Given a valid Elasticsearch client connection
    And index "test-index" exists
    And a document exists in "test-index" with id "1" and content '{"title": "Test Document", "content": "This is a test"}'
    When I update document "1" in "test-index" with content '{"doc": {"title": "Updated Document", "content": "This is an update"}}'
    Then the update operation should succeed
    And the document should reflect the updated content when retrieved

  Scenario: Delete a document
    Given a valid Elasticsearch client connection
    And index "test-index" exists
    And a document exists in "test-index" with id "1" and content '{"title": "Test Document", "content": "This is a test"}'
    When I delete document "1" from "test-index"
    Then the delete operation should succeed
    And the document should not exist when searched for

  Scenario: Create a new index
    Given a valid Elasticsearch client connection
    When I create index "new-test-index" with 1 shard and 1 replica
    Then the index creation should succeed
    And index "new-test-index" should exist in the cluster

  Scenario: Delete an index
    Given a valid Elasticsearch client connection
    And index "temp-index" exists
    When I delete index "temp-index"
    Then the index deletion should succeed
    And index "temp-index" should not exist in the cluster

  Scenario: Perform bulk operations
    Given a valid Elasticsearch client connection
    And index "test-index" exists
    And a document exists in "test-index" with id "1" and content '{"title": "Test Document", "content": "This is a test"}'
    When I perform a bulk operation with:
      | action | id | index      | document                                |
      | index  | 2  | test-index | {"title": "Doc 2", "content": "Second"} |
      | index  | 3  | test-index | {"title": "Doc 3", "content": "Third"}  |
      | update | 1  | test-index | {"doc": {"content": "Bulk updated"}}    |
      | delete | 2  | test-index |                                         |
    Then the bulk operation should succeed
    And all operations should be reflected in the index

  Scenario: Scan documents
    Given a valid Elasticsearch client connection
    And index "test-index" exists
    And a document exists in "test-index" with id "scan-1" and content '{"title": "Scan Target", "content": "scan me"}'
    And a document exists in "test-index" with id "scan-2" and content '{"title": "Scan Target", "content": "scan me too"}'
    When I scan "test-index" for query "Scan Target"
    Then the scan should return at least 2 hits

  Scenario: Search with a query body and keyword fields
    Given a valid Elasticsearch client connection
    And index "test-index" exists
    And a document exists in "test-index" with id "kw-1" and content '{"title": "Keyword Doc", "content": "one"}'
    And a document exists in "test-index" with id "kw-2" and content '{"title": "Keyword Doc", "content": "two"}'
    When I search "test-index" for "Keyword Doc" with size 1 as a keyword argument
    Then no Elasticsearch deprecation warning should be raised
    And the search should return at most 1 hit
    And the search query passed to the adapter should be unchanged

  Scenario: Create an index with a body and keyword fields
    Given a valid Elasticsearch client connection
    When I create index "kw-index" with settings in the body and mappings as a keyword argument
    Then no Elasticsearch deprecation warning should be raised
    And the index creation should succeed
    And index "kw-index" should exist in the cluster

  Scenario Outline: Apply client options from the config
    Given an Elasticsearch config with "<field>" set to "<value>"
    And an Elasticsearch config with "SNIFF_BEFORE_REQUESTS" set to "<sniff>"
    When I create the Elasticsearch adapter from that config
    Then the client should apply "<field>" as "<value>"

    Examples:
      | field                      | value              | sniff |
      | NODE_SELECTOR_CLASS        | random             | false |
      | DEAD_NODE_BACKOFF_FACTOR   | 2.5                | false |
      | MIN_DELAY_BETWEEN_SNIFFING | 42.0               | true  |
      | BEARER_AUTH                | tok-1              | false |
      | OPAQUE_ID                  | req-7              | false |
      | HEADERS                    | X-Team=core        | false |
      | SSL_VERSION                | TLSv1_3            | false |
      | CLOUD_ID                   | abc123.example.com | false |

  Scenario: Ignore configured status codes
    Given an Elasticsearch config with "IGNORE_STATUS" set to "404"
    When I create the Elasticsearch adapter from that config
    And I get a missing document through that adapter
    Then no Elasticsearch error should be raised
    And the Elasticsearch response status should be 404

  Scenario: Missing documents raise ArchiPy errors
    Given index "test-index" exists
    When I create the Elasticsearch adapter from that config
    And I get a missing document through that adapter
    Then the Elasticsearch error kind should be "ArchiPy NotFoundError"

  Scenario Outline: Disable retries only for non-idempotent calls
    Given a valid Elasticsearch client connection
    And index "test-index" exists
    When I <operation> through an adapter that records retry options
    Then retries should be <state> for that call

    Examples:
      | operation                      | state    |
      | index a document without an id | disabled |
      | index a document with an id    | enabled  |
      | run a scripted update          | disabled |
      | run a plain update             | enabled  |

  Scenario: Close the adapter
    Given a valid Elasticsearch client connection
    When I close the adapter
    Then the adapter should be closed

  Scenario: Connect with authenticated user
    Given an Elasticsearch cluster with security enabled
    When I connect with username "elastic-user" and password "elastic-pass"
    Then the Elasticsearch connection should be successful
    And I should be able to perform operations on the cluster

  Scenario: Elasticsearch requests emit spans
    Given adapter spans are exported to the collector
    When I index and search a document through the Elasticsearch adapter
    Then the collector should have a span with attribute "db.system" containing "elasticsearch"

  Scenario: Bulk in chunks reports failed items without raising
    Given index "test-bulk-chunks" exists
    When I bulk create the same document twice in chunks of 1 without raising
    Then one bulk item should be reported as failed
