Feature: JWT Utilities
  Mirrors ArchiPy jwt_utils.feature. ArchiNest signs HS256 only, so the ArchiPy scenarios about leeway, token version, algorithm choice and signing key length by algorithm are replaced by scenarios for the issuer, the signing key, the unsigned none algorithm and the identity claims that ArchiNest does protect.
  Not applicable from ArchiPy: the additional claims token_version, aud and jti (only sub, type and iss are reserved), clock skew leeway (2 scenarios) and the negative leeway setting, the empty required token type, the HMAC key length scenarios (the signing key must be at least 32 characters instead), the token version scenario, the malformed subject (the subject is not required to be a UUID), and the token creation refusals for empty data, a zero expiry and a negative expiry (a negative expiry gives an expired token here).

  Scenario: Generate an access token
    Given a valid user UUID
    When an access token is created
    Then a JWT token should be returned

  Scenario: Generate a refresh token
    Given a valid user UUID
    When a refresh token is created
    Then a JWT token should be returned

  Scenario: Decode a valid access token
    Given a valid user UUID
    And a valid access token
    When the token is decoded
    Then the decoded payload should be valid

  Scenario: Decode a valid refresh token
    Given a valid user UUID
    And a valid refresh token
    When the token is decoded
    Then the decoded payload should be valid

  Scenario: Expired token should not be valid
    Given a valid user UUID
    And an expired access token
    When the token is decoded
    Then a TokenExpiredError should be raised

  Scenario: Invalid token should not be accepted
    Given a valid user UUID
    And an invalid token
    When the token is decoded
    Then an InvalidTokenError should be raised

  Scenario Outline: Additional claims cannot redefine identity claims
    Given a valid user UUID
    And an issuer "archinest-tests" is configured
    When an access token is created with the additional claim "<claim>" set to "<value>"
    Then the decoded "<claim>" claim should keep its issued value

    Examples:
      | claim | value    |
      | sub   | attacker |
      | type  | refresh  |
      | iss   | forged   |

  Scenario: Additional claims are carried in the token
    Given a valid user UUID
    When an access token is created with the additional claim "role" set to "admin"
    And the token is decoded
    Then the decoded payload should contain the claim "role" with value "admin"

  Scenario: A token signed with another key is refused
    Given a valid user UUID
    And a valid access token
    When the token is decoded with a different signing key
    Then an InvalidTokenError should be raised

  Scenario: A tampered token is refused
    Given a valid user UUID
    And a valid access token
    And the token payload is tampered with
    When the token is decoded
    Then an InvalidTokenError should be raised

  Scenario: The unsigned none algorithm is refused
    Given a valid user UUID
    And an unsigned token using the none algorithm
    When the token is decoded
    Then an InvalidTokenError should be raised

  Scenario: A token from another issuer is refused
    Given a valid user UUID
    And an issuer "archinest-tests" is configured
    And a valid access token issued by "someone-else"
    When the token is decoded
    Then an InvalidTokenError should be raised

  Scenario: A token carries the configured issuer
    Given a valid user UUID
    And an issuer "archinest-tests" is configured
    And a valid access token
    When the token is decoded
    Then the decoded payload should be issued by "archinest-tests"

  Scenario Outline: A <kind> token is checked against the token type that is required
    Given a valid user UUID
    And a valid <kind> token
    When the token is verified as a <required> token
    Then the JWT verification should <outcome>

    Examples: Token type checks
      | kind    | required | outcome |
      | access  | access   | succeed |
      | refresh | refresh  | succeed |
      | access  | refresh  | fail    |
      | refresh | access   | fail    |

  Scenario Outline: The user UUID is read from the subject claim of <case>
    Given a valid user UUID
    When the user UUID is extracted from <case>
    Then the extraction should <outcome>

    Examples: Subject claims
      | case              | outcome |
      | a valid subject   | succeed |
      | a missing subject | fail    |
      | an empty subject  | fail    |
      | a numeric subject | fail    |

  Scenario: The token expiry is the expiry claim of the token
    Given a valid user UUID
    And a valid access token
    When the token expiry is read
    Then the expiry should match the expiry claim

  Scenario: The token expiry of an invalid token is refused
    Given an invalid token
    When the token expiry is read
    Then an InvalidTokenError should be raised

  Scenario Outline: A token created with an expiry of <seconds> seconds is <outcome>
    Given a valid user UUID
    And a token created with an expiry of <seconds> seconds
    When the token is decoded
    Then the token should be <outcome>

    Examples: Custom expiry
      | seconds | outcome  |
      | 300     | accepted |
      | -10     | expired  |

  Scenario: The configured lifetimes decide the expiry of access and refresh tokens
    Given a valid user UUID
    And the access token lifetime is 120 seconds and the refresh token lifetime is 7200 seconds
    When an access token and a refresh token are created
    Then the access token should live about 120 seconds and the refresh token about 7200 seconds

  Scenario: A missing signing key is refused
    When JWT utilities are built without a signing key
    Then an InvalidTokenError should be raised

  Scenario Outline: An authentication setting <field> of <value> is rejected
    When an authentication setting "<field>" is set to "<value>"
    Then the configuration is rejected

    Examples: Invalid settings
      | field                            | value  |
      | JWT_SECRET_KEY                   | short  |
      | ACCESS_TOKEN_EXPIRES_IN_SECONDS  | 0      |
      | REFRESH_TOKEN_EXPIRES_IN_SECONDS | -5     |
