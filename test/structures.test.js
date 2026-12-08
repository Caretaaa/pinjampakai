import test from 'node:test';
import assert from 'node:assert/strict';
import { CategoryTree, Queue, LinkedList, BlockGraph, ActivityStack } from '../server/structures/index.js';
import {
  countItemsRecursive,
  collectDescendantIds,
  countCategoryBreakdown,
  findAllByCategory,
} from '../server/structures/recursive.js';

const categoryRows = [
  { id: 'peralatan', name: 'Peralatan', slug: 'peralatan', parent_id: null, sort_order: 1 },
  { id: 'pertukangan', name: 'Pertukangan', slug: 'pertukangan', parent_id: 'peralatan', sort_order: 1 },
  { id: 'bor', name: 'Bor Listrik', slug: 'bor-listrik', parent_id: 'pertukangan' },
  { id: 'palu', name: 'Palu', slug: 'palu', parent_id: 'pertukangan' },
  { id: 'kebun', name: 'Kebun', slug: 'kebun', parent_id: 'peralatan', sort_order: 2 },
  { id: 'elektronik', name: 'Elektronik', slug: 'elektronik', parent_id: null, sort_order: 2 },
  { id: 'proyektor', name: 'Proyektor', slug: 'proyektor', parent_id: 'elektronik' },
  { id: 'outdoor', name: 'Outdoor', slug: 'outdoor', parent_id: null, sort_order: 3 },
];

const items = [
  { id: 'i1', category_id: 'bor', availability: 'available' },
  { id: 'i2', category_id: 'bor', availability: 'borrowed' },
  { id: 'i3', category_id: 'palu', availability: 'available' },
  { id: 'i4', category_id: 'kebun', availability: 'available' },
  { id: 'i5', category_id: 'proyektor', availability: 'borrowed' },
  { id: 'i6', category_id: 'outdoor', availability: 'available' },
];

test('CategoryTree membangun hierarki, path, dan pencarian', () => {
  const tree = new CategoryTree(categoryRows);
  assert.equal(tree.size, 8);
  assert.equal(tree.getRoots().length, 3);
  assert.deepEqual(tree.getChildren('peralatan').map((n) => n.id), ['pertukangan', 'kebun']);
  assert.deepEqual(tree.getPath('bor').map((n) => n.id), ['peralatan', 'pertukangan', 'bor']);
  assert.equal(tree.depthOf('bor'), 2);
  assert.equal(tree.getNode('tidak-ada'), null);
  assert.equal(tree.getSubtree('pertukangan').children.length, 2);
  assert.deepEqual(tree.getDescendantIds('peralatan').sort(), ['bor', 'kebun', 'palu', 'peralatan', 'pertukangan'].sort());
  assert.equal(tree.search('bor').length, 1);
  assert.equal(tree.search('BOR')[0].path.length, 3);
  const visited = [];
  tree.traverse((node, depth) => visited.push(`${depth}:${node.id}`));
  assert.equal(visited[0], '0:peralatan');
  assert.ok(visited.includes('2:bor'));
});

test('CategoryTree aman terhadap parent tidak dikenal dan self-reference', () => {
  const tree = new CategoryTree([
    { id: 'a', name: 'A', parent_id: 'a' },
    { id: 'b', name: 'B', parent_id: 'ghost' },
  ]);
  assert.equal(tree.getRoots().length, 2);
  assert.equal(tree.getPath('a').length, 1);
  assert.deepEqual(tree.getDescendantIds('a'), ['a']);
});

test('Rekursif menghitung barang termasuk subkategori dan filter tersedia', () => {
  const tree = new CategoryTree(categoryRows);
  assert.equal(countItemsRecursive(tree, 'peralatan', items), 4);
  assert.equal(countItemsRecursive(tree, 'peralatan', items, { onlyAvailable: true }), 3);
  assert.equal(countItemsRecursive(tree, 'bor', items), 2);
  assert.equal(countItemsRecursive(tree, 'tidak-ada', items), 0);
  assert.deepEqual(collectDescendantIds(tree, 'peralatan').sort(), ['bor', 'kebun', 'palu', 'peralatan', 'pertukangan'].sort());
  const breakdown = countCategoryBreakdown(tree, items);
  assert.equal(breakdown.peralatan.total, 4);
  assert.equal(breakdown.peralatan.available, 3);
  assert.equal(breakdown.bor.direct, 2);
  assert.equal(breakdown.bor.total, 2);
  assert.equal(findAllByCategory(tree, 'peralatan', items).length, 4);
  assert.equal(findAllByCategory(tree, 'peralatan', items, { includeDescendants: false }).length, 0);
});

