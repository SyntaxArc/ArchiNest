# @archinest/scylladb

ScyllaDB and Cassandra for NestJS applications, built on `cassandra-driver`.

```ts
ScyllaDBModule.forRoot({ config: config.SCYLLADB });
```

Inject `ScyllaDBPort`. CQL takes `?` and `:name` placeholders. Settings are read from `SCYLLADB__*`.

For tracing, start the process with `node --import @archinest/observability/register`; the `cassandra-driver` instrumentation is on by default.
