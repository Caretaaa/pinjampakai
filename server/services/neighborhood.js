import { one, query } from '../db/index.js';
import { BlockGraph } from '../structures/graph.js';

/** Bangun graph blok dari tabel block_edges (bobot meter simulasi). */
export async function buildBlockGraph(tx = null) {
  const q = tx ? tx.query.bind(tx) : query;
  const blocks = await q('SELECT * FROM blocks ORDER BY name');
  const edges = await q('SELECT * FROM block_edges');
  const graph = new BlockGraph(
    edges.map((edge) => ({
      from: edge.from_block,
      to: edge.to_block,
      meters: edge.meters,
    })),
  );
  for (const block of blocks) graph._ensure(block.id);
  return { graph, blocks, edges };
}

/** Map jarak meter dari blok asal (Dijkstra), termasuk jarak 0 ke diri sendiri. */
export function distanceMap(graph, fromBlockId) {
  const map = new Map();
  if (!fromBlockId) return map;
  const result = graph.dijkstra(fromBlockId);
  for (const [id, info] of result) map.set(id, info.distance);
  return map;
}

export async function getNeighborhood({ fromBlockId, categoryId = null, limit = 30 } = {}) {
  const { graph, blocks } = await buildBlockGraph();
  const items = await query(
    `SELECT i.*, u.name AS owner_name, u.avatar_url AS owner_avatar,
            u.rating AS owner_rating, u.review_count AS owner_reviews,
            b.name AS block_name, c.name AS category_name, c.slug AS category_slug
     FROM items i
     JOIN users u ON u.id = i.owner_id
     JOIN blocks b ON b.id = i.block_id
     JOIN categories c ON c.id = i.category_id
     WHERE i.moderation_status = 'active' AND i.availability = 'available'
       AND ($1::text IS NULL OR i.category_id = $1)
     ORDER BY i.borrow_count DESC`,
    [categoryId],
  );

  const distances = distanceMap(graph, fromBlockId);
  const pathInfo = fromBlockId ? graph.dijkstra(fromBlockId) : new Map();

  const byBlock = blocks.map((block) => {
    const blockItems = items.filter((item) => item.block_id === block.id);
    return {
      id: block.id,
      name: block.name,
      description: block.description,
      distance_m: distances.get(block.id) ?? null,
      distance_label:
        block.id === fromBlockId
          ? 'Blok kamu'
          : distances.has(block.id)
            ? `${(distances.get(block.id) / 1000).toFixed(2)} km`
            : 'Tidak terhubung',
      path: pathInfo.get(block.id)?.path || [],
      item_count: blockItems.length,
      items: blockItems.slice(0, 4).map((item) => ({
        id: item.id,
        name: item.name,
        condition: item.condition,
        photos: typeof item.photos === 'string' ? JSON.parse(item.photos) : item.photos,
        owner_name: item.owner_name,
        deposit: Number(item.deposit || 0),
      })),
    };
  });

  return {
    graph: {
      vertices: graph.vertices,
      edges: graph.adjacency.size
        ? [...graph.adjacency.entries()].flatMap(([from, neighbors]) =>
            neighbors
              .filter((neighbor) => String(from) < neighbor.id)
              .map((neighbor) => ({
                from,
                to: neighbor.id,
                meters: neighbor.meters,
              })),
          )
        : [],
    },
    blocks: byBlock.sort((a, b) => {
      if (a.distance_m == null) return 1;
      if (b.distance_m == null) return -1;
      return a.distance_m - b.distance_m;
    }),
    closest_blocks: byBlock
      .filter((block) => block.id !== fromBlockId && block.distance_m != null)
      .sort((a, b) => a.distance_m - b.distance_m)
      .slice(0, 3),
    items: items
      .map((item) => ({
        ...item,
        distance_m: distances.get(item.block_id) ?? null,
      }))
      .sort((a, b) => (a.distance_m ?? 1e9) - (b.distance_m ?? 1e9))
      .slice(0, Math.min(Math.max(Number(limit) || 30, 1), 60)),
  };
}
