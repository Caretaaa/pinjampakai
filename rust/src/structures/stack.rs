use serde_json::Value;

#[derive(Clone, Debug, Default)]
pub struct ActivityStack {
    items: Vec<Value>,
}
impl ActivityStack {
    pub fn new() -> Self {
        Self::default()
    }
    pub fn from_entries(items: Vec<Value>) -> Self {
        Self { items }
    }
    pub fn size(&self) -> usize {
        self.items.len()
    }
    pub fn is_empty(&self) -> bool {
        self.items.is_empty()
    }
    pub fn push(&mut self, action: Value) -> Value {
        self.items.push(action.clone());
        action
    }
    pub fn pop(&mut self) -> Option<Value> {
        self.items.pop()
    }
    pub fn peek(&self) -> Option<&Value> {
        self.items.last()
    }
    pub fn to_array(&self) -> Vec<Value> {
        self.items.iter().rev().cloned().collect()
    }
    pub fn find_by_id(&self, id: &Value) -> Option<&Value> {
        self.items
            .iter()
            .rev()
            .find(|a| a.get("id").is_some_and(|v| key(v) == key(id)))
    }
    pub fn remove_by_id(&mut self, id: &Value) -> Option<Value> {
        let index = self
            .items
            .iter()
            .position(|a| a.get("id").is_some_and(|v| key(v) == key(id)))?;
        Some(self.items.remove(index))
    }
    pub fn clear(&mut self) {
        self.items.clear();
    }
}
fn key(value: &Value) -> String {
    match value {
        Value::String(s) => s.clone(),
        Value::Null => "null".into(),
        _ => value.to_string(),
    }
}
