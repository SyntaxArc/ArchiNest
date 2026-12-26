import { ArraysMockMixin } from '../resources/arrays/arrays.mock.js';
import { ClusterMockMixin } from '../resources/cluster/cluster.mock.js';
import { HashesMockMixin } from '../resources/hashes/hashes.mock.js';
import { KeysMockMixin } from '../resources/keys/keys.mock.js';
import { ListsMockMixin } from '../resources/lists/lists.mock.js';
import { PubsubMockMixin } from '../resources/pubsub/pubsub.mock.js';
import { SetsMockMixin } from '../resources/sets/sets.mock.js';
import { SortedSetsMockMixin } from '../resources/sorted-sets/sorted-sets.mock.js';
import { StreamsMockMixin } from '../resources/streams/streams.mock.js';
import { StringsMockMixin } from '../resources/strings/strings.mock.js';
import { MockBase } from './mock-base.js';

const KeyValueCommands = StringsMockMixin(KeysMockMixin(MockBase));
const CollectionCommands = SortedSetsMockMixin(SetsMockMixin(ListsMockMixin(HashesMockMixin(KeyValueCommands))));
const MessagingCommands = PubsubMockMixin(StreamsMockMixin(CollectionCommands));

export class RedisMockCommands extends ArraysMockMixin(ClusterMockMixin(MessagingCommands)) {}
