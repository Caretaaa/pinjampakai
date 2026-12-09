use std::collections::HashMap;

use serde_json::Value;

#[derive(Clone, Debug)]
pub struct CategoryNode {
    pub id: Value,
    pub name: String,
    pub slug: String,
    pub parent_id: Option<Value>,
    pub sort_order: f64,
    pub children: Vec<usize>,
    pub data: Value,
}

#[derive(Clone, Debug, Default)]
pub struct CategoryTree {
    nodes: Vec<CategoryNode>,
    roots: Vec<usize>,
    by_id: HashMap<String, usize>,
}

fn key(value: &Value) -> String {
    match value {
        Value::String(value) => value.clone(),
        Value::Null => "null".to_owned(),
        _ => value.to_string(),
    }
}

impl CategoryTree {
    pub fn new(rows: Vec<Value>) -> Self {
        let mut tree = Self::default();
        tree.build(rows);
        tree
    }

    pub fn build(&mut self, rows: Vec<Value>) -> Vec<&CategoryNode> {
        self.nodes.clear();
        self.roots.clear();
        self.by_id.clear();
        for row in rows {
            let id = row.get("id").cloned().unwrap_or(Value::Null);
            let parent_id = row.get("parent_id").filter(|v| !v.is_null()).cloned();
            let node = CategoryNode {
                id: id.clone(),
                name: row.get("name").map(string_value).unwrap_or_default(),
                slug: row.get("slug").map(string_value).unwrap_or_default(),
                parent_id,
                sort_order: row.get("sort_order").and_then(Value::as_f64).unwrap_or(0.0),
                children: Vec::new(),
                data: row,
            };
            let index = self.nodes.len();
            let id_key = key(&id);
            if let Some(existing) = self.by_id.insert(id_key, index) {
                self.nodes[existing] = node.clone();
            }
            self.nodes.push(node);
        }
        // Match JS Map overwrite behavior for duplicate IDs by dropping superseded rows.
        let mut seen = HashMap::new();
        for (index, node) in self.nodes.iter().enumerate() {
            seen.insert(key(&node.id), index);
        }
        self.nodes = self
            .nodes
            .iter()
            .enumerate()
            .filter(|(i, n)| seen.get(&key(&n.id)) == Some(i))
            .map(|(_, n)| n.clone())
            .collect();
        self.by_id = self
            .nodes
            .iter()
            .enumerate()
            .map(|(i, n)| (key(&n.id), i))
            .collect();

        let parents: Vec<Option<usize>> = self
            .nodes
            .iter()
            .map(|node| {
                node.parent_id
                    .as_ref()
                    .and_then(|parent| self.by_id.get(&key(parent)).copied())
                    .filter(|parent| self.nodes[*parent].id != node.id)
            })
            .collect();
        for child in 0..self.nodes.len() {
            let Some(parent) = parents[child] else {
                self.roots.push(child);
                continue;
            };
            let mut cursor = Some(parent);
            let mut seen = vec![child];
            let mut cyclic = false;
            while let Some(index) = cursor {
                if seen.contains(&index) {
                    cyclic = true;
                    break;
                }
                seen.push(index);
                cursor = parents[index];
            }
            if cyclic {
                self.roots.push(child);
            } else {
                self.nodes[parent].children.push(child);
            }
        }
        let sort_keys: Vec<(f64, String)> = self
            .nodes
            .iter()
            .map(|node| (node.sort_order, node.name.to_lowercase()))
            .collect();
        fn sort(indices: &mut [usize], keys: &[(f64, String)]) {
            indices.sort_by(|a, b| {
                keys[*a]
                    .0
                    .total_cmp(&keys[*b].0)
                    .then_with(|| keys[*a].1.cmp(&keys[*b].1))
            });
        }
        sort(&mut self.roots, &sort_keys);
        for index in 0..self.nodes.len() {
            sort(&mut self.nodes[index].children, &sort_keys);
        }
        self.get_roots()
    }

