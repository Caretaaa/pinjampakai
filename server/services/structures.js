import { query } from '../db/index.js';
import { Queue } from '../structures/queue.js';
import { LinkedList } from '../structures/linkedList.js';
import { countCategoryBreakdown, countItemsRecursive } from '../structures/recursive.js';
import { loadCategoryData } from './categories.js';
import { buildBlockGraph, distanceMap } from './neighborhood.js';
import { getUndoState } from './undo.js';
import { todayISO } from '../utils/dates.js';

/**
 * Menampilkan kondisi struktur data yang benar-benar dipakai aplikasi:
 * tree kategori, linked list ketersediaan, queue FIFO, graph kedekatan, stack undo.
 */
export async function getStructuresOverview(viewer) {
  const { tree, nested, items, breakdown } = await loadCategoryData();

  const availableRows = await query(
    `SELECT i.id, i.name, i.availability, i.block_id, b.name AS block_name
     FROM items i JOIN blocks b ON b.id = i.block_id
     WHERE i.availability = 'available' AND i.moderation_status = 'active'
     ORDER BY i.created_at DESC`,
  );
  const availableList = new LinkedList(
    availableRows.map((row, index) => ({
      id: row.id,
      name: row.name,
      block_name: row.block_name,
      node: index + 1,
    })),
  );
  const availableArray = [];
  availableList.traverse((item, index) =>
    availableArray.push({ ...item, index, next: index + 1 }),
  );

  const queueRows = await query(
    `SELECT q.*, i.name AS item_name, u.name AS user_name, b.name AS block_name
     FROM queue_entries q
     JOIN items i ON i.id = q.item_id
     JOIN users u ON u.id = q.user_id
     LEFT JOIN blocks b ON b.id = u.block_id
     WHERE q.status IN ('waiting','next','ready')
     ORDER BY q.item_id, q.position`,
  );
  const queueGroups = new Map();
  for (const row of queueRows) {
    if (!queueGroups.has(row.item_id)) {
      queueGroups.set(row.item_id, {
        item: { id: row.item_id, name: row.item_name },
        queue: new Queue(),
      });
    }
    queueGroups.get(row.item_id).queue.enqueue({
      id: row.id,
      position: row.position,
      status: row.status,
      user_name: row.user_name,
      block_name: row.block_name,
      joined_at: row.joined_at,
    });
  }
  const queues = [...queueGroups.values()].map((group) => ({
    item: group.item,
    head: group.queue.peek(),
    size: group.queue.size,
    isEmpty: group.queue.isEmpty(),
    entries: group.queue.toArray(),
  }));

  const { graph, blocks, edges } = await buildBlockGraph();
  const distances = distanceMap(graph, viewer?.block_id);
  const dijkstra = viewer?.block_id ? graph.dijkstra(viewer.block_id) : new Map();
  const graphNodes = blocks.map((block) => ({
    id: block.id,
    name: block.name,
    distance_m: distances.get(block.id) ?? null,
    path: dijkstra.get(block.id)?.path || [],
    is_me: block.id === viewer?.block_id,
  }));
  const nearest = viewer?.block_id
    ? graph.nearestBlocks(viewer.block_id).slice(0, 5)
    : [];

  const undo = await getUndoState();
  const categoryCounts = tree.getRoots().map((root) => ({
    id: root.id,
    name: root.name,
    total: countItemsRecursive(tree, root.id, items),
    available: countItemsRecursive(tree, root.id, items, { onlyAvailable: true }),
  }));

  return {
    today: todayISO(),
    tree: {
      structure: 'tree',
      total_nodes: tree.size,
      roots: nested,
    },
    linked_list: {
      structure: 'singly-linked-list',
      size: availableList.size,
      head: availableList.head,
      items: availableArray,
    },
    queues: {
      structure: 'queue-fifo',
      groups: queues,
      waiting_total: queueRows.length,
    },
    graph: {
      structure: 'weighted-graph',
      vertices: graphNodes,
      edges: edges.map((edge) => ({
        from: edge.from_block,
        to: edge.to_block,
        meters: edge.meters,
      })),
      nearest,
      algorithm: 'Dijkstra (jarak meter) + BFS (jumlah blok)',
    },
    stack: {
      structure: 'stack-lifo',
      size: undo.size,
      top: undo.top,
      actions: undo.stack,
    },
    recursion: {
      breakdown,
      roots: categoryCounts,
    },
  };
}
