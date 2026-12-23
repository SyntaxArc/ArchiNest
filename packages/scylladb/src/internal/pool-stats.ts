import type { Client } from 'cassandra-driver';
import type { ScyllaDBPoolStats } from '../ports/scylladb.types.js';

export function collectPoolStats(client: Client): ScyllaDBPoolStats {
  const state = client.getState();
  const hosts = state.getConnectedHosts().map((host) => ({
    host: host.address,
    openConnections: state.getOpenConnections(host),
    inFlightQueries: state.getInFlightQueries(host),
  }));
  return {
    monitoringEnabled: true,
    hosts,
    totalHosts: hosts.length,
    totalOpenConnections: hosts.reduce((sum, host) => sum + host.openConnections, 0),
    totalInFlightQueries: hosts.reduce((sum, host) => sum + host.inFlightQueries, 0),
  };
}
