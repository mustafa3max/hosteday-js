/**
 * Lightweight reactive state container supporting both callback subscriptions
 * and AsyncIterable streams with optional immediate replay of current state.
 */

export type StateListener<T> = (value: T) => void;

interface StreamWaiter<T> {
  resolve: (result: IteratorResult<T>) => void;
}

class AsyncQueue<T> implements AsyncIterableIterator<T> {
  private readonly buffer: T[] = [];
  private readonly waiters: StreamWaiter<T>[] = [];
  private closed = false;
  private readonly onDispose: () => void;

  constructor(onDispose: () => void) {
    this.onDispose = onDispose;
  }

  push(value: T): void {
    if (this.closed) {
      return;
    }
    const waiter = this.waiters.shift();
    if (waiter) {
      waiter.resolve({ value, done: false });
    } else {
      this.buffer.push(value);
    }
  }

  close(): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    while (this.waiters.length > 0) {
      const waiter = this.waiters.shift();
      waiter?.resolve({ value: undefined as unknown as T, done: true });
    }
  }

  [Symbol.asyncIterator](): AsyncIterableIterator<T> {
    return this;
  }

  next(): Promise<IteratorResult<T>> {
    if (this.buffer.length > 0) {
      const value = this.buffer.shift() as T;
      return Promise.resolve({ value, done: false });
    }
    if (this.closed) {
      return Promise.resolve({ value: undefined as unknown as T, done: true });
    }
    return new Promise<IteratorResult<T>>((resolve) => {
      this.waiters.push({ resolve });
    });
  }

  return(): Promise<IteratorResult<T>> {
    this.close();
    this.onDispose();
    return Promise.resolve({ value: undefined as unknown as T, done: true });
  }
}

export interface ObservableStateOptions {
  distinctUntilChanged?: boolean;
}

export class ObservableState<T> {
  private _value: T;
  private readonly _distinctUntilChanged: boolean;
  private readonly _listeners = new Set<StateListener<T>>();
  private readonly _queues = new Set<AsyncQueue<T>>();
  private _closed = false;

  constructor(initialValue: T, options: ObservableStateOptions = {}) {
    this._value = initialValue;
    this._distinctUntilChanged = options.distinctUntilChanged ?? false;
  }

  get value(): T {
    return this._value;
  }

  get isClosed(): boolean {
    return this._closed;
  }

  emit(nextValue: T): void {
    if (this._closed) {
      return;
    }
    if (this._distinctUntilChanged && Object.is(this._value, nextValue)) {
      return;
    }
    this._value = nextValue;
    for (const listener of [...this._listeners]) {
      try {
        listener(nextValue);
      } catch {
        // Isolate subscriber errors so other listeners continue receiving updates.
      }
    }
    for (const queue of [...this._queues]) {
      queue.push(nextValue);
    }
  }

  subscribe(
    listener: StateListener<T>,
    options: { replayCurrent?: boolean } = {},
  ): () => void {
    const replayCurrent = options.replayCurrent ?? true;
    if (this._closed) {
      return () => {};
    }
    this._listeners.add(listener);
    if (replayCurrent) {
      try {
        listener(this._value);
      } catch {
        // Ignore subscriber error during initial replay.
      }
    }
    return () => {
      this._listeners.delete(listener);
    };
  }

  stream(options: { replayCurrent?: boolean } = {}): AsyncIterableIterator<T> {
    const replayCurrent = options.replayCurrent ?? true;
    const queue = new AsyncQueue<T>(() => {
      this._queues.delete(queue);
    });
    if (this._closed) {
      queue.close();
      return queue;
    }
    this._queues.add(queue);
    if (replayCurrent) {
      queue.push(this._value);
    }
    return queue;
  }

  close(): void {
    if (this._closed) {
      return;
    }
    this._closed = true;
    this._listeners.clear();
    for (const queue of [...this._queues]) {
      queue.close();
    }
    this._queues.clear();
  }
}
