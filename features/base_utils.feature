Feature: Base Utilities
  As a developer
  I want a deterministic JSON string for any value
  So that equal values always produce equal cache keys and signatures

  The remaining ArchiPy utility features have no ArchiNest counterpart because packages/core has no such helpers: singleton_metaclass, datetime_utils (including the Iran holiday lookup), string_utils (Persian text normalization and masking) and app_utils (FastAPI, gRPC, uvicorn, CORS, GZip, TrustedHost, HTTPS redirect and server-sent events setup).

  Mirrors ArchiPy base_utils.feature. Not applicable from ArchiPy base_utils.feature: sanitizing Iranian phone and landline numbers (4 examples), validating a correct and an incorrect Iranian mobile number, landline number and national code (6 scenarios), and rejecting malformed or repeated-digit national codes (1 outline), because packages/core has no phone or national code helpers.
  ArchiNest keeps the JSON scenarios of stableStringify, the helper behind the TtlCache keys, which ArchiPy does not have.
  Object keys are sorted recursively, maps become objects with sorted keys, sets become sorted lists of strings and bigint values become strings with an n suffix.

  Scenario Outline: Object keys are ordered at every depth
    When I stringify the value <value> stably
    Then the stable string is <expected>

    Examples: Objects
      | value                                | expected                             |
      | {"b": 1, "a": {"d": 1, "c": 2}}      | {"a":{"c":2,"d":1},"b":1}            |
      | {"z": [{"y": 1, "x": 2}], "a": null} | {"a":null,"z":[{"x":2,"y":1}]}       |
      | []                                   | []                                   |
      | {}                                   | {}                                   |
      | "text"                               | "text"                               |
      | 5                                    | 5                                    |
      | null                                 | null                                 |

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
