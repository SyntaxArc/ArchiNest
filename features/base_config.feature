Feature: Base Configuration System
  Mirrors ArchiPy base_config.feature. ArchiNest builds a BaseConfig from environment variables named SECTION__FIELD with buildConfig and loadEnv, validates every section and raises one ConfigError that lists all issues. Vault secrets are merged into that environment by withVaultSecrets before the configuration is built. The client refusal, login and disabled scenarios run against a small in-process HTTP server that speaks the Vault endpoints used here. The PostgreSQL URL and TypeORM data source scenarios replace the ArchiPy DSN scenarios. Settings in the tables are written as NAME=value pairs separated by semicolons.
  The three settings-source scenarios that need a server are tagged @needs-vault and run against the Vault container.
  Not applicable from ArchiPy: there is no global configuration singleton, env file or APP_NAME syncing, so setting and retrieving the global configuration (2) and APP_NAME and its explicit overrides (2) are not ported; the Vault client TLS and timeout outline is covered by unit specs. Not ported: the PostgreSQL DSN, DSN credential, repr and session manager key scenarios (6), the SQLAlchemy session factory scenarios, the SSL root certificate scenarios, the removed config keys scenario, and the scenarios of the other configuration sections, which are covered by the features and specs of their packages.

  Scenario Outline: Ensure configuration contains specific attributes
    Given a custom BaseConfig instance
    When the configuration is initialized
    Then the attribute "<attribute>" should exist

    Examples:
      | attribute |
      | APP       |
      | HTTP      |
      | POSTGRES  |
      | LOGGING   |
      | KEYCLOAK  |
      | AUTH      |
      | REDIS     |
      | OTEL      |
      | FILE      |
      | DATETIME  |
      | PAGINATION |

  @needs-vault
  Scenario: Vault secrets are injected into nested config fields
    Given a running Vault instance with a KV v2 secret at "myapp/config" containing "REDIS__PASSWORD=vault-secret"
    When BaseConfig is initialized with Vault enabled
    Then the REDIS.PASSWORD should be "vault-secret"

  @needs-vault
  Scenario: Vault secrets override environment variables
    Given a running Vault instance with a KV v2 secret at "myapp/config" containing "REDIS__PASSWORD=vault-secret"
    And the environment variable "REDIS__PASSWORD" is set to "env-secret"
    When BaseConfig is initialized with Vault enabled
    Then the REDIS.PASSWORD should be "vault-secret"

  Scenario: Vault settings source is a no-op when disabled
    Given Vault is not enabled
    When BaseConfig is initialized
    Then no Vault connection should be attempted

  @needs-vault
  Scenario: Vault authentication failure surfaces a configuration error
    Given a running Vault instance with an invalid token
    When BaseConfig is initialized with Vault enabled
    Then a ConfigurationError should be raised

  Scenario Outline: A Vault client is refused when <problem>
    When a Vault client is built for <auth_method> auth when <problem>
    Then a ConfigurationError should be raised
    And the error should mention "<fragment>"

    Examples: Incomplete Vault settings
      | auth_method | problem                          | fragment                          |
      | token       | no token is set                  | TOKEN or TOKEN_FILE               |
      | token       | the token file cannot be read    | Failed to read secret             |
      | approle     | no role id is set                | APPROLE.ROLE_ID                   |
      | approle     | no secret id is set              | APPROLE.SECRET_ID                 |
      | userpass    | no username is set               | USERNAME                          |
      | userpass    | no password is set               | PASSWORD                          |
      | kubernetes  | no role is set                   | KUBERNETES.ROLE                   |
      | jwt         | no role is set                   | JWT_AUTH.ROLE                     |
      | jwt         | no jwt is set                    | JWT_AUTH.JWT or JWT_AUTH.JWT_FILE |
      | aws         | no access key is set             | AWS.ACCESS_KEY                    |
      | azure       | no role is set                   | AZURE.ROLE                        |
      | azure       | no jwt is set                    | AZURE.JWT                         |
      | gcp         | no role is set                   | GCP.ROLE                          |
      | gcp         | no jwt is set                    | GCP.JWT                           |
      | github      | no github token is set           | GITHUB.TOKEN                      |
      | token       | no address is set                | VAULT.ADDR                        |
      | token       | only a client certificate is set | TLS.CLIENT_KEY_PATH               |

  Scenario Outline: A Vault client logs in with <method>
    Given Vault accepts <method> logins for a test identity
    When a Vault client is built for the test identity
    Then the Vault client should be authenticated

    Examples: Login methods
      | method     |
      | token file |
      | approle    |
      | userpass   |

  Scenario Outline: The <environment> environment reports its kind and log level
    When the environment type <environment> is inspected
    Then it should be production <production>, test <test>, dev <dev>, local <local> and log at <level>

    Examples: Environment kinds
      | environment | production | test  | dev   | local | level   |
      | PRODUCTION  | True       | False | False | False | WARNING |
      | BETA        | False      | True  | False | False | INFO    |
      | ALPHA       | False      | True  | False | False | INFO    |
      | TEST        | False      | True  | False | False | INFO    |
      | DEV         | False      | False | True  | False | DEBUG   |
      | LOCAL       | False      | False | False | True  | DEBUG   |

  Scenario: A generated template loads back into the same configuration
    Given a custom BaseConfig instance
    When a configuration template is generated
    Then the template should contain the line "HTTP__SERVE_PORT=3000"
    And the template should contain the line "REDIS__PASSWORD="
    And loading the template should give the default configuration

  Scenario Outline: Defaults apply when nothing is configured
    Given a custom BaseConfig instance
    When the configuration is built from an empty environment
    Then the setting "<setting>" should be "<value>"

    Examples:
      | setting                  | value                 |
      | APP.NAME                 | app                   |
      | APP.ENVIRONMENT          | local                 |
      | HTTP.SERVE_PORT          | 3000                  |
      | POSTGRES.PORT            | 5432                  |
      | POSTGRES.POOL_SIZE       | 10                    |
      | LOGGING.LEVEL            | info                  |
      | LOGGING.JSON             | false                 |
      | AUTH.PASSWORD_MIN_LENGTH | 12                    |
      | REDIS.PORT               | 6379                  |
      | REDIS.MODE               | STANDALONE            |
      | KEYCLOAK.REALM           | master                |
      | KEYCLOAK.SERVER_URL      | http://localhost:8080 |

  Scenario: Ensure environment settings override BaseConfig's defaults
    Given a custom BaseConfig instance
    And the environment variable "APP__ENVIRONMENT" is set to "production"
    When the configuration is built from the process environment
    Then the setting "APP.ENVIRONMENT" should be "production"

  Scenario: Settings given to the loader override the defaults
    Given a custom BaseConfig instance
    When the configuration is built from the settings "POSTGRES__HOST=db.internal; POSTGRES__PORT=6543; LOGGING__LEVEL=debug"
    Then the setting "POSTGRES.HOST" should be "db.internal"
    And the setting "POSTGRES.PORT" should be "6543"
    And the setting "LOGGING.LEVEL" should be "debug"

  Scenario Outline: A <kind> value is converted to the type of the field
    Given a custom BaseConfig instance
    When the configuration is built from the settings "<settings>"
    Then the setting "<setting>" should be "<value>"

    Examples: Conversions
      | kind    | settings                           | setting                     | value       |
      | number  | HTTP__SERVE_PORT=8080              | HTTP.SERVE_PORT             | 8080        |
      | boolean | LOGGING__JSON=true                 | LOGGING.JSON                | true        |
      | boolean | LOGGING__JSON=yes                  | LOGGING.JSON                | true        |
      | boolean | LOGGING__JSON=1                    | LOGGING.JSON                | true        |
      | boolean | LOGGING__JSON=on                   | LOGGING.JSON                | true        |
      | boolean | AUTH__PASSWORD_REQUIRE_DIGIT=off   | AUTH.PASSWORD_REQUIRE_DIGIT | false       |
      | boolean | AUTH__PASSWORD_REQUIRE_DIGIT=NO    | AUTH.PASSWORD_REQUIRE_DIGIT | false       |
      | list    | REDIS__CLUSTER_NODES=a:1, b:2,,c:3 | REDIS.CLUSTER_NODES         | a:1,b:2,c:3 |
      | text    | APP__NAME=billing                  | APP.NAME                    | billing     |

  Scenario Outline: A configuration with <problem> is rejected
    Given a custom BaseConfig instance
    When the configuration is built from the settings "<settings>"
    Then the configuration is rejected with the issue "<issue>"

    Examples: Environment problems
      | problem                     | settings                | issue                                                |
      | a non numeric port          | HTTP__SERVE_PORT=eighty | HTTP__SERVE_PORT must be a number                    |
      | an empty number             | POSTGRES__PORT=         | POSTGRES__PORT must be a number                      |
      | an unrecognised boolean     | LOGGING__JSON=maybe     | LOGGING__JSON must be a boolean                      |
      | an unknown field            | POSTGRES__NOPE=1        | POSTGRES__NOPE does not match any config field       |
      | a nested path below a value | POSTGRES__HOST__DEEP=1  | POSTGRES__HOST__DEEP does not match any config field |
      | an unset field of a section | APP__MISSING=1          | APP__MISSING does not match any config field         |

  Scenario Outline: Environment entries that cannot address a section are ignored
    Given a custom BaseConfig instance
    When the configuration is built from the settings "<settings>"
    Then the configuration is accepted
    And the setting "POSTGRES.HOST" should be "localhost"

    Examples: Ignored entries
      | settings                   |
      | PATH=/usr/bin              |
      | UNKNOWN__FIELD=1           |
      | POSTGRES_HOST=elsewhere    |
      | __HOST=elsewhere           |
      | POSTGRES____HOST=elsewhere |

  Scenario: Every problem is reported in one ConfigError
    Given a custom BaseConfig instance
    When the configuration is built from the settings "HTTP__SERVE_PORT=eighty; LOGGING__LEVEL=loud; POSTGRES__POOL_SIZE=0"
    Then the configuration is rejected with the issue "HTTP__SERVE_PORT must be a number"
    And the configuration is rejected with the issue "LOGGING__LEVEL must be one of"
    And the configuration is rejected with the issue "POSTGRES__POOL_SIZE must be a positive integer"
    And the ConfigError message starts with "Invalid configuration:"

  Scenario: The customize hook runs after the environment is applied
    Given a custom BaseConfig instance that derives the application name from the Postgres database
    When the configuration is built from the settings "POSTGRES__DATABASE=ledger"
    Then the setting "APP.NAME" should be "ledger-service"

  Scenario: A custom configuration can add its own section
    Given a custom BaseConfig instance with a billing section
    When the configuration is built from the settings "BILLING__CURRENCY=IRR; BILLING__RETRIES=4"
    Then the setting "BILLING.CURRENCY" should be "IRR"
    And the setting "BILLING.RETRIES" should be "4"

  Scenario: The validation of a custom section is reported
    Given a custom BaseConfig instance with a billing section
    When the configuration is built from the settings "BILLING__RETRIES=-1"
    Then the configuration is rejected with the issue "BILLING__RETRIES must not be negative"

  Scenario Outline: A <section> configuration with <problem> is <outcome>
    Given a custom BaseConfig instance
    When the configuration is built from the settings "<settings>"
    Then the configuration should be <outcome>

    Examples: Configuration checks
      | section  | problem                                | settings                                                                               | outcome  |
      | Redis    | cluster mode without nodes             | REDIS__MODE=CLUSTER                                                                    | rejected |
      | Redis    | cluster mode with nodes                | REDIS__MODE=CLUSTER; REDIS__CLUSTER_NODES=a:7000,b:7001                                | accepted |
      | Redis    | a cluster node with a bad port         | REDIS__MODE=CLUSTER; REDIS__CLUSTER_NODES=a:99999                                      | rejected |
      | Redis    | a cluster node without a host          | REDIS__MODE=CLUSTER; REDIS__CLUSTER_NODES=:7000                                        | rejected |
      | Redis    | standalone mode without a host         | REDIS__HOST=                                                                           | rejected |
      | Redis    | sentinel mode without a service name   | REDIS__MODE=SENTINEL; REDIS__SENTINEL_NODES=s:26379                                    | rejected |
      | Redis    | sentinel mode with a service name      | REDIS__MODE=SENTINEL; REDIS__SENTINEL_NODES=s:26379; REDIS__SENTINEL_SERVICE_NAME=main | accepted |
      | Redis    | a sentinel node without a port         | REDIS__MODE=SENTINEL; REDIS__SENTINEL_NODES=s; REDIS__SENTINEL_SERVICE_NAME=main       | rejected |
      | Redis    | an unknown mode                        | REDIS__MODE=RING                                                                       | rejected |
      | Redis    | a client certificate without a key     | REDIS__SSL=true; REDIS__SSL_CERTFILE=/tmp/client.crt                                   | rejected |
      | Redis    | a CA file with TLS disabled            | REDIS__SSL_CA_CERTS=/tmp/ca.crt                                                        | rejected |
      | Redis    | an invalid protocol                    | REDIS__PROTOCOL=4                                                                      | rejected |
      | Redis    | a zero socket timeout                  | REDIS__SOCKET_TIMEOUT=0                                                                | rejected |
      | Redis    | a negative database                    | REDIS__DATABASE=-1                                                                     | rejected |
      | Redis    | a port out of range                    | REDIS__PORT=70000                                                                      | rejected |
      | Keycloak | a server URL that is not a URL         | KEYCLOAK__SERVER_URL=not a url                                                         | rejected |
      | Keycloak | a server URL that is not http          | KEYCLOAK__SERVER_URL=ftp://keycloak.local                                              | rejected |
      | Keycloak | an empty realm                         | KEYCLOAK__REALM=                                                                       | rejected |
      | Keycloak | a zero timeout                         | KEYCLOAK__TIMEOUT_SECONDS=0                                                            | rejected |
      | Keycloak | negative retries                       | KEYCLOAK__MAX_RETRIES=-1                                                               | rejected |
      | Keycloak | a negative token leeway                | KEYCLOAK__TOKEN_LEEWAY_SECONDS=-1                                                      | rejected |
      | Keycloak | a client certificate without a key     | KEYCLOAK__CLIENT_CERT_FILE=/tmp/client.crt                                             | rejected |
      | Keycloak | a client certificate with a key        | KEYCLOAK__CLIENT_CERT_FILE=/tmp/client.crt; KEYCLOAK__CLIENT_KEY_FILE=/tmp/client.key  | accepted |
      | Keycloak | an https server URL                    | KEYCLOAK__SERVER_URL=https://sso.example.test                                          | accepted |
      | Postgres | a port of zero                         | POSTGRES__PORT=0                                                                       | rejected |
      | Postgres | a pool size of zero                    | POSTGRES__POOL_SIZE=0                                                                  | rejected |
      | Http     | a port above the range                 | HTTP__SERVE_PORT=70000                                                                 | rejected |
      | Http     | an ephemeral port of zero              | HTTP__SERVE_PORT=0                                                                     | accepted |
      | App      | an unknown environment                 | APP__ENVIRONMENT=moon                                                                  | rejected |
      | Logging  | an unknown level                       | LOGGING__LEVEL=loud                                                                    | rejected |
      | Auth     | a short signing key                    | AUTH__JWT_SECRET_KEY=short                                                             | rejected |
      | Auth     | a minimum password length below four   | AUTH__PASSWORD_MIN_LENGTH=3                                                            | rejected |
      | Auth     | a hash cost that is not a power of two | AUTH__PASSWORD_HASH_COST=1000                                                          | rejected |
      | Auth     | TOTP digits above eight                | AUTH__TOTP_DIGITS=9                                                                    | rejected |

  Scenario Outline: A TypeORM section with <problem> is <outcome>
    Given a custom BaseConfig instance with a TypeORM Postgres section
    When the configuration is built from the settings "<settings>"
    Then the configuration should be <outcome>

    Examples: TypeORM checks
      | problem                            | settings                           | outcome  |
      | the defaults                       | POSTGRES__SCHEMA=public            | accepted |
      | an unknown SSL mode                | POSTGRES__SSL_MODE=sometimes       | rejected |
      | a client certificate without a key | POSTGRES__SSL_CERT=/tmp/client.crt | rejected |
      | an empty schema                    | POSTGRES__SCHEMA=                  | rejected |
      | a negative statement timeout       | POSTGRES__STATEMENT_TIMEOUT_MS=-1  | rejected |
      | a fractional lock timeout          | POSTGRES__LOCK_TIMEOUT_MS=1.5      | rejected |
      | a zero count threshold             | POSTGRES__COUNT_THRESHOLD=0        | rejected |
      | a verified TLS mode                | POSTGRES__SSL_MODE=verify-full     | accepted |

  Scenario Outline: The <setting> environment is reported as <value>
    Given a custom BaseConfig instance
    When the configuration is built from the settings "APP__ENVIRONMENT=<environment>"
    Then the setting "APP.ENVIRONMENT" should be "<value>"

    Examples: Environment kinds
      | setting     | environment | value       |
      | production  | production  | production  |
      | staging     | staging     | staging     |
      | development | development | development |
      | test        | test        | test        |
      | local       | local       | local       |

  Scenario Outline: The Keycloak issuer is <case>
    Given a custom BaseConfig instance
    When the configuration is built from the settings "<settings>"
    Then the Keycloak issuer should be "<issuer>"

    Examples: Issuers
      | case                             | settings                                                            | issuer                                  |
      | derived from server and realm    | KEYCLOAK__SERVER_URL=http://sso.local:8080; KEYCLOAK__REALM=shop    | http://sso.local:8080/realms/shop       |
      | derived without a trailing slash | KEYCLOAK__SERVER_URL=http://sso.local:8080///; KEYCLOAK__REALM=shop | http://sso.local:8080/realms/shop       |
      | taken from the expected issuer   | KEYCLOAK__EXPECTED_ISSUER=https://public.example.test/realms/shop   | https://public.example.test/realms/shop |

  Scenario: Redis passwords are kept out of enumeration
    Given a custom BaseConfig instance
    When the configuration is built from the settings "REDIS__PASSWORD=hunter2; REDIS__SENTINEL_PASSWORD=swordfish"
    Then the serialized configuration should not contain "hunter2"
    And the serialized configuration should not contain "swordfish"
    And the setting "REDIS.PASSWORD" should be "hunter2"

  Scenario Outline: A PostgreSQL URL is built from the connection parts of <case>
    When a PostgreSQL URL is built from the host "<host>", port <port>, user "<user>", password "<password>" and database "<database>"
    Then the PostgreSQL URL should be "<url>"

    Examples: URLs
      | case                | host     | port | user | password | database | url                                                         |
      | plain parts         | db.local | 5432 | app  | secret   | shop     | postgresql://app:secret@db.local:5432/shop                  |
      | an empty password   | db.local | 5432 | app  |          | shop     | postgresql://app@db.local:5432/shop                         |
      | reserved characters | db.local | 5433 | a@b  | p@ss:/?# | my db    | postgresql://a%40b:p%40ss%3A%2F%3F%23@db.local:5433/my%20db |

  Scenario: The TypeORM data source follows the configured connection parts
    Given the TypeORM connection to "db.local" port 6000 as "app" on the database "shop" with a pool of 7
    When the TypeORM data source options are built
    Then the data source options should have type "postgres" host "db.local" port 6000 and pool size 7
    And the data source options should have no extra timeouts

  Scenario: The TypeORM data source passes timeouts only when they are configured
    Given the TypeORM connection to "db.local" port 6000 as "app" on the database "shop" with a pool of 7
    And the TypeORM timeouts of idle 500, statement 700, lock 900, connect 1100 and slow 1300
    When the TypeORM data source options are built
    Then the data source options should carry the timeouts of idle 500, statement 700, lock 900, connect 1100 and slow 1300

  Scenario Outline: The TypeORM data source uses TLS mode <mode>
    Given the TypeORM connection to "db.local" port 6000 as "app" on the database "shop" with a pool of 7
    And the TypeORM SSL mode is "<mode>"
    When the TypeORM data source options are built
    Then the data source TLS setting should be <tls>

    Examples: TLS modes
      | mode    | tls      |
      | disable | disabled |
      | require | enabled  |

  Scenario: Connection overrides win over the configuration
    Given the TypeORM connection to "db.local" port 6000 as "app" on the database "shop" with a pool of 7
    And the TypeORM override of the port to 6100
    When the TypeORM data source options are built
    Then the data source options should have type "postgres" host "db.local" port 6100 and pool size 7

  Scenario: An unset COUNT_THRESHOLD defaults to PAGINATION.MAX_ITEMS
    Given a custom BaseConfig instance with a TypeORM Postgres section
    When the configuration is built from the settings "PAGINATION__MAX_ITEMS=500"
    Then the setting "POSTGRES.COUNT_THRESHOLD" should be "500"
    And the setting "SQLITE.COUNT_THRESHOLD" should be "500"
    And the setting "MYSQL.COUNT_THRESHOLD" should be "500"
    And the setting "STARROCKS.COUNT_THRESHOLD" should be "500"

  Scenario: An explicit COUNT_THRESHOLD wins over PAGINATION.MAX_ITEMS
    Given a custom BaseConfig instance with a TypeORM Postgres section
    When the configuration is built from the settings "PAGINATION__MAX_ITEMS=500; POSTGRES__COUNT_THRESHOLD=20; MYSQL__COUNT_THRESHOLD=10000"
    Then the setting "POSTGRES.COUNT_THRESHOLD" should be "20"
    And the setting "MYSQL.COUNT_THRESHOLD" should be "10000"
    And the setting "SQLITE.COUNT_THRESHOLD" should be "500"

  Scenario: The pagination limit follows PAGINATION.MAX_ITEMS
    When the configuration is built from the settings "PAGINATION__MAX_ITEMS=50"
    Then pagination of page 5 with size 10 should be accepted
    And pagination of page 6 with size 10 should be rejected as out of range
