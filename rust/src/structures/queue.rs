use serde_json::Value;

#[derive(Clone, Debug, Default)]
pub struct Queue {
    items: Vec<Option<Value>>,
    head: usize,
}
impl Queue {
    pub fn new() -> Self {
        Self::default()
    }
    pub fn from_entries(entries: Vec<Value>) -> Self {
        Self {
            items: entries.into_iter().map(Some).collect(),
            head: 0,
        }
    }
    pub fn size(&self) -> usize {
        self.items.len() - self.head
    }
    pub fn is_empty(&self) -> bool {
        self.size() == 0
    }
    pub fn enqueue(&mut self, entry: Value) -> Value {
        self.items.push(Some(entry.clone()));
        entry
    }
    pub fn dequeue(&mut self) -> Option<Value> {
        if self.is_empty() {
            return None;
        }
        let entry = self.items[self.head].take();
        self.head += 1;
        if self.head > 32 && self.head * 2 > self.items.len() {
            self.compact();
        }
        entry
    }
    pub fn peek(&self) -> Option<&Value> {
        self.items.get(self.head).and_then(Option::as_ref)
    }
    pub fn to_array(&self) -> Vec<Value> {
        self.items[self.head..]
            .iter()
            .filter_map(Clone::clone)
            .collect()
    }
    pub fn remove_by_id(&mut self, id: &Value) -> Option<Value> {
        let list = self.to_array();
        let index = list
            .iter()
            .position(|entry| entry.get("id").is_some_and(|v| key(v) == key(id)))?;
        let removed = list[index].clone();
        let mut remain = list;
        remain.remove(index);
        self.items = remain.into_iter().map(Some).collect();
        self.head = 0;
        Some(removed)
    }
    pub fn clear(&mut self) {
        self.items.clear();
        self.head = 0;
    }
    fn compact(&mut self) {
        self.items = self.to_array().into_iter().map(Some).collect();
        self.head = 0;
    }
}
fn key(value: &Value) -> String {
    match value {
        Value::String(s) => s.clone(),
        Value::Null => "null".into(),
        _ => value.to_string(),
    }
}
