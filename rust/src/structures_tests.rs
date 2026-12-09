use serde_json::{json, Value};

use crate::structures::{
    collect_descendant_ids, count_category_breakdown, count_items_recursive, find_all_by_category,
    flatten_tree, to_nested, ActivityStack, BlockGraph, CategoryTree, LinkedList, Queue,
};

fn categories() -> Vec<Value> {
    vec![
        json!({"id":"peralatan","name":"Peralatan","slug":"peralatan","parent_id":null,"sort_order":1}),
        json!({"id":"pertukangan","name":"Pertukangan","slug":"pertukangan","parent_id":"peralatan","sort_order":1}),
        json!({"id":"bor","name":"Bor Listrik","slug":"bor-listrik","parent_id":"pertukangan"}),
        json!({"id":"palu","name":"Palu","slug":"palu","parent_id":"pertukangan"}),
        json!({"id":"kebun","name":"Kebun","slug":"kebun","parent_id":"peralatan","sort_order":2}),
        json!({"id":"elektronik","name":"Elektronik","slug":"elektronik","parent_id":null,"sort_order":2}),
        json!({"id":"proyektor","name":"Proyektor","slug":"proyektor","parent_id":"elektronik"}),
        json!({"id":"outdoor","name":"Outdoor","slug":"outdoor","parent_id":null,"sort_order":3}),
    ]
}

fn items() -> Vec<Value> {
    vec![
        json!({"id":"i1","category_id":"bor","availability":"available"}),
        json!({"id":"i2","category_id":"bor","availability":"borrowed"}),
        json!({"id":"i3","category_id":"palu","availability":"available"}),
        json!({"id":"i4","category_id":"kebun","availability":"available"}),
        json!({"id":"i5","category_id":"proyektor","availability":"borrowed"}),
        json!({"id":"i6","category_id":"outdoor","availability":"available"}),
    ]
}

#[test]
fn category_tree_builds_hierarchy_paths_search_and_traversal() {
    let tree = CategoryTree::new(categories());
    assert_eq!(tree.size(), 8);
    assert_eq!(tree.get_roots().len(), 3);
    assert_eq!(
        tree.get_children(&json!("peralatan"))
            .iter()
            .map(|n| n.id.as_str().unwrap())
            .collect::<Vec<_>>(),
        ["pertukangan", "kebun"]
    );
    assert_eq!(
        tree.get_path(&json!("bor"))
            .iter()
            .map(|n| n.id.as_str().unwrap())
            .collect::<Vec<_>>(),
        ["peralatan", "pertukangan", "bor"]
    );
    assert_eq!(tree.depth_of(&json!("bor")), 2);
    assert!(tree.get_node(&json!("tidak-ada")).is_none());
    assert_eq!(
        tree.get_subtree(&json!("pertukangan"))
            .unwrap()
            .children
            .len(),
        2
    );
    let mut descendants = tree.get_descendant_ids(&json!("peralatan"));
    descendants.sort_by_key(Value::to_string);
    let mut expected = vec![
        json!("bor"),
        json!("kebun"),
        json!("palu"),
        json!("peralatan"),
        json!("pertukangan"),
    ];
    expected.sort_by_key(Value::to_string);
    assert_eq!(descendants, expected);
    assert_eq!(tree.search("bor").len(), 1);
    assert_eq!(tree.search("BOR")[0].1.len(), 3);
    let mut visited = Vec::new();
    tree.traverse(|node, depth, _| visited.push(format!("{depth}:{}", node.id.as_str().unwrap())));
    assert_eq!(visited[0], "0:peralatan");
    assert!(visited.contains(&"2:bor".to_owned()));
}

#[test]
fn category_tree_treats_unknown_self_and_cyclic_parents_as_roots() {
    let tree = CategoryTree::new(vec![
        json!({"id":"a","name":"A","parent_id":"a"}),
        json!({"id":"b","name":"B","parent_id":"ghost"}),
        json!({"id":"c","name":"C","parent_id":"d"}),
        json!({"id":"d","name":"D","parent_id":"c"}),
    ]);
    assert_eq!(tree.get_roots().len(), 4);
    assert_eq!(tree.get_path(&json!("a")).len(), 1);
    assert_eq!(tree.get_descendant_ids(&json!("a")), vec![json!("a")]);
}

#[test]
fn category_tree_supports_nested_conversion_and_insert() {
    let nested = to_nested(categories());
    assert_eq!(flatten_tree(&nested).len(), 8);
    let mut tree = CategoryTree::new(categories());
    tree.insert(json!({"id":"new","name":"New","parent_id":"peralatan"}));
    assert!(tree
        .get_children(&json!("peralatan"))
        .iter()
        .any(|node| node.id == "new"));
}

#[test]
fn recursive_helpers_count_subtrees_and_breakdowns() {
    let tree = CategoryTree::new(categories());
    let items = items();
    assert_eq!(
        count_items_recursive(&tree, &json!("peralatan"), &items, false),
        4
    );
    assert_eq!(
        count_items_recursive(&tree, &json!("peralatan"), &items, true),
        3
    );
    assert_eq!(
        count_items_recursive(&tree, &json!("bor"), &items, false),
        2
    );
    assert_eq!(
        count_items_recursive(&tree, &json!("tidak-ada"), &items, false),
        0
    );
    assert_eq!(collect_descendant_ids(&tree, &json!("peralatan")).len(), 5);
    let breakdown = count_category_breakdown(&tree, &items);
    assert_eq!(breakdown["peralatan"]["total"], 4);
    assert_eq!(breakdown["peralatan"]["available"], 3);
    assert_eq!(breakdown["bor"]["direct"], 2);
    assert_eq!(breakdown["bor"]["total"], 2);
    assert_eq!(
        find_all_by_category(&tree, &json!("peralatan"), &items, true).len(),
        4
    );
    assert!(find_all_by_category(&tree, &json!("peralatan"), &items, false).is_empty());
    let missing_availability = vec![json!({"category_id":"bor"})];
    assert_eq!(
        count_items_recursive(&tree, &json!("bor"), &missing_availability, true),
        1
    );
}

