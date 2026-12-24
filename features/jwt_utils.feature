Feature: JWT Utilities
  Mirrors ArchiPy jwt_utils.feature. The settings are AUTH.SECRET_KEY and the AUTH.JWT section, the subject is passed to createToken on its own, so "empty data" is an empty subject. ArchiNest adds scenarios for RS, PS and ES keys, other signing keys, issuers and audiences, tampering and the unsigned none algorithm.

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
    When an access token is created with the additional claim "<claim>"
    Then a token claims error should be raised

    Examples:
      | claim         |
      | sub           |
      | type          |
      | token_version |
      | iss           |
      | aud           |
      | jti           |

  Scenario: Clock skew within the configured leeway is tolerated
    Given a valid user UUID
    And an access token that expired 5 seconds ago
    When the token is decoded with a leeway of 30 seconds
    Then the decoded payload should be valid

  Scenario: Clock skew beyond the configured leeway is rejected
    Given a valid user UUID
    And an access token that expired 60 seconds ago
    When the token is decoded with a leeway of 30 seconds
    Then a TokenExpiredError should be raised

  Scenario: The unsigned none algorithm cannot be used to sign
    Given a valid user UUID
    When an access token is created with the signing algorithm "none"
    Then a token claims error should be raised

  Scenario: An empty required token type is still enforced
    Given a valid user UUID
    And a valid access token
    When the token is decoded requiring an empty token type
    Then an InvalidTokenError should be raised

  Scenario: A negative leeway is rejected by the configuration
    When an authentication setting "JWT__LEEWAY" is set to "-1"
    Then the configuration is rejected

  Scenario Outline: A signing key shorter than the HMAC algorithm requires is refused
    Given a valid user UUID
    When an access token is created with a <length> byte signing key and the algorithm "<algorithm>"
    Then a token claims error should be raised

    Examples:
      | length | algorithm |
      | 31     | HS256     |
      | 47     | HS384     |
      | 63     | HS512     |

  Scenario Outline: A signing key of the required HMAC length works
    Given a valid user UUID
    When an access token is created with a <length> byte signing key and the algorithm "<algorithm>"
    Then no token error is raised

    Examples:
      | length | algorithm |
      | 32     | HS256     |
      | 48     | HS384     |
      | 64     | HS512     |

  Scenario Outline: A token signed with a private key is verified with the public key and <algorithm>
    Given a valid user UUID
    When an access token is signed with a private key and the algorithm "<algorithm>"
    And the token is decoded
    Then the decoded payload should be valid

    Examples:
      | algorithm |
      | RS256     |
      | PS256     |
      | ES256     |

  Scenario: A short signing key is also refused when decoding
    Given a valid user UUID
    And a valid access token
    When the token is decoded with a 8 byte signing key
    Then a token claims error should be raised

  Scenario: A token issued under an older token version is refused
    Given a valid user UUID
    And a valid access token
    When the token is decoded after the configured token version changes
    Then an InvalidTokenError should be raised

  Scenario: A token for another audience is refused
    Given a valid user UUID
    And a valid access token
    When the token is decoded after the configured audience changes
    Then an InvalidTokenError should be raised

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
      | a valid subject     | succeed |
      | a missing subject   | fail    |
      | an empty subject    | fail    |
      | a numeric subject   | fail    |
      | a malformed subject | fail    |

  Scenario: The token expiry is the expiry claim of the token
    Given a valid user UUID
    And a valid access token
    When the token expiry is read
    Then the expiry should match the expiry claim

  Scenario: The token expiry of an invalid token is refused
    Given an invalid token
    When the token expiry is read
    Then an InvalidTokenError should be raised

  Scenario: A token created with its own expiry is accepted
    Given a valid user UUID
    And a token created with an expiry of 300 seconds
    When the token is decoded
    Then the decoded payload should be valid

  Scenario Outline: A token is not created from <case>
    Given a valid user UUID
    When a token is created from <case>
    Then a token claims error should be raised

    Examples: Invalid inputs
      | case              |
      | empty data        |
      | a zero expiry     |
      | a negative expiry |

  Scenario: The configured lifetimes decide the expiry of access and refresh tokens
    Given a valid user UUID
    And the access token lifetime is 120 seconds and the refresh token lifetime is 7200 seconds
    When an access token and a refresh token are created
    Then the access token should live about 120 seconds and the refresh token about 7200 seconds

  Scenario: A missing signing key is refused
    When JWT utilities are built without a signing key
    Then a token claims error should be raised

  Scenario Outline: An authentication setting <field> of <value> is rejected
    When an authentication setting "<field>" is set to "<value>"
    Then the configuration is rejected

    Examples: Invalid settings
      | field                         | value |
      | SECRET_KEY                    | short |
      | JWT__ACCESS_TOKEN_EXPIRES_IN  | 0     |
      | JWT__REFRESH_TOKEN_EXPIRES_IN | -5    |
      | JWT__ALGORITHM                | none  |
