/**
 * microplex — a lightweight, zero-allocation ECS for TypeScript.
 *
 * - Index-based iteration with no per-frame allocations in the hot path.
 * - Cached queries; same component set always returns the same Query.
 * - O(1) swap-remove.
 * - Fully typed.
 */

type Listener<T> = (value: T) => void;

class MiniEmitter<T> {
  private listeners: Listener<T>[] = [];

  public subscribe(fn: Listener<T>): () => void {
    this.listeners.push(fn);
    return () => {
      const idx = this.listeners.indexOf(fn);
      if (idx !== -1) this.listeners.splice(idx, 1);
    };
  }

  public emit(value: T): void {
    for (let i = 0; i < this.listeners.length; i++) {
      this.listeners[i](value);
    }
  }

  public get listenerCount(): number {
    return this.listeners.length;
  }
}

/**
 * Given an entity type E and a union of keys K, produce the entity type
 * where every key in K is guaranteed to be present and non-nullable.
 */
export type WithRequired<E, K extends keyof E> = E & {
  [P in K]-?: NonNullable<E[P]>;
};

/**
 * A live, cached view of all entities matching a set of required components.
 *
 * @template E - The base entity type of the world.
 * @template T - The narrowed entity type (E with required keys guaranteed present).
 */
export class Query<E extends Record<string, unknown>, T extends E = E> {
  /** Dense array of matching entities. Iterate with: `for (let i = 0; i < q.size; i++)` */
  public readonly entities: T[] = [];

  /** Number of matching entities. */
  public size = 0;

  /** First matching entity, or undefined. */
  public get first(): T | undefined {
    return this.size > 0 ? this.entities[0] : undefined;
  }

  /** Component keys this query requires. */
  public readonly keys: readonly string[];

  public readonly onEntityAdded = new MiniEmitter<T>();
  public readonly onEntityRemoved = new MiniEmitter<T>();

  private entityIndex = new Map<T, number>();

  constructor(keys: string[]) {
    this.keys = keys;
  }

  /** Check if an entity has all components this query requires. */
  public matches(entity: E): entity is T {
    for (let i = 0; i < this.keys.length; i++) {
      if (entity[this.keys[i]] === undefined) return false;
    }
    return true;
  }

  public _add(entity: T): void {
    if (this.entityIndex.has(entity)) return;

    const idx = this.size;
    if (idx < this.entities.length) {
      this.entities[idx] = entity;
    } else {
      this.entities.push(entity);
    }
    this.entityIndex.set(entity, idx);
    this.size++;

    if (this.onEntityAdded.listenerCount > 0) {
      this.onEntityAdded.emit(entity);
    }
  }

  public _remove(entity: T): void {
    const idx = this.entityIndex.get(entity);
    if (idx === undefined) return;

    const lastIdx = this.size - 1;
    if (idx !== lastIdx) {
      const lastEntity = this.entities[lastIdx];
      this.entities[idx] = lastEntity;
      this.entityIndex.set(lastEntity, idx);
    }
    this.size--;
    this.entityIndex.delete(entity);

    if (this.onEntityRemoved.listenerCount > 0) {
      this.onEntityRemoved.emit(entity);
    }
  }

  /** O(1) membership check. */
  public has(entity: T): boolean {
    return this.entityIndex.has(entity);
  }

  public _clear(): void {
    this.size = 0;
    this.entityIndex.clear();
  }

  /**
   * Cold-path filter. Returns a FilteredQuery with .first and iteration.
   * Allocates — do not use in the hot path.
   */
  public where(predicate: (entity: T) => boolean): FilteredQuery<T> {
    return new FilteredQuery(this, predicate);
  }

  [Symbol.iterator](): QueryIterator<E, T> {
    return new QueryIterator(this);
  }
}

class QueryIterator<E extends Record<string, unknown>, T extends E> {
  private query: Query<E, T>;
  private index = 0;
  private result: IteratorResult<T, undefined> = {
    value: undefined as unknown as T,
    done: false,
  };

  constructor(query: Query<E, T>) {
    this.query = query;
  }