    pub fn size(&self) -> usize {
        self.by_id.len()
    }
    pub fn get_roots(&self) -> Vec<&CategoryNode> {
        self.roots.iter().map(|i| &self.nodes[*i]).collect()
    }
    pub fn get_node(&self, id: &Value) -> Option<&CategoryNode> {
        self.by_id.get(&key(id)).map(|i| &self.nodes[*i])
    }
    pub fn get_children(&self, id: &Value) -> Vec<&CategoryNode> {
        if id.is_null() {
            return self.get_roots();
        }
        self.get_node(id)
            .map(|node| node.children.iter().map(|i| &self.nodes[*i]).collect())
            .unwrap_or_default()
    }
    pub fn get_path(&self, id: &Value) -> Vec<&CategoryNode> {
        let mut result = Vec::new();
        let mut cursor = self.by_id.get(&key(id)).copied();
        let mut seen = Vec::new();
        while let Some(index) = cursor {
            if seen.contains(&index) {
                break;
            }
            seen.push(index);
            result.push(index);
            cursor = self.nodes[index]
                .parent_id
                .as_ref()
                .and_then(|p| self.by_id.get(&key(p)).copied());
        }
        result.reverse();
        result.into_iter().map(|i| &self.nodes[i]).collect()
    }
    pub fn get_subtree(&self, id: &Value) -> Option<&CategoryNode> {
        self.get_node(id)
    }
    pub fn get_descendant_ids(&self, id: &Value) -> Vec<Value> {
        fn walk(tree: &CategoryTree, index: usize, result: &mut Vec<Value>) {
            result.push(tree.nodes[index].id.clone());
            for child in &tree.nodes[index].children {
                walk(tree, *child, result);
            }
        }
        let mut result = Vec::new();
        if let Some(index) = self.by_id.get(&key(id)) {
            walk(self, *index, &mut result);
        }
        result
    }
    pub fn depth_of(&self, id: &Value) -> isize {
        self.get_path(id).len() as isize - 1
    }
    pub fn traverse(&self, mut callback: impl FnMut(&CategoryNode, usize, Option<&CategoryNode>)) {
        fn walk(
            tree: &CategoryTree,
            index: usize,
            depth: usize,
            parent: Option<usize>,
            cb: &mut impl FnMut(&CategoryNode, usize, Option<&CategoryNode>),
        ) {
            cb(&tree.nodes[index], depth, parent.map(|p| &tree.nodes[p]));
            for child in &tree.nodes[index].children {
                walk(tree, *child, depth + 1, Some(index), cb);
            }
        }
        for root in &self.roots {
            walk(self, *root, 0, None, &mut callback);
        }
    }
    pub fn search(&self, term: &str) -> Vec<(Value, Vec<Value>)> {
        let query = term.trim().to_lowercase();
        if query.is_empty() {
            return Vec::new();
        }
        self.nodes
            .iter()
            .filter(|n| {
                n.name.to_lowercase().contains(&query) || n.slug.to_lowercase().contains(&query)
            })
            .map(|n| {
                (
                    n.id.clone(),
                    self.get_path(&n.id).iter().map(|p| p.id.clone()).collect(),
                )
            })
            .collect()
    }
    pub fn insert(&mut self, row: Value) -> Value {
        let id = row.get("id").cloned().unwrap_or(Value::Null);
        let parent_id = row.get("parent_id").filter(|v| !v.is_null()).cloned();
        let node = CategoryNode {
            id: id.clone(),
            name: row.get("name").map(string_value).unwrap_or_default(),
            slug: row.get("slug").map(string_value).unwrap_or_default(),
            parent_id: parent_id.clone(),
            sort_order: row.get("sort_order").and_then(Value::as_f64).unwrap_or(0.0),
            children: Vec::new(),
            data: row,
        };
        let index = self.nodes.len();
        self.nodes.push(node);
        self.by_id.insert(key(&id), index);
        let parent = parent_id
            .as_ref()
            .and_then(|p| self.by_id.get(&key(p)).copied())
            .filter(|p| *p != index);
        if let Some(parent) = parent {
            self.nodes[parent].children.push(index);
        } else {
            self.roots.push(index);
        }
        id
    }
}

fn string_value(value: &Value) -> String {
    match value {
        Value::String(s) => s.clone(),
        Value::Null => "null".into(),
        _ => value.to_string(),
    }
}

pub fn flatten_tree(nested: &[Value]) -> Vec<Value> {
    fn visit(nodes: &[Value], output: &mut Vec<Value>) {
        for node in nodes {
            let mut row = node.clone();
            if let Some(object) = row.as_object_mut() {
                let children = object
                    .remove("children")
                    .and_then(|v| v.as_array().cloned())
                    .unwrap_or_default();
                output.push(row);
                visit(&children, output);
            }
        }
    }
    let mut output = Vec::new();
    visit(nested, &mut output);
    output
}

pub fn to_nested(rows: Vec<Value>) -> Vec<Value> {
    let tree = CategoryTree::new(rows);
    fn node_value(tree: &CategoryTree, index: usize) -> Value {
        let node = &tree.nodes[index];
        let mut value = node.data.clone();
        if let Some(object) = value.as_object_mut() {
            object.insert(
                "children".into(),
                Value::Array(node.children.iter().map(|i| node_value(tree, *i)).collect()),
            );
        }
        value
    }
    tree.roots.iter().map(|i| node_value(&tree, *i)).collect()
}
