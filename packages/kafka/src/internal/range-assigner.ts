import type { ClusterMetadata, ExtendedGroupProtocolSubscription, GroupPartitionsAssignments } from '@platformatic/kafka';

export function rangeAssigner(
  _current: string,
  members: Map<string, ExtendedGroupProtocolSubscription>,
  topics: Set<string>,
  metadata: ClusterMetadata,
): GroupPartitionsAssignments[] {
  const assignments = new Map<string, GroupPartitionsAssignments>(
    [...members.keys()].sort().map((memberId) => [memberId, { memberId, assignments: new Map() }]),
  );
  for (const topic of topics) {
    const count = metadata.topics.get(topic)?.partitionsCount ?? 0;
    const subscribers = [...assignments.keys()].filter((id) => members.get(id)?.topics?.includes(topic) ?? true);
    let next = 0;
    subscribers.forEach((memberId, index) => {
      const size = Math.floor(count / subscribers.length) + (index < count % subscribers.length ? 1 : 0);
      if (size === 0) return;
      const partitions = Array.from({ length: size }, (_, offset) => next + offset);
      next += size;
      assignments.get(memberId)?.assignments.set(topic, { topic, partitions });
    });
  }
  return [...assignments.values()];
}
