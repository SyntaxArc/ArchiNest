import type { ClusterNodeInfo, ClusterSlotRange } from '../resources/cluster/cluster.types.js';
import type { ScoredMember } from '../resources/sorted-sets/sorted-sets.types.js';

export function parseScored(reply: unknown): ScoredMember[] {
  if (!Array.isArray(reply) || reply.length === 0) return [];
  if (Array.isArray(reply[0])) {
    return (reply as [string, string | number][]).map(([member, score]) => ({ member, score: Number(score) }));
  }
  const flat = reply as (string | number)[];
  const members: ScoredMember[] = [];
  for (let index = 0; index + 1 < flat.length; index += 2) {
    members.push({ member: String(flat[index]), score: Number(flat[index + 1]) });
  }
  return members;
}

export function parseInfo(text: string): Record<string, string> {
  const info: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const separator = line.indexOf(':');
    if (separator > 0) info[line.slice(0, separator)] = line.slice(separator + 1).trim();
  }
  return info;
}

export function parseClientList(text: string): Record<string, string>[] {
  return text
    .split(/\r?\n/)
    .filter((line) => line !== '')
    .map((line) =>
      Object.fromEntries(
        line.split(' ').map((pair) => {
          const separator = pair.indexOf('=');
          return [pair.slice(0, separator), pair.slice(separator + 1)];
        }),
      ),
    );
}

export function parseClusterNodes(text: string): ClusterNodeInfo[] {
  const nodes: ClusterNodeInfo[] = [];
  for (const line of text.split(/\r?\n/)) {
    const parts = line.trim().split(' ');
    if (parts.length < 8) continue;
    const [id, address, flags, master, , , , linkState, ...slotTokens] = parts as [
      string,
      string,
      string,
      string,
      string,
      string,
      string,
      string,
      ...string[],
    ];
    const slots: [number, number][] = [];
    for (const token of slotTokens) {
      if (token.startsWith('[')) continue;
      const [start, end] = token.split('-');
      slots.push([Number(start), Number(end ?? start)]);
    }
    nodes.push({
      id,
      address: address.split('@', 1)[0] as string,
      flags: flags.split(','),
      master: master === '-' ? null : master,
      linkState,
      slots,
    });
  }
  return nodes;
}

export function parseClusterSlots(reply: unknown): ClusterSlotRange[] {
  if (!Array.isArray(reply)) return [];
  return (reply as unknown[][]).map((entry) => {
    const [start, end, ...nodes] = entry as [number, number, ...unknown[][]];
    return {
      start: Number(start),
      end: Number(end),
      nodes: nodes.map((node) => ({ host: String(node[0]), port: Number(node[1]) })),
    };
  });
}
