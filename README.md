# microplex

A lightweight, zero-allocation Entity Component System for TypeScript.
API-compatible drop-in inspired by [miniplex](https://github.com/hmans/miniplex).

- **Tiny** single file, no dependencies, fully typed.
- **Fast** index-based iteration, no per-frame allocations in the hot path.
- **Familiar** `world.with(...)`, `.first`, `.size`, `.where(...)`, `onEntityAdded`, `onEntityRemoved`. If you've used miniplex, you already know the API.
- **Predictable** swap-remove for O(1) entity removal; cached queries; reused iterator result objects.

> microplex is not a fork of miniplex. It's an independent implementation written from scratch, deliberately mirroring miniplex's surface so you can migrate between the two with minimal changes. See [Credits & inspiration](#credits--inspiration).

## Installation

Not currently published to npm. Use it directly from this repo:

```bash
# As a git dependency
npm install github:<your-username>/microplex

# Or just copy src/microplex.ts into your project — it has no dependencies.
```

## Quick start

```typescript
import { World } from "./microplex";

// Describe your entities with a TypeScript type.
type Entity = {
  position?: { x: number; y: number };
  velocity?: { x: number; y: number };
  health?: number;
  player?: true;
};

const world = new World<Entity>();

// Add some entities — plain objects.
world.add({
  position: { x: 0, y: 0 },
  velocity: { x: 1, y: 0 },
  health: 100,
  player: true,
});

world.add({
  position: { x: 10, y: 5 },
  velocity: { x: 0, y: -1 },
});

// Cached query — same component set always returns the same Query object.
const movers = world.with("position", "velocity");

// Hot-path iteration. Zero allocations per frame.
function tick(dt: number) {
  for (let i = 0; i < movers.size; i++) {
    const e = movers.entities[i];
    e.position.x += e.velocity.x * dt;
    e.position.y += e.velocity.y * dt;
  }
}
```

TypeScript narrows the entity inside a query: `e.position` and `e.velocity` are non-nullable inside `movers`.

## API

### `World<E>`

The container for all entities. `E` is your entity type.

```typescript
const world = new World<Entity>();
```

#### `world.add(entity: E): E`

Adds an entity and returns the same reference. The entity is automatically added to every matching cached query.

#### `world.remove(entity: E): void`

Removes an entity from the world and from every query that contains it.

#### `world.with(...keys): Query<E, ...>`

Returns a cached query of all entities that have *every* listed component. Calling `with` with the same set of keys (in any order) returns the same `Query` instance.

```typescript
const enemies = world.with("position", "health", "enemy");
```

The returned type narrows: inside `enemies.entities`, all listed components are guaranteed non-nullable.

#### `world.where(predicate): FilteredQuery<E>`

A cold-path filter directly on the world. Allocates an array — do not call inside your game loop.

```typescript
const target = world.where(e => e.id === someId).first;
```

#### `world.reindex(entity: E): void`

Call this after mutating an entity's components directly (adding or removing a key) so cached queries can update their membership.

```typescript
entity.health = 100;
world.reindex(entity); // queries that require `health` now include this entity
```

#### `world.clear(): void`

Removes all entities and resets all queries. Query references remain valid and will re-fill as you `add` new entities.

#### `world.size: number`

Total number of entities in the world.

---

### `Query<E, T>`

A live, cached view of entities matching a set of required components. Created via `world.with(...)`.

#### `query.entities: T[]`

Dense array of matching entities. **Iterate by index for the hot path:**

```typescript
for (let i = 0; i < query.size; i++) {
  const e = query.entities[i];
  // ...
}
```

#### `query.size: number`

Number of matching entities. Use this as the loop bound, not `entities.length` — the underlying array may be longer than the active count (microplex avoids re-allocating it).

#### `query.first: T | undefined`

The first matching entity, or `undefined`.

#### `query.has(entity): boolean`

O(1) membership check.

#### `query.where(predicate): FilteredQuery<T>`

Cold-path filter scoped to this query's results. Allocates - do not use in the hot path.

#### `query.onEntityAdded` / `query.onEntityRemoved`

Subscribe to entity lifecycle events for this query. Returns an unsubscribe function.

```typescript
const unsub = query.onEntityAdded.subscribe(entity => {
  console.log("new entity matches", entity);
});

// later
unsub();
```

#### `for...of` iteration

Queries are iterable. The iterator reuses a single result object to minimize per-iteration allocations, but **index-based iteration is still faster** in tight loops.

```typescript
for (const entity of query) {
  // ...
}
```

---

### `FilteredQuery<T>`

Returned from `.where(...)`. Read-only snapshot of entities matching a predicate at the moment `where` was called. Exposes `.entities`, `.size`, `.first`, and `for...of` iteration.

> FilteredQuery does **not** update when the underlying world changes. Re-call `.where(...)` to refresh.

---

### `WithRequired<E, K>`

Type helper. Given an entity type `E` and a union of keys `K`, returns `E` with those keys guaranteed non-nullable. Used internally by `world.with(...)`; exported for when you need to write functions that take narrowed entities.

```typescript
import type { WithRequired } from "./microplex";

type Mover = WithRequired<Entity, "position" | "velocity">;

function move(e: Mover, dt: number) {
  e.position.x += e.velocity.x * dt; // no `?.` needed
}
```

## Differences from miniplex

microplex is API-compatible for the common surface but is intentionally smaller:

- **No React bindings.** Subscribe to `onEntityAdded` / `onEntityRemoved` and call `useSyncExternalStore` (or your framework's equivalent) yourself if you need reactivity.
- **No archetypes, no event ordering guarantees beyond "listeners fire in subscribe order."**
- **No serialization helpers.**
- **No JSX `<Entity>` / `<Component>` components.**
- **Explicit `reindex`.** miniplex tracks component changes via internal machinery; microplex requires you to call `world.reindex(entity)` after adding or removing a component. In exchange, microplex doesn't attach any internal fields to your entities.

If you need any of the above, use miniplex - it's excellent and well-supported.

## Credits & inspiration

microplex is heavily inspired by [miniplex](https://github.com/hmans/miniplex) by [Hendrik Mans](https://github.com/hmans), whose API design made ECS feel natural in TypeScript. The surface area — `world.with(...)`, `.first`, `.size`, `.where(...)`, `onEntityAdded`, `onEntityRemoved` - deliberately mirrors miniplex's so you can migrate between the two with minimal changes.

This is an independent implementation written from scratch. No miniplex source code is used. If you want a more feature-rich ECS with React bindings and a mature ecosystem, use miniplex. If you want a tiny single-file dependency with predictable allocation behavior in the hot path, microplex may suit you.

## License

[MIT](./LICENSE) © Rasmus Hassenkam Pedersen