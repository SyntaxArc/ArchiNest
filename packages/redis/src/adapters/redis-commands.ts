import { CommandBase } from '../internal/command-base.js';
import { ArraysMixin } from '../resources/arrays/arrays.adapter.js';
import { ClusterMixin } from '../resources/cluster/cluster.adapter.js';
import { HashesMixin } from '../resources/hashes/hashes.adapter.js';
import { KeysMixin } from '../resources/keys/keys.adapter.js';
import { ListsMixin } from '../resources/lists/lists.adapter.js';
import { PubsubMixin } from '../resources/pubsub/pubsub.adapter.js';
import { SetsMixin } from '../resources/sets/sets.adapter.js';
import { SortedSetsMixin } from '../resources/sorted-sets/sorted-sets.adapter.js';
import { StreamsMixin } from '../resources/streams/streams.adapter.js';
import { StringsMixin } from '../resources/strings/strings.adapter.js';

const KeyValueCommands = StringsMixin(KeysMixin(CommandBase));
const CollectionCommands = SortedSetsMixin(SetsMixin(ListsMixin(HashesMixin(KeyValueCommands))));
const MessagingCommands = PubsubMixin(StreamsMixin(CollectionCommands));

export class RedisCommands extends ArraysMixin(ClusterMixin(MessagingCommands)) {}
