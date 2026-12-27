Feature: User registration

  A user service on PostgreSQL and Redis, driven through its HTTP API.

  Scenario: Register a user
    When I register a user with username "ada" and email "ada@example.com"
    Then the response status is 201
    And the response has username "ada"

  Scenario: A username can be registered once
    Given a registered user "ada"
    When I register a user with username "ada" and email "other@example.com"
    Then the response status is 409
    And the error code is "USER_ALREADY_EXISTS"

  Scenario: An invalid email is rejected
    When I register a user with username "ada" and email "not-an-email"
    Then the response status is 422
    And the error code is "VALIDATION_ERROR"

  Scenario: Read a registered user
    Given a registered user "ada"
    When I read that user
    Then the response status is 200
    And the response has username "ada"
    And that user is cached

  Scenario: A user that was read once comes from the cache
    Given a registered user "ada"
    And I read that user
    When the users table is emptied
    And I read that user
    Then the response status is 200
    And the response has username "ada"

  Scenario: An unknown user is not found
    When I read the user "0d6f6a26-7c66-4b73-9c3b-6d1f0a8f3a11"
    Then the response status is 404
    And the error code is "USER_NOT_FOUND"

  Scenario: Search by username
    Given a registered user "ada"
    And a registered user "grace"
    When I search users with username "grace"
    Then the response status is 200
    And the search returns 1 user
    And the first user found is "grace"
