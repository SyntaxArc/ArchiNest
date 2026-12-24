import type { Cluster, Command, Redis } from 'ioredis';

export type RedisCommandRouting = Readonly<Record<string, { readonly readOnly: boolean }>>;

export function applyCommandRouting(cluster: Cluster, routing: RedisCommandRouting): void {
  const readOnly = new Map(Object.entries(routing).map(([name, route]) => [name.toLowerCase(), route.readOnly]));
  const routeOf = (command: Command): boolean | undefined => readOnly.get(command.name.toLowerCase());
  if (cluster.options.scaleReads === 'all') {
    cluster.options.scaleReads = (nodes: Redis[], command: Command) =>
      nodes[routeOf(command) === false ? 0 : Math.floor(Math.random() * nodes.length)] as Redis;
  }
  const send = cluster.sendCommand.bind(cluster);
  cluster.sendCommand = (command, stream, node) => {
    if (routeOf(command) === true) command.isReadOnly = true;
    return send(command, stream, node);
  };
}
