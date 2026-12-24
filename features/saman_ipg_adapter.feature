@unit @ipg @saman
Feature: Saman Shaparak payment gateway adapter
  Mirrors ArchiPy saman_ipg_adapter.feature against an in-process gateway over HTTP. ArchiPy's sync and async twins are one adapter, so the kinds are classic and Neo-PG. SOCKS proxies are not supported. A configuration loaded from the environment replaces the global configuration, and closing the module replaces the context manager.

  Scenario Outline: Initiate a payment and receive a token
    Given a <kind> Saman adapter with terminal "13579"
    And the Saman "token" endpoint answers 200 with JSON:
      """
      {
        "status": 1,
        "token": "tok-abc-123"
      }
      """
    When I initiate a Saman payment of 75000 for reservation "RES-1" redirecting to "https://shop.example.com/return"
    Then the Saman initiation response has status 1 and token "tok-abc-123"
    And the Saman initiation response has no error
    And the Saman "token" endpoint received JSON with:
      | action | TerminalId | Amount | ResNum | RedirectUrl                     | TokenExpiryInMin |
      | token  | 13579      | 75000  | RES-1  | https://shop.example.com/return | 20               |
    And the Saman "token" endpoint received no field "CellNumber"
    And the Saman "token" endpoint received no field "Wage"
    And the Saman "token" endpoint received no field "HashedCardNumber"

    Examples:
      | kind    |
      | classic |
      | Neo-PG  |

  Scenario Outline: Optional payment fields are sent when provided
    Given a <kind> Saman adapter with terminal "13579"
    And the Saman "token" endpoint answers 200 with JSON:
      """
      {
        "status": 1,
        "token": "tok-abc-123"
      }
      """
    When I initiate a Saman payment of 75000 redirecting to "https://shop.example.com/return" with options:
      | ResNum | CellNumber  | Wage | TokenExpiryInMin | HashedCardNumber |
      | RES-2  | 09123456789 | 500  | 30               | abcdef           |
    Then the Saman "token" endpoint received JSON with:
      | CellNumber  | Wage | TokenExpiryInMin | HashedCardNumber |
      | 09123456789 | 500  | 30               | abcdef           |

    Examples:
      | kind    |
      | classic |
      | Neo-PG  |

  Scenario Outline: Neo-PG adapter exposes the dynamic payment page URL
    Given a <kind> Saman adapter with terminal "13579"
    And the Saman "token" endpoint answers 200 with JSON:
      """
      {
        "status": 1,
        "token": "tok-abc-123"
      }
      """
    And the Saman "token" endpoint sends header "X-IPG-Url" with value "https://pay.shaparak.ir/page/42"
    When I initiate a Saman payment of 75000 for reservation "RES-1" redirecting to "https://shop.example.com/return"
    Then the Saman initiation response has IPG URL "https://pay.shaparak.ir/page/42"

    Examples:
      | kind   |
      | Neo-PG |

  Scenario Outline: Classic adapter ignores the dynamic payment page URL header
    Given a <kind> Saman adapter with terminal "13579"
    And the Saman "token" endpoint answers 200 with JSON:
      """
      {
        "status": 1,
        "token": "tok-abc-123"
      }
      """
    And the Saman "token" endpoint sends header "X-IPG-Url" with value "https://pay.shaparak.ir/page/42"
    When I initiate a Saman payment of 75000 for reservation "RES-1" redirecting to "https://shop.example.com/return"
    Then the Saman initiation response has no IPG URL

    Examples:
      | kind    |
      | classic |

  Scenario Outline: Gateway reports an initiation failure
    Given a <kind> Saman adapter with terminal "13579"
    And the Saman "token" endpoint answers 200 with JSON:
      """
      {
        "status": -1,
        "errorCode": "5",
        "errorDesc": "Duplicate reservation number"
      }
      """
    When I initiate a Saman payment of 75000 for reservation "RES-1" redirecting to "https://shop.example.com/return"
    Then the Saman initiation response has status -1 and no token
    And the Saman initiation response has error code "5" and description "Duplicate reservation number"

    Examples:
      | kind    |
      | classic |
      | Neo-PG  |

  Scenario Outline: Inconsistent or malformed initiation replies are mapped to an ArchiPy error
    Given a <kind> Saman adapter with terminal "13579"
    And the Saman "token" endpoint answers 200 with JSON:
      """
      <body>
      """
    When I initiate a Saman payment of 75000 for reservation "RES-1" redirecting to "https://shop.example.com/return"
    Then the Saman call fails with "<error>"

    Examples:
      | kind    | body             | error                   |
      | classic | {"status": 1}    | FailedPreconditionError |
      | classic | {"status": -1}   | FailedPreconditionError |
      | classic | {"token": "tok"} | InternalError           |
      | Neo-PG  | {"status": 1}    | FailedPreconditionError |
      | Neo-PG  | {"status": -1}   | FailedPreconditionError |

  Scenario Outline: Gateway client error or unreadable body during initiation is mapped to an ArchiPy error
    Given a <kind> Saman adapter with terminal "13579"
    And the Saman "token" endpoint answers <http_status> with raw body "<body>"
    When I initiate a Saman payment of 75000 for reservation "RES-1" redirecting to "https://shop.example.com/return"
    Then the Saman call fails with "<error>"

    Examples:
      | kind    | http_status | body     | error                |
      | classic | 400         | bad      | InvalidArgumentError |
      | classic | 200         | not json | InternalError        |
      | Neo-PG  | 404         | missing  | NotFoundError        |
      | Neo-PG  | 422         | invalid  | InvalidArgumentError |
      | Neo-PG  | 200         | not json | InternalError        |

  Scenario Outline: A rejected request keeps the HTTP status in the error data
    Given a <kind> Saman adapter with terminal "13579"
    And the Saman "<endpoint>" endpoint answers <http_status> with raw body "bad"
    When I <action> Saman reference "REF-1"
    Then the Saman call fails with "<error>"
    And the Saman failure carries HTTP status <http_status>

    Examples:
      | kind    | endpoint | action  | http_status | error                |
      | classic | verify   | verify  | 400         | InvalidArgumentError |
      | classic | verify   | verify  | 404         | NotFoundError        |
      | classic | reverse  | reverse | 404         | NotFoundError        |
      | classic | reverse  | reverse | 400         | InvalidArgumentError |

  Scenario Outline: Gateway server error during initiation is reported as unavailable
    Given a <kind> Saman adapter with terminal "13579"
    And the Saman "token" endpoint answers <http_status> with raw body "<body>"
    When I initiate a Saman payment of 75000 for reservation "RES-1" redirecting to "https://shop.example.com/return"
    Then the Saman call fails with "UnavailableError"
    And the Saman failure carries resource type "<resource>"

    Examples:
      | kind    | http_status | body | resource                   |
      | classic | 500         | oops | Saman Token Service        |
      | classic | 503         | down | Saman Token Service        |
      | Neo-PG  | 503         | down | Saman Neo-PG Token Service |
      | Neo-PG  | 502         | down | Saman Neo-PG Token Service |

  Scenario Outline: Unreachable gateway during initiation is reported as unavailable
    Given a <kind> Saman adapter with terminal "13579"
    And the Saman "token" endpoint fails with a <failure>
    When I initiate a Saman payment of 75000 for reservation "RES-1" redirecting to "https://shop.example.com/return"
    Then the Saman call fails with "UnavailableError"
    And the Saman failure carries resource type "<resource>"

    Examples:
      | kind    | failure          | resource                   |
      | classic | connection error | Saman Token Service        |
      | classic | timeout          | Saman Token Service        |
      | Neo-PG  | connection error | Saman Neo-PG Token Service |
      | Neo-PG  | timeout          | Saman Neo-PG Token Service |

  Scenario Outline: Verify a successful payment
    Given a <kind> Saman adapter with terminal "13579"
    And the Saman "verify" endpoint answers 200 with JSON:
      """
      {
        "Success": true,
        "ResultCode": 0,
        "ResultDescription": "OK",
        "TransactionDetail": {
          "RRN": "112233",
          "RefNum": "REF-9",
          "MaskedPan": "603799******1234",
          "HashedPan": "hash-1",
          "OrginalAmount": 75000,
          "AffectiveAmount": 74500,
          "StraceNo": "000123"
        }
      }
      """
    When I verify Saman reference "REF-9"
    Then the Saman verification succeeded with result code 0 and description "OK"
    And the Saman verification detail has rrn "112233" and reference "REF-9"
    And the Saman verification detail has masked pan "603799******1234" and hashed pan "hash-1"
    And the Saman verification detail has original amount 75000, affective amount 74500 and trace "000123"
    And the Saman "verify" endpoint received JSON with:
      | RefNum | TerminalNumber |
      | REF-9  | 13579          |

    Examples:
      | kind    |
      | classic |
      | Neo-PG  |

  Scenario Outline: Verify reports a failed transaction
    Given a <kind> Saman adapter with terminal "13579"
    And the Saman "verify" endpoint answers 200 with JSON:
      """
      {
        "Success": false,
        "ResultCode": -2,
        "ResultDescription": "Transaction not found",
        "TransactionDetail": null
      }
      """
    When I verify Saman reference "REF-404"
    Then the Saman verification failed with result code -2 and description "Transaction not found"
    And the Saman verification detail is empty

    Examples:
      | kind    |
      | classic |

  Scenario Outline: Verify with an empty reply falls back to unknown result
    Given a <kind> Saman adapter with terminal "13579"
    And the Saman "verify" endpoint answers 200 with JSON:
      """
      {}
      """
    When I verify Saman reference "REF-1"
    Then the Saman verification failed with result code -1 and description "Unknown"
    And the Saman verification detail is empty

    Examples:
      | kind    |
      | classic |

  Scenario Outline: Verify failures are mapped to ArchiPy errors
    Given a <kind> Saman adapter with terminal "13579"
    And the Saman "verify" endpoint <behaviour>
    When I verify Saman reference "REF-1"
    Then the Saman call fails with "<error>"

    Examples:
      | kind    | behaviour                           | error                |
      | classic | fails with a connection error       | UnavailableError     |
      | classic | fails with a timeout                | UnavailableError     |
      | classic | answers 500 with raw body "bad"     | UnavailableError     |
      | classic | answers 400 with raw body "bad"     | InvalidArgumentError |
      | classic | answers 200 with raw body "garbage" | InternalError        |

  Scenario Outline: Verify outage carries the verify service resource type
    Given a <kind> Saman adapter with terminal "13579"
    And the Saman "verify" endpoint fails with a connection error
    When I verify Saman reference "REF-1"
    Then the Saman failure carries resource type "Saman Verify Service"

    Examples:
      | kind    |
      | classic |

  Scenario Outline: Verify with a non-numeric terminal id is rejected as invalid argument
    Given a <kind> Saman adapter with terminal "TERM-X"
    When I verify Saman reference "REF-1"
    Then the Saman call fails with "InvalidArgumentError"

    Examples:
      | kind    |
      | classic |

  Scenario Outline: Reverse a payment
    Given a <kind> Saman adapter with terminal "13579"
    And the Saman "reverse" endpoint answers 200 with JSON:
      """
      {
        "Success": true,
        "ResultCode": 0,
        "ResultDescription": "Reversed"
      }
      """
    When I reverse Saman reference "REF-9"
    Then the Saman reversal succeeded with result code 0 and description "Reversed"
    And the Saman "reverse" endpoint received JSON with:
      | RefNum | TerminalNumber |
      | REF-9  | 13579          |

    Examples:
      | kind    |
      | classic |

  Scenario Outline: Reverse reports a gateway refusal
    Given a <kind> Saman adapter with terminal "13579"
    And the Saman "reverse" endpoint answers 200 with JSON:
      """
      {
        "Success": false,
        "ResultCode": -6,
        "ResultDescription": "Already reversed"
      }
      """
    When I reverse Saman reference "REF-9"
    Then the Saman reversal failed with result code -6 and description "Already reversed"

    Examples:
      | kind    |
      | classic |

  Scenario Outline: Reverse with an empty reply falls back to unknown result
    Given a <kind> Saman adapter with terminal "13579"
    And the Saman "reverse" endpoint answers 200 with JSON:
      """
      {}
      """
    When I reverse Saman reference "REF-9"
    Then the Saman reversal failed with result code -1 and description "Unknown"

    Examples:
      | kind    |
      | classic |

  Scenario Outline: Reverse failures are mapped to ArchiPy errors
    Given a <kind> Saman adapter with terminal "13579"
    And the Saman "reverse" endpoint <behaviour>
    When I reverse Saman reference "REF-9"
    Then the Saman call fails with "<error>"
    And the Saman failure carries resource type "<resource>"

    Examples:
      | kind    | behaviour                     | error            | resource              |
      | classic | fails with a connection error | UnavailableError | Saman Reverse Service |

  Scenario Outline: Reverse server error is reported as unavailable
    Given a <kind> Saman adapter with terminal "13579"
    And the Saman "reverse" endpoint answers 502 with raw body "bad gateway"
    When I reverse Saman reference "REF-9"
    Then the Saman call fails with "UnavailableError"
    And the Saman failure carries resource type "Saman Reverse Service"

    Examples:
      | kind    |
      | classic |

  Scenario Outline: Reverse client error is reported as invalid argument
    Given a <kind> Saman adapter with terminal "13579"
    And the Saman "reverse" endpoint answers 400 with raw body "bad request"
    When I reverse Saman reference "REF-9"
    Then the Saman call fails with "InvalidArgumentError"

    Examples:
      | kind    |
      | classic |

  Scenario Outline: Reverse with a non-numeric terminal id is rejected as invalid argument
    Given a <kind> Saman adapter with terminal "TERM-X"
    When I reverse Saman reference "REF-9"
    Then the Saman call fails with "InvalidArgumentError"

    Examples:
      | kind    |
      | classic |

  Scenario Outline: Adapter refuses to start without a terminal id
    When I create a <kind> Saman adapter with no terminal
    Then the Saman call fails with "InvalidArgumentError"

    Examples:
      | kind    |
      | classic |
      | Neo-PG  |

  Scenario Outline: Adapter takes its terminal id from global config when no config is given
    Given the global Saman terminal id is "24680"
    And the Saman "reverse" endpoint answers 200 with JSON:
      """
      {
        "Success": true,
        "ResultCode": 0,
        "ResultDescription": "Reversed"
      }
      """
    When I create a <kind> Saman adapter from global config
    And I reverse Saman reference "REF-1"
    Then the Saman "reverse" endpoint received JSON with:
      | RefNum | TerminalNumber |
      | REF-1  | 24680          |

    Examples:
      | kind    |
      | classic |

  Scenario Outline: Proxy configuration picks the first available scheme
    Given a classic Saman adapter using proxies "<proxies>"
    Then the Saman HTTP client uses proxy "<expected>"

    Examples:
      | proxies                 | expected |
      | https=first,http=second | first    |
      | http=second             | second   |
      | none                    | none     |

  Scenario Outline: Invalid request data is rejected before reaching the gateway
    When I build a Saman payment request with <field> <value>
    Then the Saman request is rejected as invalid

    Examples:
      | field        | value     |
      | amount       | 0         |
      | amount       | -10       |
      | token_expiry | 5         |
      | token_expiry | 3601      |
      | redirect_url | not-a-url |
      | res_num      | none      |

  Scenario Outline: Debug logs never contain the phone number, card hash or redirect URL
    Given a <kind> Saman adapter with terminal "13579"
    And Saman debug logging is captured
    And the Saman "token" endpoint answers 200 with JSON:
      """
      {
        "status": 1,
        "token": "tok-abc-123"
      }
      """
    When I initiate a Saman payment of 75000 redirecting to "https://shop.example.com/return" with options:
      | ResNum | CellNumber  | Wage | TokenExpiryInMin | HashedCardNumber |
      | RES-9  | 09123456789 | 500  | 30               | abcdef           |
    Then the Saman debug logs name reservation "RES-9" but not "09123456789", "abcdef" or the redirect URL

    Examples:
      | kind    |
      | classic |

  Scenario Outline: Neo-PG refuses a payment page URL outside the allowed hosts
    Given a <kind> Saman adapter with terminal "13579"
    And the Saman "token" endpoint answers 200 with JSON:
      """
      {
        "status": 1,
        "token": "tok-abc-123"
      }
      """
    And the Saman "token" endpoint sends header "X-IPG-Url" with value "<url>"
    When I initiate a Saman payment of 75000 for reservation "RES-1" redirecting to "https://shop.example.com/return"
    Then the Saman call fails with "InvalidArgumentError"

    Examples:
      | kind   | url                                  |
      | Neo-PG | http://pay.shaparak.ir/page/42       |
      | Neo-PG | https://evil.example.com/page/42     |
      | Neo-PG | https://shaparak.ir.evil.com/page/42 |
      | Neo-PG | https://evilshaparak.ir/page/42      |

  Scenario Outline: Neo-PG accepts hosts from the configured allow-list
    Given a <kind> Saman adapter allowing IPG hosts "pay.example.com"
    And the Saman "token" endpoint answers 200 with JSON:
      """
      {
        "status": 1,
        "token": "tok-abc-123"
      }
      """
    And the Saman "token" endpoint sends header "X-IPG-Url" with value "https://pay.example.com/page/42"
    When I initiate a Saman payment of 75000 for reservation "RES-1" redirecting to "https://shop.example.com/return"
    Then the Saman initiation response has IPG URL "https://pay.example.com/page/42"

    Examples:
      | kind   |
      | Neo-PG |

  Scenario Outline: Neo-PG requires the payment page URL on a successful token reply
    Given a <kind> Saman adapter with terminal "13579"
    And the Saman "token" endpoint answers 200 with JSON:
      """
      {
        "status": 1,
        "token": "tok-abc-123"
      }
      """
    And the Saman "token" endpoint sends no header "X-IPG-Url"
    When I initiate a Saman payment of 75000 for reservation "RES-1" redirecting to "https://shop.example.com/return"
    Then the Saman call fails with "FailedPreconditionError"

    Examples:
      | kind   |
      | Neo-PG |

  Scenario Outline: Neo-PG failure replies need no payment page URL
    Given a <kind> Saman adapter with terminal "13579"
    And the Saman "token" endpoint answers 200 with JSON:
      """
      {
        "status": -1,
        "errorCode": "5",
        "errorDesc": "Invalid terminal"
      }
      """
    And the Saman "token" endpoint sends no header "X-IPG-Url"
    When I initiate a Saman payment of 75000 for reservation "RES-1" redirecting to "https://shop.example.com/return"
    Then the Saman initiation response has no IPG URL

    Examples:
      | kind   |
      | Neo-PG |

  Scenario Outline: The HTTP timeout is configurable and defaults to 30 seconds
    Given a <kind> Saman adapter with a <seconds> second timeout
    Then the Saman HTTP client times out after <seconds> seconds

    Examples:
      | kind    | seconds |
      | classic | 12      |
      | classic | 45      |
      | Neo-PG  | 7       |

  Scenario Outline: The default HTTP timeout is 30 seconds
    Given a <kind> Saman adapter with terminal "13579"
    Then the Saman HTTP client times out after 30 seconds

    Examples:
      | kind    |
      | classic |

  Scenario Outline: Closing the adapter or leaving its context closes the HTTP client
    Given a <kind> Saman adapter with terminal "13579"
    When I <closing>
    Then the Saman HTTP client is closed

    Examples:
      | kind    | closing                                    |
      | classic | close the Saman adapter                    |
      | Neo-PG  | use the Saman adapter as a context manager |

  Scenario Outline: Numbers sent as text are accepted
    Given a <kind> Saman adapter with terminal "13579"
    And the Saman "token" endpoint answers 200 with JSON:
      """
      {
        "status": "1",
        "token": "tok-abc-123"
      }
      """
    When I initiate a Saman payment of 75000 for reservation "RES-1" redirecting to "https://shop.example.com/return"
    Then the Saman initiation response has status 1 and token "tok-abc-123"

    Examples:
      | kind    |
      | classic |
      | Neo-PG  |
