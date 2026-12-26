export type Constructor<T> = new (...args: any[]) => T;

export type Mixin<TBase, TPort> = TBase & Constructor<Pick<TPort, keyof TPort>>;
