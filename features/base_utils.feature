Feature: Base Utilities

  Mirrors ArchiPy base_utils.feature. BaseUtils has the Iranian phone, landline and national code helpers. The errors carry the rejected value in their details, and the Persian messages of ArchiPy come from the message catalogue through localizeError. The scenarios of stableStringify, the helper behind the TtlCache keys, follow: object keys are sorted recursively, maps become objects with sorted keys, sets become sorted lists of strings and bigint values become strings with an n suffix.

  Scenario Outline: Sanitize Iranian phone and landline numbers
    Given an input phone number "<input_number>"
    When the phone number is sanitized
    Then the sanitized output should be "<expected_output>"

    Examples:
      | input_number   | expected_output |
      | +989123456789  | 09123456789     |
      | 00989123456789 | 09123456789     |
      | 912-345-6789   | 09123456789     |
      | 021-12345678   | 02112345678     |

  Scenario: Validate a correct Iranian mobile number
    Given a valid mobile phone number "09123456789"
    When the phone number is validated
    Then the validation should succeed

  Scenario: Validate an invalid Iranian mobile number
    Given an invalid mobile phone number "08123456789"
    When the phone number validation is attempted
    Then an error message "شماره تلفن همراه ایران نامعتبر است: ۰۸۱۲۳۴۵۶۷۸۹" should be raised

  Scenario: Validate a correct Iranian landline number
    Given a valid landline phone number "02112345678"
    When the landline number is validated
    Then the validation should succeed

  Scenario: Validate an incorrect Iranian landline number
    Given an invalid landline phone number "04123"
    When the landline number validation is attempted
    Then an error message "شماره تلفن ثابت ایران نامعتبر است: ۰۴۱۲۳" should be raised

  Scenario: Validate a correct Iranian national code
    Given a valid national code "1234567891"
    When the national code is validated
    Then the validation should succeed

  Scenario: Validate an incorrect Iranian national code
    Given an invalid national code "1234567890"
    When the national code validation is attempted
    Then an error message "فرمت کد ملی وارد شده اشتباه است: ۱۲۳۴۵۶۷۸۹۰" should be raised

  Scenario Outline: Malformed or repeated-digit national codes are rejected
    Given an invalid national code "<code>"
    When the national code is validated
    Then the validation should fail

    Examples:
      | code       |
      | 12345abcde |
      | 0000000000 |
      | 1111111111 |
      | ۱۲۳۴۵۶۷۸۹۱ |

  Scenario Outline: Object keys are ordered at every depth
    When I stringify the value <value> stably
    Then the stable string is <expected>

    Examples: Objects
      | value                                | expected                       |
      | {"b": 1, "a": {"d": 1, "c": 2}}      | {"a":{"c":2,"d":1},"b":1}      |
      | {"z": [{"y": 1, "x": 2}], "a": null} | {"a":null,"z":[{"x":2,"y":1}]} |
      | []                                   | []                             |
      | {}                                   | {}                             |
      | "text"                               | "text"                         |
      | 5                                    | 5                              |
      | null                                 | null                           |

  Scenario: Arrays keep their order
    When I stringify the value [3, 1, 2] stably
    Then the stable string is [3,1,2]

  Scenario: Insertion order does not change the result
    When I stringify the value {"a": 1, "b": 2} stably
    And I stringify the value {"b": 2, "a": 1} stably
    Then the two stable strings are identical

  Scenario: Bigint values are encoded as strings
    When I stringify a list holding the bigint 9007199254740993
    Then the stable string is ["9007199254740993n"]

  Scenario: Maps are sorted by key
    When I stringify a map with the entries [["b", 1], ["a", 2]]
    Then the stable string is {"a":2,"b":1}

  Scenario: Sets are sorted as strings
    When I stringify a set of [3, 1, 2]
    Then the stable string is ["1","2","3"]

  Scenario: Dates keep their ISO form
    When I stringify an object holding the date "2026-01-02T03:04:05.000Z"
    Then the stable string is {"at":"2026-01-02T03:04:05.000Z"}

  Scenario: Maps nested in objects are sorted too
    When I stringify an object holding a map with the entries [["y", 1], ["x", 2]]
    Then the stable string is {"m":{"x":2,"y":1}}
