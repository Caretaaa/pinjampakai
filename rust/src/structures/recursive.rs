use super::CategoryTree;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};

fn key(value: &Value) -> String {
    match value {
        Value::String(s) => s.clone(),
        Value::Null => "null".into(),
        _ => value.to_string(),
    }
}
fn available(item: &Value) -> bool {
    item.get("availability")
        .and_then(Value::as_str)
        .unwrap_or("available")
        == "available"
}

pub fn collect_descendant_ids(tree: &CategoryTree, id: &Value) -> Vec<Value> {
    tree.get_descendant_ids(id)
}
pub fn count_items_recursive(
    tree: &CategoryTree,
    id: &Value,
    items: &[Value],
    only_available: bool,
) -> usize {
    let ids: HashSet<String> = collect_descendant_ids(tree, id).iter().map(key).collect();
    items
        .iter()
        .filter(|item| {
            item.get("category_id")
                .is_some_and(|id| ids.contains(&key(id)))
                && (!only_available || available(item))
        })
        .count()
}
pub fn count_available_recursive(tree: &CategoryTree, id: &Value, items: &[Value]) -> usize {
    count_items_recursive(tree, id, items, true)
}
pub fn count_category_breakdown(tree: &CategoryTree, items: &[Value]) -> HashMap<String, Value> {
    let mut output = HashMap::new();
    tree.traverse(|node,_,_| {
        let ids: HashSet<String> = tree.get_descendant_ids(&node.id).iter().map(key).collect();
        let subtree: Vec<_> = items.iter().filter(|item| item.get("category_id").is_some_and(|id| ids.contains(&key(id)))).collect();
        let direct = items.iter().filter(|item| item.get("category_id").is_some_and(|id| key(id)==key(&node.id))).count();
        output.insert(key(&node.id), json!({"total":subtree.len(),"available":subtree.iter().filter(|item| available(item)).count(),"direct":direct}));
    });
    output
}
pub fn find_all_by_category(
    tree: &CategoryTree,
    id: &Value,
    items: &[Value],
    include_descendants: bool,
) -> Vec<Value> {
    let ids: HashSet<String> = if include_descendants {
        tree.get_descendant_ids(id).iter().map(key).collect()
    } else {
        HashSet::from([key(id)])
    };
    items
        .iter()
        .filter(|item| {
            item.get("category_id")
                .is_some_and(|category| ids.contains(&key(category)))
        })
        .cloned()
        .collect()
}
pub fn search_tree(tree: &CategoryTree, term: &str) -> Vec<(Value, Vec<Value>)> {
    tree.search(term)
}
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct TreeSummary {
    pub categories: usize,
    pub leaves: usize,
    pub total: usize,
    pub available: usize,
}
pub fn summarize_tree(tree: &CategoryTree, items: &[Value]) -> TreeSummary {
    let mut summary = TreeSummary::default();
    tree.traverse(|node, _, _| {
        summary.categories += 1;
        if node.children.is_empty() {
            summary.leaves += 1;
        }
    });
    let breakdown = count_category_breakdown(tree, items);
    for row in breakdown.values() {
        let direct = row["direct"].as_u64().unwrap_or(0) as usize;
        summary.total += direct;
        if direct > 0 {
            summary.available += row["available"].as_u64().unwrap_or(0) as usize;
        }
    }
    summary
}
