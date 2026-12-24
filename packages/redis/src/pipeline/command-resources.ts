import type { Logger } from '@nestjs/common';
import type { RedisConnection } from '../internal/connection.js';
import type { RedisCommandResources } from '../ports/pipeline.types.js';
import { ArraysAdapter } from '../resources/arrays/arrays.adapter.js';
import { HashesAdapter } from '../resources/hashes/hashes.adapter.js';
import { KeysAdapter } from '../resources/keys/keys.adapter.js';
import { ListsAdapter } from '../resources/lists/lists.adapter.js';
import { PubsubAdapter } from '../resources/pubsub/pubsub.adapter.js';
import { SetsAdapter } from '../resources/sets/sets.adapter.js';
import { SortedSetsAdapter } from '../resources/sorted-sets/sorted-sets.adapter.js';
import { StreamsAdapter } from '../resources/streams/streams.adapter.js';
import { StringsAdapter } from '../resources/strings/strings.adapter.js';

export function commandResources(connection: RedisConnection, logger: Logger): RedisCommandResources {
  return {
    keys: new KeysAdapter(connection),
    strings: new StringsAdapter(connection),
    hashes: new HashesAdapter(connection),
    lists: new ListsAdapter(connection),
    sets: new SetsAdapter(connection),
    sortedSets: new SortedSetsAdapter(connection),
    streams: new StreamsAdapter(connection),
    arrays: new ArraysAdapter(connection),
    pubsub: new PubsubAdapter(connection, logger),
  };
}
