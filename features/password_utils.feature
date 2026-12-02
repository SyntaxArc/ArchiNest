Feature: Password Utilities
  Mirrors ArchiPy password_utils.feature. ArchiNest hashes with scrypt instead of PBKDF2, so the hash scheme scenarios describe scrypt.
  Not applicable from ArchiPy: the four legacy hash scenarios (legacy format without a scheme prefix, legacy hash with the configured, former default and a different password), because ArchiNest never had a legacy hash format.

  Scenario: Hash a password successfully
    Given a password "SecureP@ss123"
    When the password is hashed
    Then a hashed password should be returned

  Scenario: Verify a correct password
    Given a password "SecureP@ss123"
    And the password is hashed
    When the password is verified
    Then the verification should succeed

  Scenario: Verify an incorrect password
    Given a password "SecureP@ss123"
    And the password is hashed
    When a different password "WrongPass123" is verified
    Then the verification should fail

  Scenario: Validate a strong password
    Given a password "StrongP@ssword1!"
    When the password is validated
    Then the password validation should succeed

  Scenario: Fail validation on a weak password
    Given a password "weak"
    When the password is validated
    Then the password validation should fail

  Scenario: Generate a secure password
    When a secure password is generated
    Then the generated password should meet security requirements

  Scenario: Prevent reusing an old password
    Given a password history containing "OldP@ssword1"
    When a user attempts to reuse "OldP@ssword1" as a new password
    Then the password validation should fail with an error message

  Scenario: Hashes record their own algorithm and cost
    Given a password "SecureP@ss123"
    When the password is hashed
    Then the stored hash uses the "scrypt" scheme with the configured cost

  Scenario: A hash still verifies after the cost setting changes
    Given a password "SecureP@ss123"
    And the password is hashed
    When the password is verified with the cost setting changed to 1024
    Then the verification should succeed

  Scenario Outline: Malformed stored hashes are rejected without raising
    Given a password "SecureP@ss123"
    And a stored hash "<stored>"
    When the password is verified
    Then the verification should fail

    Examples:
      | stored                       |
      | scrypt$abc$8$1$AAAA$AAAA     |
      | scrypt$0$8$1$AAAA$AAAA       |
      | scrypt$1024$8$1$AAAA         |
      | pbkdf2_sha256$1000$AAAA$AAAA |
      | not-a-hash                   |

  Scenario: A history size of zero disables the history check
    Given a password history containing "OldP@ssword1"
    And the password history size is 0
    When a user attempts to reuse "OldP@ssword1" as a new password
    Then the password validation should succeed

  Scenario: A negative password history size is rejected by the configuration
    When an authentication configuration is built with a password history size of -1
    Then the configuration is rejected
