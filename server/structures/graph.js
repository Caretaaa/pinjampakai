/**
 * GRAPH — kedekatan blok/rumah warga (adjacency list, undirected, weighted).
 * Vertex = blok, edge = hubungan jalan/lorong dengan bobot meter (simulasi).
 * BFS dipakai untuk "berapa blok jauhnya"; Dijkstra untuk jarak terdekat nyata.
 *
 * Dijkstra di sini O(V^2) karena jumlah blok komunitas kecil; mudah dibaca.
 */
export class BlockGraph {
  constructor(edges = []) {
    this.adjacency = new Map();
    for (const edge of edges) this.addEdge(edge.from, edge.to, edge.meters);
  }

  _ensure(vertex) {
    const key = String(vertex);
    if (!this.adjacency.has(key)) this.adjacency.set(key, []);
    return key;
  }

  addEdge(from, to, meters) {
    const weight = Number(meters);
    if (from == null || to == null) return this;
    if (!Number.isFinite(weight) || weight <= 0) return this;
    const a = this._ensure(from);
    const b = this._ensure(to);
    if (a === b) return this;

    const upsert = (list, target) => {
      const found = list.find((edge) => edge.id === target);
      if (found) found.meters = Math.min(found.meters, weight);
      else list.push({ id: target, meters: weight });
    };
    upsert(this.adjacency.get(a), b);
    upsert(this.adjacency.get(b), a);
    return this;
  }

  get vertices() {
    return [...this.adjacency.keys()];
  }

  neighbors(id) {
    return this.adjacency.get(String(id)) || [];
  }

  /** BFS: jumlah hop minimum; jarak = total bobot sepanjang pohon BFS. */
  bfs(startId, { maxHops = Infinity } = {}) {
    const start = String(startId);
    if (!this.adjacency.has(start)) return [];
    const visited = new Set([start]);
    const queue = [{ id: start, hops: 0, distance: 0, path: [start] }];
    const result = [];
    let cursor = 0;

    while (cursor < queue.length) {
      const current = queue[cursor];
      cursor += 1;
      if (current.hops >= maxHops) continue;
      for (const neighbor of this.neighbors(current.id)) {
        if (visited.has(neighbor.id)) continue;
        visited.add(neighbor.id);
        const next = {
          id: neighbor.id,
          hops: current.hops + 1,
          distance: current.distance + neighbor.meters,
          path: [...current.path, neighbor.id],
        };
        queue.push(next);
        result.push(next);
      }
    }
    return result;
  }

  /** Dijkstra: Map<vertex, { distance, path }> untuk semua vertex terjangkau. */
  dijkstra(startId) {
    const start = String(startId);
    const distances = new Map();
    const previous = new Map();
    const visited = new Set();

    if (!this.adjacency.has(start)) return distances;
    for (const vertex of this.adjacency.keys()) distances.set(vertex, Infinity);
    distances.set(start, 0);

    while (visited.size < this.adjacency.size) {
      let current = null;
      let best = Infinity;
      for (const [vertex, distance] of distances) {
        if (!visited.has(vertex) && distance < best) {
          best = distance;
          current = vertex;
        }
      }
      if (current == null) break;
      visited.add(current);

      for (const neighbor of this.neighbors(current)) {
        if (visited.has(neighbor.id)) continue;
        const candidate = distances.get(current) + neighbor.meters;
        if (candidate < distances.get(neighbor.id)) {
          distances.set(neighbor.id, candidate);
          previous.set(neighbor.id, current);
        }
      }
    }

    const result = new Map();
    for (const [vertex, distance] of distances) {
      if (!Number.isFinite(distance)) continue;
      const path = [vertex];
      let cursor = vertex;
      while (cursor !== start) {
        cursor = previous.get(cursor);
        if (!cursor) break;
        path.unshift(cursor);
      }
      result.set(vertex, { distance, path });
    }
    return result;
  }

  nearestBlocks(startId, { maxDistance = Infinity, maxHops = Infinity } = {}) {
    const hopsMap = new Map(this.bfs(startId).map((row) => [row.id, row.hops]));
    const result = [];
    for (const [id, info] of this.dijkstra(startId)) {
      if (id === String(startId)) continue;
      if (info.distance > maxDistance) continue;
      const hops = hopsMap.get(id) ?? Infinity;
      if (hops > maxHops) continue;
      result.push({ id, distance: info.distance, hops, path: info.path });
    }
    return result.sort((a, b) => a.distance - b.distance);
  }

  pathBetween(a, b) {
    const info = this.dijkstra(a).get(String(b));
    return info ? { distance: info.distance, path: info.path } : null;
  }
}
