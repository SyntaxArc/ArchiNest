export class ClientState {
  readonly rotatedSecrets = new Map<string, string>();
  readonly nodes = new Map<string, Set<string>>();

  clear(): void {
    this.rotatedSecrets.clear();
    this.nodes.clear();
  }
}
