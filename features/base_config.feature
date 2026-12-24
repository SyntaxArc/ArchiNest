Feature: Base Configuration System
  Mirrors ArchiPy base_config.feature. One BaseConfig holds a section for every adapter, is filled from the environment, the .env file, settings files, secret files and Vault, and is made global with BaseConfig.setGlobal or ConfigModule.forRoot. Settings in the tables are written as NAME=value pairs separated by semicolons.
  The settings-source scenarios that need a server are tagged @needs-vault and run against the Vault container. The client refusal, login and disabled scenarios run against a small in-process HTTP server that speaks the Vault endpoints used here.
  ArchiPy's FASTAPI and UVICORN sections are the HTTP section here, and its POSTGRES_SQLALCHEMY section is POSTGRES. A DSN is written postgresql:// because there is no driver to name.
  Not ported: the session manager key, session factory and connection option scenarios, which are about SQLAlchemy and psycopg. The TypeORM data source scenarios stand in for them. The scenarios of the ScyllaDB, Elasticsearch and Temporal sections are in the features and specs of their packages.

  Scenario: Setting and retrieving global configuration
    Given a custom BaseConfig instance
    When the global configuration is set
    Then retrieving global configuration should return the same instance

  Scenario: Retrieving global configuration without setting it
    Given BaseConfig is not initialized globally
    When retrieving global configuration
    Then an error should be raised with message "You should set global configs with BaseConfig.setGlobal(new AppConfig())"

  Scenario: ConfigModule makes the configuration global for the whole application
    Given a custom BaseConfig instance
    When an application imports ConfigModule with the settings "APP_NAME=billing; REDIS__PORT=7000"
    Then the global configuration should be the one that is injected into providers
    And the setting "APP_NAME" should be "billing"
    And the setting "REDIS.PORT" should be "7000"

  Scenario Outline: Ensure configuration contains specific attributes
    Given a custom BaseConfig instance
    When the configuration is initialized
    Then the attribute "<attribute>" should exist

    Examples:
      | attribute        |
      | APP_NAME         |
      | ENVIRONMENT      |
      | LANGUAGE         |
      | AUTH             |
      | DATETIME         |
      | ELASTIC          |
      | EMAIL            |
      | FILE             |
      | GRPC             |
      | HTTP             |
      | KAFKA            |
      | KEYCLOAK         |
      | LOGGING          |
      | MINIO            |
      | MYSQL            |
      | OTEL             |
      | PAGINATION       |
      | PARSIAN_SHAPARAK |
      | POSTGRES         |
      | REDIS            |
      | SAMAN_SHAPARAK   |
      | SCYLLADB         |
      | SQLITE           |
      | STARROCKS        |
      | TEMPORAL         |
      | VAULT            |

  Scenario: Ensure .env settings override BaseConfig's defaults
    Given an env file with key "ENVIRONMENT" and value "PRODUCTION"
    When BaseConfig is initialized from the env file
    Then the setting "ENVIRONMENT" should be "PRODUCTION"

  Scenario: Environment variables win over the .env file
    Given an env file with key "REDIS__PASSWORD" and value "from-file"
    And the environment variable "REDIS__PASSWORD" is set to "from-env"
    When BaseConfig is initialized from the env file
    Then the setting "REDIS.PASSWORD" should be "from-env"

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

  Scenario: APP_NAME syncs into nested identity fields
    Given a custom BaseConfig instance
    When the configuration is built from the settings "APP_NAME=my-service"
    Then the setting "OTEL.SERVICE_NAME" should be "my-service"
    And the setting "HTTP.PROJECT_NAME" should be "my-service"
    And the setting "AUTH.JWT.ISSUER" should be "my-service"
    And the setting "TEMPORAL.CLIENT_IDENTITY" should be "my-service"

  Scenario: Explicit nested identity overrides win over APP_NAME
    Given a custom BaseConfig instance
    When the configuration is built from the settings "APP_NAME=my-service; OTEL__SERVICE_NAME=other"
    Then the setting "OTEL.SERVICE_NAME" should be "other"

  Scenario: The telemetry environment follows ENVIRONMENT
    Given a custom BaseConfig instance
    When the configuration is built from the settings "ENVIRONMENT=BETA"
    Then the setting "OTEL.ENVIRONMENT" should be "BETA"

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
      | setting                         | value                 |
      | APP_NAME                        |                       |
      | ENVIRONMENT                     | LOCAL                 |
      | LANGUAGE                        | FA                    |
      | HTTP.SERVE_PORT                 | 3000                  |
      | POSTGRES.PORT                   | 5432                  |
      | POSTGRES.POOL.SIZE              | 20                    |
      | LOGGING.LEVEL                   | info                  |
      | LOGGING.JSON                    | false                 |
      | AUTH.PASSWORD_POLICY.MIN_LENGTH | 12                    |
      | REDIS.PORT                      | 6379                  |
      | REDIS.MODE                      | STANDALONE            |
      | KEYCLOAK.REALM_NAME             | master                |
      | KEYCLOAK.SERVER_URL             | http://localhost:8080 |

  Scenario: Ensure environment settings override BaseConfig's defaults
    Given a custom BaseConfig instance
    And the environment variable "ENVIRONMENT" is set to "PRODUCTION"
    When the configuration is built from the process environment
    Then the setting "ENVIRONMENT" should be "PRODUCTION"

  Scenario: Settings given to the loader override the defaults
    Given a custom BaseConfig instance
    When the configuration is built from the settings "POSTGRES__HOST=db.internal; POSTGRES__PORT=6543; LOGGING__LEVEL=debug"
    Then the setting "POSTGRES.HOST" should be "db.internal"
    And the setting "POSTGRES.PORT" should be "6543"
    And the setting "LOGGING.LEVEL" should be "debug"

  Scenario Outline: A <kind> value is converted to the type of the field
    Given a custom BaseConfig instance
    When the configuration is built from the settings '<settings>'
    Then the setting "<setting>" should be "<value>"

    Examples: Conversions
      | kind    | settings                                     | setting                            | value       |
      | number  | HTTP__SERVE_PORT=8080                        | HTTP.SERVE_PORT                    | 8080        |
      | boolean | LOGGING__JSON=true                           | LOGGING.JSON                       | true        |
      | boolean | LOGGING__JSON=yes                            | LOGGING.JSON                       | true        |
      | boolean | LOGGING__JSON=1                              | LOGGING.JSON                       | true        |
      | boolean | LOGGING__JSON=on                             | LOGGING.JSON                       | true        |
      | boolean | AUTH__PASSWORD_POLICY__REQUIRE_DIGIT=off     | AUTH.PASSWORD_POLICY.REQUIRE_DIGIT | false       |
      | boolean | AUTH__PASSWORD_POLICY__REQUIRE_DIGIT=NO      | AUTH.PASSWORD_POLICY.REQUIRE_DIGIT | false       |
      | list    | REDIS__CLUSTER__NODES=a:1, b:2,,c:3          | REDIS.CLUSTER.NODES                | a:1,b:2,c:3 |
      | list    | REDIS__CLUSTER__NODES=["a:1","b:2"]          | REDIS.CLUSTER.NODES                | a:1,b:2     |
      | section | HTTP={"SERVE_PORT":8080}                     | HTTP.SERVE_PORT                    | 8080        |
      | mapping | KEYCLOAK__CUSTOM_HEADERS={"x-tenant":"shop"} | KEYCLOAK.CUSTOM_HEADERS.x-tenant   | shop        |
      | text    | APP_NAME=billing                             | APP_NAME                           | billing     |

  Scenario Outline: A configuration with <problem> is rejected
    Given a custom BaseConfig instance
    When the configuration is built from the settings "<settings>"
    Then the configuration is rejected with the issue "<issue>"

    Examples: Environment problems
      | problem                     | settings                | issue                                                |
      | a non numeric port          | HTTP__SERVE_PORT=eighty | HTTP__SERVE_PORT must be a number                    |
      | an unrecognised boolean     | LOGGING__JSON=maybe     | LOGGING__JSON must be a boolean                      |
      | an unknown field            | POSTGRES__NOPE=1        | POSTGRES__NOPE does not match any config field       |
      | a nested path below a value | POSTGRES__HOST__DEEP=1  | POSTGRES__HOST__DEEP does not match any config field |
      | an unset field of a section | HTTP__MISSING=1         | HTTP__MISSING does not match any config field        |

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

  Scenario Outline: An empty value of <setting> counts as not set
    Given a custom BaseConfig instance
    When the configuration is built from the settings "<settings>"
    Then the configuration is accepted
    And the setting "<setting>" should be "<value>"

    Examples: Empty values
      | setting             | settings              | value     |
      | POSTGRES.PORT       | POSTGRES__PORT=       | 5432      |
      | POSTGRES.SCHEMA     | POSTGRES__SCHEMA=     | public    |
      | REDIS.MASTER_HOST   | REDIS__MASTER_HOST=   | localhost |
      | KEYCLOAK.REALM_NAME | KEYCLOAK__REALM_NAME= | master    |

  Scenario: Every problem is reported in one ConfigError
    Given a custom BaseConfig instance
    When the configuration is built from the settings "HTTP__SERVE_PORT=eighty; LOGGING__LEVEL=loud; POSTGRES__POOL__SIZE=0"
    Then the configuration is rejected with the issue "HTTP__SERVE_PORT must be a number"
    And the configuration is rejected with the issue "LOGGING__LEVEL must be one of"
    And the configuration is rejected with the issue "POSTGRES__POOL__SIZE must"
    And the ConfigError message starts with "Invalid configuration:"

  Scenario: The customize hook runs after the environment is applied
    Given a custom BaseConfig instance that derives the application name from the Postgres database
    When the configuration is built from the settings "POSTGRES__DATABASE=ledger"
    Then the setting "APP_NAME" should be "ledger-service"
    And the setting "OTEL.SERVICE_NAME" should be "ledger-service"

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
      | section  | problem                               | settings                                                                                        | outcome  |
      | Redis    | cluster mode without nodes            | REDIS__MODE=CLUSTER                                                                             | rejected |
      | Redis    | cluster mode with nodes               | REDIS__MODE=CLUSTER; REDIS__CLUSTER__NODES=a:7000,b:7001                                        | accepted |
      | Redis    | a cluster node with a bad port        | REDIS__MODE=CLUSTER; REDIS__CLUSTER__NODES=a:99999                                              | rejected |
      | Redis    | a cluster node without a host         | REDIS__MODE=CLUSTER; REDIS__CLUSTER__NODES=:7000                                                | rejected |
      | Redis    | sentinel mode without a service name  | REDIS__MODE=SENTINEL; REDIS__SENTINEL__NODES=s:26379                                            | rejected |
      | Redis    | sentinel mode with a service name     | REDIS__MODE=SENTINEL; REDIS__SENTINEL__NODES=s:26379; REDIS__SENTINEL__SERVICE_NAME=main        | accepted |
      | Redis    | a sentinel node without a port        | REDIS__MODE=SENTINEL; REDIS__SENTINEL__NODES=s; REDIS__SENTINEL__SERVICE_NAME=main              | rejected |
      | Redis    | an unknown mode                       | REDIS__MODE=RING                                                                                | rejected |
      | Redis    | a client certificate without a key    | REDIS__TLS__IS_ENABLED=true; REDIS__TLS__CERTFILE=/tmp/client.crt                               | rejected |
      | Redis    | a CA file with TLS disabled           | REDIS__TLS__CA_CERTS=/tmp/ca.crt                                                                | rejected |
      | Redis    | an invalid protocol                   | REDIS__PROTOCOL=4                                                                               | rejected |
      | Redis    | a zero socket timeout                 | REDIS__SOCKET_TIMEOUT=0                                                                         | rejected |
      | Redis    | a negative database                   | REDIS__DATABASE=-1                                                                              | rejected |
      | Redis    | a port out of range                   | REDIS__PORT=70000                                                                               | rejected |
      | Keycloak | a server URL that is not a URL        | KEYCLOAK__SERVER_URL=not a url                                                                  | rejected |
      | Keycloak | a server URL that is not http         | KEYCLOAK__SERVER_URL=ftp://keycloak.local                                                       | rejected |
      | Keycloak | a zero timeout                        | KEYCLOAK__TIMEOUT=0                                                                             | rejected |
      | Keycloak | negative retries                      | KEYCLOAK__MAX_RETRIES=-1                                                                        | rejected |
      | Keycloak | a negative token leeway               | KEYCLOAK__TOKEN_VALIDATION__LEEWAY_SECONDS=-1                                                   | rejected |
      | Keycloak | a client key without a certificate    | KEYCLOAK__TLS__CLIENT_KEY_FILE=/tmp/client.key                                                  | rejected |
      | Keycloak | one file for certificate and key      | KEYCLOAK__TLS__CLIENT_CERT_FILE=/tmp/client.pem                                                 | accepted |
      | Keycloak | a client certificate with a key       | KEYCLOAK__TLS__CLIENT_CERT_FILE=/tmp/client.crt; KEYCLOAK__TLS__CLIENT_KEY_FILE=/tmp/client.key | accepted |
      | Keycloak | an https server URL                   | KEYCLOAK__SERVER_URL=https://sso.example.test                                                   | accepted |
      | Postgres | a port of zero                        | POSTGRES__PORT=0                                                                                | rejected |
      | Postgres | a pool size of zero                   | POSTGRES__POOL__SIZE=0                                                                          | rejected |
      | Http     | a port above the range                | HTTP__SERVE_PORT=70000                                                                          | rejected |
      | Http     | an ephemeral port of zero             | HTTP__SERVE_PORT=0                                                                              | accepted |
      | App      | an unknown environment                | ENVIRONMENT=MOON                                                                                | rejected |
      | Logging  | an unknown level                      | LOGGING__LEVEL=loud                                                                             | rejected |
      | Auth     | a short signing key                   | AUTH__SECRET_KEY=short                                                                          | rejected |
      | Auth     | a minimum password length below eight | AUTH__PASSWORD_POLICY__MIN_LENGTH=7                                                             | rejected |
      | Auth     | no hash iterations                    | AUTH__PASSWORD_POLICY__HASH_ITERATIONS=0                                                        | rejected |
      | Auth     | TOTP digits above eight               | AUTH__TOTP__LENGTH=9                                                                            | rejected |

  Scenario Outline: A database section with <problem> is <outcome>
    Given a custom BaseConfig instance
    When the configuration is built from the settings "<settings>"
    Then the configuration should be <outcome>

    Examples: Database checks
      | problem                            | settings                                  | outcome  |
      | the defaults                       | POSTGRES__SCHEMA=public                   | accepted |
      | an unknown SSL mode                | POSTGRES__SSL_MODE=sometimes              | rejected |
      | a client certificate without a key | POSTGRES__SSL_CERT=/tmp/client.crt        | rejected |
      | a negative statement timeout       | POSTGRES__STATEMENT_TIMEOUT_MS=-1         | rejected |
      | a zero connect timeout             | POSTGRES__CONNECT_TIMEOUT=0               | rejected |
      | a negative count threshold         | POSTGRES__COUNT_THRESHOLD=-1              | rejected |
      | a DSN that is not a URL            | POSTGRES__POSTGRES_DSN=not a dsn          | rejected |
      | a verified TLS mode                | POSTGRES__SSL_MODE=verify-full            | accepted |
      | a StarRocks isolation level        | STARROCKS__ISOLATION_LEVEL=SERIALIZABLE   | rejected |
      | StarRocks reading committed rows   | STARROCKS__ISOLATION_LEVEL=READ COMMITTED | accepted |

  Scenario Outline: The environment <environment> is read as <value>
    Given a custom BaseConfig instance
    When the configuration is built from the settings "ENVIRONMENT=<environment>"
    Then the setting "ENVIRONMENT" should be "<value>"

    Examples: Environments
      | environment | value      |
      | PRODUCTION  | PRODUCTION |
      | BETA        | BETA       |
      | ALPHA       | ALPHA      |
      | TEST        | TEST       |
      | DEV         | DEV        |
      | LOCAL       | LOCAL      |

  Scenario Outline: The Keycloak issuer is <case>
    Given a custom BaseConfig instance
    When the configuration is built from the settings "<settings>"
    Then the Keycloak issuer should be "<issuer>"

    Examples: Issuers
      | case                             | settings                                                                            | issuer                                  |
      | derived from server and realm    | KEYCLOAK__SERVER_URL=http://sso.local:8080; KEYCLOAK__REALM_NAME=shop               | http://sso.local:8080/realms/shop       |
      | derived without a trailing slash | KEYCLOAK__SERVER_URL=http://sso.local:8080///; KEYCLOAK__REALM_NAME=shop            | http://sso.local:8080/realms/shop       |
      | taken from the expected issuer   | KEYCLOAK__TOKEN_VALIDATION__EXPECTED_ISSUER=https://public.example.test/realms/shop | https://public.example.test/realms/shop |

  Scenario: Redis passwords are kept out of enumeration
    Given a custom BaseConfig instance
    When the configuration is built from the settings "REDIS__PASSWORD=hunter2; REDIS__SENTINEL__PASSWORD=swordfish"
    Then the serialized configuration should not contain "hunter2"
    And the serialized configuration should not contain "swordfish"
    And the setting "REDIS.PASSWORD" should be "hunter2"

  Scenario Outline: A PostgreSQL DSN fills the connection parts it carries
    When a PostgreSQL configuration is built from the DSN "<dsn>"
    Then the PostgreSQL connection parts should be user "<user>", password "<password>", host "<host>", port <port> and database "<database>"

    Examples: DSN forms
      | dsn                                                    | user   | password | host        | port | database |
      | postgresql://alice:s3cret@db.internal:5433/app         | alice  | s3cret   | db.internal | 5433 | app      |
      | postgresql+psycopg://alice:s3cret@db.internal:5433/app | alice  | s3cret   | db.internal | 5433 | app      |
      | postgresql://bob@db.internal:5432/app                  | bob    |          | db.internal | 5432 | app      |
      | postgresql://al%40ice:p%40ss%2Fw@db.internal:5432/app  | al@ice | p@ss/w   | db.internal | 5432 | app      |

  Scenario: A PostgreSQL DSN carries libpq options
    When a PostgreSQL configuration is built from the DSN "postgresql://alice:s3@db.internal:5432/app?sslmode=verify-full&sslrootcert=/etc/ca.pem&application_name=svc&connect_timeout=7"
    Then the setting "POSTGRES.SSL_MODE" should be "verify-full"
    And the setting "POSTGRES.SSL_ROOT_CERT" should be "/etc/ca.pem"
    And the setting "POSTGRES.APPLICATION_NAME" should be "svc"
    And the setting "POSTGRES.CONNECT_TIMEOUT" should be "7"

  Scenario: Connection parts that are set win over the DSN
    Given a custom BaseConfig instance
    When the configuration is built from the settings "POSTGRES__HOST=override.internal; POSTGRES__POSTGRES_DSN=postgresql://alice:s3cret@db.internal:5433/app"
    Then the PostgreSQL connection parts should be user "alice", password "s3cret", host "override.internal", port 5433 and database "app"

  Scenario: The database password is kept out of the serialized configuration
    When a PostgreSQL configuration is built from the DSN "postgresql://alice:zq9Secret1@db.internal:5433/app"
    Then the serialized configuration should not contain "zq9Secret1"

  Scenario Outline: A PostgreSQL URL is built from the connection parts of <case>
    When a PostgreSQL URL is built from the host "<host>", port <port>, user "<user>", password "<password>" and database "<database>"
    Then the PostgreSQL URL should be "<url>"

    Examples: URLs
      | case                | host     | port | user | password | database | url                                                         |
      | plain parts         | db.local | 5432 | app  | secret   | shop     | postgresql://app:secret@db.local:5432/shop                  |
      | an empty password   | db.local | 5432 | app  |          | shop     | postgresql://app@db.local:5432/shop                         |
      | reserved characters | db.local | 5433 | a@b  | p@ss:/?# | my db    | postgresql://a%40b:p%40ss%3A%2F%3F%23@db.local:5433/my%20db |

  Scenario: The TypeORM data source follows the configured connection parts
    Given a custom BaseConfig instance
    When the TypeORM data source options are built from the settings "POSTGRES__HOST=db.local; POSTGRES__PORT=6000; POSTGRES__USERNAME=app; POSTGRES__DATABASE=shop; POSTGRES__POOL__SIZE=7; POSTGRES__POOL__MAX_OVERFLOW=2"
    Then the data source options should have type "postgres" host "db.local" port 6000 and pool size 9

  Scenario: The TypeORM data source passes timeouts only when they are configured
    Given a custom BaseConfig instance
    When the TypeORM data source options are built from the settings "POSTGRES__STATEMENT_TIMEOUT_MS=700; POSTGRES__LOCK_TIMEOUT_MS=900; POSTGRES__SLOW_QUERY_MS=1300"
    Then the data source options should carry a statement timeout of 700, a lock timeout of 900 and a slow query limit of 1300

  Scenario: The TypeORM data source has no extra timeouts by default
    Given a custom BaseConfig instance
    When the TypeORM data source options are built from the settings ""
    Then the data source options should have no extra timeouts

  Scenario Outline: The TypeORM data source uses TLS mode <mode>
    Given a custom BaseConfig instance
    When the TypeORM data source options are built from the settings "POSTGRES__SSL_MODE=<mode>"
    Then the data source TLS setting should be <tls>

    Examples: TLS modes
      | mode    | tls      |
      | disable | disabled |
      | require | enabled  |

  Scenario: Connection overrides win over the configuration
    Given a custom BaseConfig instance
    And the TypeORM override of the port to 6100
    When the TypeORM data source options are built from the settings "POSTGRES__HOST=db.local; POSTGRES__PORT=6000"
    Then the data source options should have type "postgres" host "db.local" port 6100 and pool size 21

  Scenario: An unset COUNT_THRESHOLD defaults to PAGINATION.MAX_ITEMS
    Given a custom BaseConfig instance
    When the configuration is built from the settings "PAGINATION__MAX_ITEMS=500"
    Then the setting "POSTGRES.COUNT_THRESHOLD" should be "500"
    And the setting "SQLITE.COUNT_THRESHOLD" should be "500"
    And the setting "MYSQL.COUNT_THRESHOLD" should be "500"
    And the setting "STARROCKS.COUNT_THRESHOLD" should be "500"

  Scenario: An explicit COUNT_THRESHOLD wins over PAGINATION.MAX_ITEMS
    Given a custom BaseConfig instance
    When the configuration is built from the settings "PAGINATION__MAX_ITEMS=500; POSTGRES__COUNT_THRESHOLD=20; MYSQL__COUNT_THRESHOLD=10000"
    Then the setting "POSTGRES.COUNT_THRESHOLD" should be "20"
    And the setting "MYSQL.COUNT_THRESHOLD" should be "10000"
    And the setting "SQLITE.COUNT_THRESHOLD" should be "500"

  Scenario: The pagination limit follows PAGINATION.MAX_ITEMS
    Given a custom BaseConfig instance
    When the configuration is built from the settings "PAGINATION__MAX_ITEMS=50"
    And the global configuration is set
    Then pagination of page 5 with size 10 should be accepted
    And pagination of page 6 with size 10 should be rejected as out of range

  Scenario Outline: Removed config keys are absent from the section model
    Given a custom BaseConfig instance
    When the configuration is built from the settings "<setting>=1"
    Then the configuration is rejected with the issue "<setting> does not match any config field"

    Examples:
      | setting                            |
      | AUTH__JWT_ISSUER                   |
      | ELASTIC__MAP_ERRORS                |
      | KAFKA__EMPTY_KEY_FOR_MISSING_KEY   |
      | SCYLLADB__MAX_CONNECTIONS_PER_HOST |
      | HTTP__SSL_KEYFILE                  |
      | VAULT__APPROLE_ROLE_ID             |