test('Queue FIFO, peek, removeById, dan isEmpty', () => {
  const queue = new Queue();
  assert.equal(queue.isEmpty(), true);
  assert.equal(queue.dequeue(), null);
  queue.enqueue({ id: 'q1' });
  queue.enqueue({ id: 'q2' });
  queue.enqueue({ id: 'q3' });
  assert.equal(queue.size, 3);
  assert.equal(queue.peek().id, 'q1');
  assert.equal(queue.removeById('q2').id, 'q2');
  assert.deepEqual(queue.toArray().map((e) => e.id), ['q1', 'q3']);
  assert.equal(queue.dequeue().id, 'q1');
  assert.equal(queue.dequeue().id, 'q3');
  assert.equal(queue.isEmpty(), true);
  assert.equal(queue.removeById('x'), null);
});

test('Linked list insert head/tail, search, delete, dan traversal', () => {
  const list = new LinkedList([{ id: 'a' }, { id: 'b' }]);
  assert.equal(list.size, 2);
  list.insert({ id: 'c' });
  list.insert({ id: 'z' }, 'head');
  assert.deepEqual(list.toArray().map((i) => i.id), ['z', 'a', 'b', 'c']);
  assert.equal(list.head.id, 'z');
  assert.equal(list.search('b').id, 'b');
  assert.equal(list.search((item) => item.id === 'c').id, 'c');
  assert.equal(list.delete('a').id, 'a');
  assert.equal(list.search('a'), null);
  assert.equal(list.size, 3);
  let count = 0;
  list.traverse(() => { count += 1; });
  assert.equal(count, 3);
  assert.equal(list.deleteById('missing'), null);
});

test('Graph BFS dan Dijkstra memilih jalur berbobot terpendek', () => {
  const graph = new BlockGraph([
    { from: 'A', to: 'B', meters: 100 },
    { from: 'B', to: 'C', meters: 100 },
    { from: 'A', to: 'C', meters: 500 },
    { from: 'C', to: 'D', meters: 50 },
    { from: 'A', to: 'B', meters: 120 },
    { from: 'X', to: 'Y', meters: 0 },
  ]);
  assert.deepEqual(graph.neighbors('A').map((n) => n.id).sort(), ['B', 'C']);
  assert.equal(graph.neighbors('A').find((n) => n.id === 'B').meters, 100);
  const bfs = graph.bfs('A');
  assert.equal(bfs.find((n) => n.id === 'C').hops, 1);
  const dijkstra = graph.dijkstra('A');
  assert.equal(dijkstra.get('C').distance, 200);
  assert.deepEqual(dijkstra.get('C').path, ['A', 'B', 'C']);
  assert.equal(dijkstra.get('D').distance, 250);
  assert.equal(graph.nearestBlocks('A')[0].id, 'B');
  assert.equal(graph.pathBetween('A', 'D').distance, 250);
  assert.equal(graph.pathBetween('A', 'Z'), null);
  assert.equal(graph.vertices.length, 4);
  assert.equal(graph.neighbors('X').length, 0);
});

test('Graph BFS maxHops dan vertex terputus', () => {
  const graph = new BlockGraph([
    { from: 'A', to: 'B', meters: 10 },
    { from: 'B', to: 'C', meters: 10 },
    { from: 'D', to: 'E', meters: 10 },
  ]);
  assert.equal(graph.bfs('A', { maxHops: 1 }).length, 1);
  assert.equal(graph.bfs('A', { maxHops: 2 }).length, 2);
  const distances = graph.dijkstra('A');
  assert.equal(distances.has('D'), false);
  assert.equal(graph.nearestBlocks('A', { maxDistance: 15 }).length, 1);
});

test('ActivityStack LIFO, peek, find, remove, dan clear', () => {
  const stack = new ActivityStack();
  assert.equal(stack.isEmpty(), true);
  assert.equal(stack.pop(), null);
  stack.push({ id: 'a1', type: 'item.create' });
  stack.push({ id: 'a2', type: 'item.update' });
  stack.push({ id: 'a3', type: 'item.delete' });
  assert.equal(stack.size, 3);
  assert.equal(stack.peek().id, 'a3');
  assert.equal(stack.find('a1').type, 'item.create');
  assert.equal(stack.remove('a2').id, 'a2');
  assert.deepEqual(stack.toArray().map((a) => a.id), ['a3', 'a1']);
  assert.equal(stack.pop().id, 'a3');
  assert.equal(stack.pop().id, 'a1');
  assert.equal(stack.isEmpty(), true);
});
