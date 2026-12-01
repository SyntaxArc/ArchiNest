Feature: Base DTOs and entities
  As a developer
  I want a validated DTO base and an entity base with identity and timestamps
  So that every domain object follows the same construction and validation rules

  ArchiPy has no feature file for its BaseDTO and BaseEntity, so the scenarios follow the ArchiNest unit specs and the validation behaviour described in ARCHITECTURE.md.
  BaseDto validation whitelists properties and forbids unknown ones, and reports every violation in the details of an InvalidArgumentError.
  Entities are immutable value holders built from their props; UpdatableEntity adds updatedAt and DeletableEntity adds deletedAt and isDeleted.

  Scenario: A DTO is built from a plain object with its defaults applied
    When I build the sample DTO from the payload {"email": "a@b.co"}
    Then the built DTO is an instance of the sample DTO
    And the validated DTO has "name" equal to "anonymous"
    And the validated DTO has "email" equal to "a@b.co"

  Scenario: Building does not validate
    When I build the sample DTO from the payload {"email": "nope"}
    Then the operation should succeed
    And the validated DTO has "email" equal to "nope"

  Scenario: A DTO serializes to a plain object
    When I build the sample DTO from the payload {"email": "a@b.co", "name": "n"}
    Then the plain form of the DTO has "email" equal to "a@b.co"
    And the plain form of the DTO has "name" equal to "n"
    And the JSON form of the DTO is {"email":"a@b.co","name":"n"}

  Scenario: A valid payload passes validation
    When I validate the sample DTO from the payload {"email": "a@b.co"}
    Then the operation should succeed
    And the validated DTO has "email" equal to "a@b.co"

  Scenario: An invalid payload is reported as an InvalidArgumentError
    When I validate the sample DTO from the payload {"email": "nope"}
    Then the operation should fail with InvalidArgumentError
    And the error code should be "INVALID_ARGUMENT"
    And the error status should be 400
    And the DTO violations include "email must be an email"

  Scenario: Unknown properties are rejected
    When I validate the sample DTO from the payload {"email": "a@b.co", "extra": 1}
    Then the operation should fail with InvalidArgumentError
    And the DTO violations include "property extra should not exist"

  Scenario: The violations of nested objects are reported
    When I validate the nested sample DTO from the payload {"address": {"zip": "x"}}
    Then the operation should fail with InvalidArgumentError
    And the DTO violations include "zip must be an integer number"

  Scenario: A nested object is built as its own DTO class
    When I validate the nested sample DTO from the payload {"address": {"zip": 12345}}
    Then the validated DTO has "address.zip" equal to 12345
    And the nested address is an instance of the address DTO

  Scenario: The validation pipe defaults are strict
    Then the DTO validation defaults whitelist, forbid unknown properties and transform

  Scenario Outline: A <kind> entity exposes what it was built with
    Given a <kind> entity built with a deletion timestamp of <deleted>
    Then the entity identity is "11111111-1111-4111-8111-111111111111"
    And the entity creation timestamp is "2026-01-01T00:00:00.000Z"
    And the entity <has_updated> an update timestamp
    And the entity deletion state is <is_deleted>

    Examples: Entity kinds
      | kind       | deleted    | has_updated | is_deleted |
      | base       | none       | does not carry| not-applicable |
      | updatable  | none       | carries     | not-applicable |
      | deletable  | none       | carries     | false      |
      | deletable  | 2026-02-01 | carries     | true       |