#[test]
fn queue_is_fifo_and_handles_empty_and_removal_after_dequeue() {
    let mut queue = Queue::new();
    assert!(queue.is_empty());
    assert!(queue.dequeue().is_none());
    queue.enqueue(json!({"id":"q1"}));
    queue.enqueue(json!({"id":"q2"}));
    queue.enqueue(json!({"id":"q3"}));
    assert_eq!(queue.size(), 3);
    assert_eq!(queue.peek().unwrap()["id"], "q1");
    assert_eq!(queue.remove_by_id(&json!("q2")).unwrap()["id"], "q2");
    assert_eq!(
        queue
            .to_array()
            .iter()
            .map(|e| e["id"].as_str().unwrap())
            .collect::<Vec<_>>(),
        ["q1", "q3"]
    );
    assert_eq!(queue.dequeue().unwrap()["id"], "q1");
    assert_eq!(queue.dequeue().unwrap()["id"], "q3");
    assert!(queue.is_empty());
    assert!(queue.remove_by_id(&json!("x")).is_none());
    queue.enqueue(json!({"id":"q4"}));
    assert_eq!(queue.remove_by_id(&json!("q4")).unwrap()["id"], "q4");
    queue.clear();
    assert!(queue.is_empty());
}

#[test]
fn linked_list_inserts_searches_deletes_and_traverses() {
    let mut list = LinkedList::new(vec![json!({"id":"a"}), json!({"id":"b"})]);
    assert_eq!(list.size(), 2);
    list.insert(json!({"id":"c"}), false);
    list.insert(json!({"id":"z"}), true);
    assert_eq!(
        list.to_array()
            .iter()
            .map(|i| i["id"].as_str().unwrap())
            .collect::<Vec<_>>(),
        ["z", "a", "b", "c"]
    );
    assert_eq!(list.head().unwrap()["id"], "z");
    assert_eq!(list.search_by_id(&json!("b")).unwrap()["id"], "b");
    assert_eq!(list.delete_by_id(&json!("a")).unwrap()["id"], "a");
    assert!(list.search_by_id(&json!("a")).is_none());
    assert_eq!(list.size(), 3);
    let mut count = 0;
    list.traverse(|_, _| count += 1);
    assert_eq!(count, 3);
    assert!(list.delete_by_id(&json!("missing")).is_none());
}

#[test]
fn graph_bfs_and_dijkstra_find_weighted_shortest_paths() {
    let graph = BlockGraph::new(vec![
        ("A", "B", 100.0),
        ("B", "C", 100.0),
        ("A", "C", 500.0),
        ("C", "D", 50.0),
        ("A", "B", 120.0),
        ("X", "Y", 0.0),
    ]);
    assert_eq!(
        graph
            .neighbors("A")
            .iter()
            .map(|e| e.id.as_str())
            .collect::<Vec<_>>(),
        ["B", "C"]
    );
    assert_eq!(graph.neighbors("A")[0].meters, 100.0);
    assert_eq!(
        graph
            .bfs("A", None)
            .iter()
            .find(|n| n.id == "C")
            .unwrap()
            .hops,
        1
    );
    let paths = graph.dijkstra("A");
    assert_eq!(paths["C"].distance, 200.0);
    assert_eq!(paths["C"].path, ["A", "B", "C"]);
    assert_eq!(paths["D"].distance, 250.0);
    assert_eq!(graph.nearest_blocks("A", None, None)[0].id, "B");
    assert_eq!(graph.path_between("A", "D").unwrap().distance, 250.0);
    assert!(graph.path_between("A", "Z").is_none());
    assert_eq!(graph.vertices().len(), 4);
    assert!(graph.neighbors("X").is_empty());
}

#[test]
fn graph_limits_bfs_hops_and_excludes_disconnected_vertices() {
    let graph = BlockGraph::new(vec![("A", "B", 10.0), ("B", "C", 10.0), ("D", "E", 10.0)]);
    assert_eq!(graph.bfs("A", Some(1)).len(), 1);
    assert_eq!(graph.bfs("A", Some(2)).len(), 2);
    assert!(!graph.dijkstra("A").contains_key("D"));
    assert_eq!(graph.nearest_blocks("A", Some(15.0), None).len(), 1);
}

#[test]
fn activity_stack_is_lifo_and_supports_find_remove_and_clear() {
    let mut stack = ActivityStack::new();
    assert!(stack.is_empty());
    assert!(stack.pop().is_none());
    stack.push(json!({"id":"a1","type":"item.create"}));
    stack.push(json!({"id":"a2","type":"item.update"}));
    stack.push(json!({"id":"a3","type":"item.delete"}));
    assert_eq!(stack.size(), 3);
    assert_eq!(stack.peek().unwrap()["id"], "a3");
    assert_eq!(
        stack.find_by_id(&json!("a1")).unwrap()["type"],
        "item.create"
    );
    assert_eq!(stack.remove_by_id(&json!("a2")).unwrap()["id"], "a2");
    assert_eq!(
        stack
            .to_array()
            .iter()
            .map(|a| a["id"].as_str().unwrap())
            .collect::<Vec<_>>(),
        ["a3", "a1"]
    );
    assert_eq!(stack.pop().unwrap()["id"], "a3");
    assert_eq!(stack.pop().unwrap()["id"], "a1");
    assert!(stack.is_empty());
    stack.clear();
}
