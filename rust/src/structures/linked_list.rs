use serde_json::Value;

struct ListNode {
    item: Value,
    next: Option<Box<ListNode>>,
}
#[derive(Default)]
pub struct LinkedList {
    head: Option<Box<ListNode>>,
    size: usize,
}
impl LinkedList {
    pub fn new(items: Vec<Value>) -> Self {
        let mut list = Self::default();
        for item in items {
            list.insert(item, false);
        }
        list
    }
    pub fn size(&self) -> usize {
        self.size
    }
    pub fn head(&self) -> Option<&Value> {
        self.head.as_ref().map(|n| &n.item)
    }
    pub fn is_empty(&self) -> bool {
        self.size == 0
    }
    pub fn insert(&mut self, item: Value, at_head: bool) -> Option<Value> {
        if item.is_null() {
            return None;
        }
        let node = Box::new(ListNode {
            item: item.clone(),
            next: None,
        });
        if at_head || self.head.is_none() {
            let mut node = node;
            node.next = self.head.take();
            self.head = Some(node);
        } else if let Some(mut cursor) = self.head.as_mut() {
            while cursor.next.is_some() {
                cursor = cursor.next.as_mut().unwrap();
            }
            cursor.next = Some(node);
        }
        self.size += 1;
        Some(item)
    }
    pub fn search_by_id(&self, id: &Value) -> Option<&Value> {
        let mut cursor = self.head.as_deref();
        while let Some(node) = cursor {
            if node.item.get("id").is_some_and(|v| key(v) == key(id)) {
                return Some(&node.item);
            }
            cursor = node.next.as_deref();
        }
        None
    }
    pub fn delete_by_id(&mut self, id: &Value) -> Option<Value> {
        let mut link = &mut self.head;
        while link.as_ref().is_some() {
            if link
                .as_ref()
                .unwrap()
                .item
                .get("id")
                .is_some_and(|v| key(v) == key(id))
            {
                let mut removed = link.take().unwrap();
                *link = removed.next.take();
                self.size -= 1;
                return Some(removed.item);
            }
            link = &mut link.as_mut().unwrap().next;
        }
        None
    }
    pub fn traverse(&self, mut callback: impl FnMut(&Value, usize)) {
        let mut cursor = self.head.as_deref();
        let mut index = 0;
        while let Some(node) = cursor {
            callback(&node.item, index);
            cursor = node.next.as_deref();
            index += 1;
        }
    }
    pub fn to_array(&self) -> Vec<Value> {
        let mut output = Vec::new();
        self.traverse(|item, _| output.push(item.clone()));
        output
    }
}
fn key(value: &Value) -> String {
    match value {
        Value::String(s) => s.clone(),
        Value::Null => "null".into(),
        _ => value.to_string(),
    }
}
