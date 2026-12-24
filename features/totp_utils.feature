Feature: TOTPUtils functionality
  Mirrors ArchiPy totp_utils.feature: a secret is base32 or raw text. ArchiNest adds scenarios for the verification window, the code length and the period, provisioning URIs, base32 and the settings checks.

  Scenario: Generate TOTP with valid secret
    Given a valid secret "12345678901234567890"
    When a TOTP is generated
    Then a TOTP code is returned
    And an expiration time is provided

  Scenario: Verify TOTP with valid code
    Given a valid secret "12345678901234567890"
    And a TOTP code is generated
    When the TOTP code is verified
    Then the TOTP verification should succeed

  Scenario: Verify TOTP with invalid code
    Given a valid secret "12345678901234567890"
    And an invalid TOTP code "000000"
    When the invalid TOTP code is verified
    Then the TOTP verification should fail

  Scenario: Generate secret key
    When a secret key is generated
    Then a secret key is returned

  Scenario: Reject a code shorter than the configured length
    Given a valid secret "12345678901234567890"
    When the TOTP code "5" is checked
    Then the code check reports not valid

  Scenario: Reject a code longer than the configured length
    Given a valid secret "12345678901234567890"
    When the TOTP code "00000000" is checked
    Then the code check reports not valid

  Scenario: Reject a code written with non-ASCII digits
    Given a valid secret "12345678901234567890"
    When the TOTP code "٣٣٣٣٣٣" is checked
    Then the code check raises InvalidTokenError

  Scenario Outline: RFC 6238 vector is produced for raw and base32 secrets
    Given a valid secret "<secret>"
    And the current epoch time is <seconds>
    When a TOTP is generated
    Then the TOTP code is "<code>"
    And the TOTP code verifies

    Examples:
      | secret                           | seconds    | code   |
      | 12345678901234567890             | 59         | 287082 |
      | GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ | 59         | 287082 |
      | 12345678901234567890             | 1111111109 | 081804 |
      | GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ | 1111111111 | 050471 |
      | 12345678901234567890             | 1234567890 | 005924 |
      | GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ | 2000000000 | 279037 |

  Scenario: A secret produced by the generator round-trips
    When a secret key is generated
    And a TOTP is generated from the generated secret key
    Then the TOTP code verifies

  Scenario: A replay guard accepts a code the first time it is used
    Given a valid secret "12345678901234567890"
    And a TOTP code is generated
    And a replay guard that remembers used time steps
    When the TOTP code is verified with the replay guard
    Then the TOTP verification should succeed
    And the replay guard was asked about 1 time step

  Scenario: A replay guard rejects a code that was already used
    Given a valid secret "12345678901234567890"
    And a TOTP code is generated
    And a replay guard that remembers used time steps
    When the TOTP code is verified with the replay guard
    And the TOTP code is verified with the replay guard
    Then the TOTP verification should fail
    And the replay guard was asked about 2 time steps

  Scenario: A replay guard is not consulted for an invalid code
    Given a valid secret "12345678901234567890"
    And an invalid TOTP code "000000"
    And a replay guard that remembers used time steps
    When the invalid TOTP code is verified with the replay guard
    Then the TOTP verification should fail
    And the replay guard was asked about 0 time steps

  Scenario: The reported expiry never outlives the verification window
    Given a valid secret "12345678901234567890"
    When a TOTP is generated
    Then the expiration is no later than the verification window allows

  Scenario: Generating a secret key without a configured master key raises InvalidArgumentError
    When a secret key is generated without a TOTP master key
    Then the secret key generation raises InvalidArgumentError

  Scenario Outline: A code from <offset> periods away is <outcome> with a window of <window>
    Given a valid secret "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"
    And the current epoch time is 1111111109
    And the TOTP window is <window>
    And a TOTP code generated <offset> periods from the current time
    When the TOTP code is verified
    Then the TOTP verification should <outcome>

    Examples: Verification windows
      | offset | window | outcome |
      | 0      | 0      | succeed |
      | -1     | 0      | fail    |
      | 1      | 0      | fail    |
      | -1     | 1      | succeed |
      | 1      | 1      | succeed |
      | -2     | 1      | fail    |
      | 2      | 1      | fail    |
      | -2     | 2      | succeed |

  Scenario Outline: A code of <digits> digits is produced when configured
    Given a valid secret "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"
    And the TOTP digits are <digits>
    And the current epoch time is 59
    When a TOTP is generated
    Then the TOTP code has <digits> digits
    And the TOTP code verifies

    Examples: Digit counts
      | digits |
      | 6      |
      | 7      |
      | 8      |

  Scenario: The eight digit code matches the RFC 6238 value
    Given a valid secret "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"
    And the TOTP digits are 8
    And the current epoch time is 59
    When a TOTP is generated
    Then the TOTP code is "94287082"

  Scenario: A longer period keeps the code stable
    Given a valid secret "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"
    And the TOTP period is 60 seconds
    When a TOTP is generated at 120 seconds and at 170 seconds
    Then both TOTP codes are equal

  Scenario: The provisioning URI describes the account
    Given a valid secret "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"
    And the TOTP issuer is "Archi Nest"
    When a provisioning URI is built for the account "alice@example.com"
    Then the provisioning URI uses the label "Archi%20Nest:alice%40example.com"
    And the provisioning URI carries the parameters
      | secret    | GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ |
      | issuer    | Archi Nest                       |
      | algorithm | SHA1                             |
      | digits    | 6                                |
      | period    | 30                               |

  Scenario: The provisioning URI works without an issuer
    Given a valid secret "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"
    When a provisioning URI is built for the account "alice"
    Then the provisioning URI uses the label "alice"
    And the provisioning URI has no issuer parameter

  Scenario: An explicit issuer overrides the configured one
    Given a valid secret "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"
    And the TOTP issuer is "Configured"
    When a provisioning URI is built for the account "alice" with the issuer "Explicit"
    Then the provisioning URI uses the label "Explicit:alice"

  Scenario Outline: Base32 encoding round-trips <text>
    When the text "<text>" is base32 encoded and decoded
    Then the decoded text is "<text>"

    Examples: Texts
      | text       |
      | f          |
      | fo         |
      | foo        |
      | foobar     |
      | 1234567890 |

  Scenario: Base32 encoding follows RFC 4648
    When the text "foobar" is base32 encoded
    Then the base32 text is "MZXW6YTBOI"

  Scenario Outline: A TOTP setting <field> of <value> is rejected
    When a TOTP setting "<field>" is set to "<value>"
    Then the configuration is rejected

    Examples: Invalid settings
      | field               | value |
      | LENGTH              | 5     |
      | LENGTH              | 9     |
      | TIME_STEP           | 0     |
      | VERIFICATION_WINDOW | -1    |
      | HASH_ALGORITHM      | MD5   |