  next(): IteratorResult<T, undefined> {
    if (this.index < this.query.size) {
      this.result.value = this.query.entities[this.index++];
      this.result.done = false;
    } else {
      this.result.value = undefined as unknown as T;
      this.result.done = true;
    }
    return this.result;
  }
}

/**
 * Cold-path filtered view of a query. Supports .first, .size, and iteration.
 * Allocates a filtered array on construction — do not use in the hot path.
 */
export class FilteredQuery<T> {
  public readonly entities: T[];

  constructor(
    source: { entities: T[]; size: number },
    predicate: (entity: T) => boolean,
  ) {
    this.entities = [];
    for (let i = 0; i < source.size; i++) {
      if (predicate(source.entities[i])) {
        this.entities.push(source.entities[i]);
      }
    }
  }

  public get first(): T | undefined {
    return this.entities.length > 0 ? this.entities[0] : undefined;
  }

  public get size(): number {
    return this.entities.length;
  }

  [Symbol.iterator](): IterableIterator<T> {
    return this.entities[Symbol.iterator]();
  }
}

export class World<E extends Record<string, unknown>> {
  private allEntities: E[] = [];
  private entityCount = 0;

  private queryCache = new Map<string, Query<E>>();
  private queryList: Query<E>[] = [];

  /**
   * Get (or create) a cached query for entities that have all the given components.
   * Calling with the same component set always returns the same Query instance.
   */
  public with<K extends keyof E & string>(
    ...keys: K[]
  ): Query<E, WithRequired<E, K>> {
    const sorted = keys.slice().sort();
    const cacheKey = sorted.join(",");

    const cached = this.queryCache.get(cacheKey);
    if (cached) return cached as unknown as Query<E, WithRequired<E, K>>;

    const query = new Query<E, WithRequired<E, K>>(sorted as string[]);
    this.queryCache.set(cacheKey, query as unknown as Query<E>);
    this.queryList.push(query as unknown as Query<E>);

    for (let i = 0; i < this.entityCount; i++) {
      const e = this.allEntities[i];
      if (query.matches(e)) {
        query._add(e);
      }
    }

    return query;
  }

  /**
   * Cold-path filter over all entities in the world. Allocates — do not use in the hot path.
   */
  public where(predicate: (entity: E) => boolean): FilteredQuery<E> {
    return new FilteredQuery(
      { entities: this.allEntities, size: this.entityCount },
      predicate,
    );
  }

  /** Add an entity to the world. Returns the same reference. */
  public add(entity: E): E {
    if (this.entityCount < this.allEntities.length) {
      this.allEntities[this.entityCount] = entity;
    } else {
      this.allEntities.push(entity);
    }
    this.entityCount++;

    for (let i = 0; i < this.queryList.length; i++) {
      const q = this.queryList[i];
      if (q.matches(entity)) {
        q._add(entity);
      }
    }

    return entity;
  }

  /** Remove an entity from the world. */
  public remove(entity: E): void {
    let found = false;
    for (let i = 0; i < this.entityCount; i++) {
      if (this.allEntities[i] === entity) {
        const lastIdx = this.entityCount - 1;
        if (i !== lastIdx) {
          this.allEntities[i] = this.allEntities[lastIdx];
        }
        this.entityCount--;
        found = true;
        break;
      }
    }

    if (!found) return;

    for (let i = 0; i < this.queryList.length; i++) {
      this.queryList[i]._remove(entity as never);
    }
  }

  /**
   * Re-evaluate query membership for an entity after its components change.
   * Call this after adding or removing a component key directly on an entity.
   */
  public reindex(entity: E): void {
    for (let i = 0; i < this.queryList.length; i++) {
      const q = this.queryList[i];
      const isMatch = q.matches(entity);
      const isTracked = q.has(entity as never);

      if (isMatch && !isTracked) {
        q._add(entity as never);
      } else if (isTracked && !isMatch) {
        q._remove(entity as never);
      }
    }
  }

  /** Remove all entities and reset all queries. Query references remain valid. */
  public clear(): void {
    this.entityCount = 0;

    for (let i = 0; i < this.queryList.length; i++) {
      this.queryList[i]._clear();
    }
  }

  /** Total number of entities in the world. */
  public get size(): number {
    return this.entityCount;
  }
}
