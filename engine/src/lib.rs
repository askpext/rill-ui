use indexmap::IndexMap;
use serde_json::{json, Value};
use std::collections::HashMap;
const LINE_LIMIT: usize = 1048576;
const STREAM_LIMIT: usize = 8388608;
pub struct Engine {
    nodes: IndexMap<String, Value>,
    components: Value,
    children: HashMap<String, usize>,
    pending: Vec<u8>,
    bytes: usize,
    line: usize,
    dropping: bool,
    closed: bool,
    output: Vec<u8>,
}
fn id(v: &Value) -> bool {
    v.as_str().is_some_and(|s| {
        let b = s.as_bytes();
        !b.is_empty()
            && b.len() <= 64
            && b[0].is_ascii_alphabetic()
            && b.iter()
                .all(|x| x.is_ascii_alphanumeric() || *x == b'_' || *x == b'-')
    })
}
impl Default for Engine {
    fn default() -> Self {
        Self {
            nodes: IndexMap::new(),
            components: serde_json::from_str(include_str!("../../src/builtins.json")).unwrap(),
            children: HashMap::new(),
            pending: vec![],
            bytes: 0,
            line: 0,
            dropping: false,
            closed: false,
            output: vec![],
        }
    }
}
fn matches(schema: &Value, value: &Value) -> bool {
    match schema["type"].as_str().unwrap_or("") {
        "object" => {
            let (Some(object), Some(props)) = (value.as_object(), schema["properties"].as_object())
            else {
                return false;
            };
            schema["required"].as_array().is_none_or(|keys| {
                keys.iter()
                    .all(|k| k.as_str().is_some_and(|s| object.contains_key(s)))
            }) && object
                .iter()
                .all(|(k, v)| props.get(k).is_some_and(|s| matches(s, v)))
        }
        "array" => value
            .as_array()
            .is_some_and(|items| items.iter().all(|v| matches(&schema["items"], v))),
        "null" => value.is_null(),
        kind => {
            let valid = match kind {
                "string" => value.is_string(),
                "boolean" => value.is_boolean(),
                "number" | "integer" => value.as_f64().is_some_and(|n| {
                    n.is_finite()
                        && (kind != "integer"
                            || (n.fract() == 0.0 && n.abs() <= 9007199254740991.0))
                        && schema["minimum"].as_f64().is_none_or(|min| n >= min)
                        && schema["maximum"].as_f64().is_none_or(|max| n <= max)
                }),
                _ => false,
            };
            valid
                && schema["enum"].as_array().is_none_or(|values| {
                    values.iter().any(|v| {
                        if v.is_number() && value.is_number() {
                            v.as_f64() == value.as_f64()
                        } else {
                            v == value
                        }
                    })
                })
        }
    }
}
fn valid_depth(s: &str) -> bool {
    let (mut depth, mut quoted, mut escaped) = (0i32, false, false);
    for c in s.chars() {
        if quoted {
            if escaped {
                escaped = false;
            } else if c == '\\' {
                escaped = true;
            } else if c == '"' {
                quoted = false;
            }
        } else if c == '"' {
            quoted = true;
        } else if c == '{' || c == '[' {
            depth += 1;
            if depth > 32 {
                return false;
            }
        } else if c == '}' || c == ']' {
            depth -= 1;
        }
    }
    true
}
fn issue(errors: &mut Vec<Value>, line: usize, code: &str) {
    errors.push(json!({"line":line,"code":code}));
}
impl Engine {
    fn count(&mut self, parent: Option<&str>, delta: i32) {
        if let Some(p) = parent {
            let count = self.children.entry(p.to_owned()).or_default();
            if delta > 0 {
                *count += 1;
            } else {
                *count = count.saturating_sub(1);
            }
        }
    }

    fn apply(&mut self, v: Value) -> Result<Value, &'static str> {
        let obj = v.as_object().ok_or("SCHEMA")?;
        if !id(&v["id"]) {
            return Err("SCHEMA");
        }
        let name = v["id"].as_str().unwrap();
        if v["op"] == "remove" {
            if obj.keys().any(|k| !matches!(k.as_str(), "op" | "id")) {
                return Err("SCHEMA");
            }
            if !self.nodes.contains_key(name) {
                return Err("NOT_FOUND");
            }
            let mut removed = vec![name.to_owned()];
            loop {
                let before = removed.len();
                for n in self.nodes.values() {
                    if n["parent"]
                        .as_str()
                        .is_some_and(|p| removed.iter().any(|r| r == p))
                    {
                        let n_id = n["id"].as_str().unwrap();
                        if !removed.iter().any(|r| r == n_id) {
                            removed.push(n_id.to_owned());
                        }
                    }
                }
                if before == removed.len() {
                    break;
                }
            }
            let ids: Vec<Value> = self
                .nodes
                .values()
                .filter(|n| removed.iter().any(|r| n["id"] == *r))
                .map(|n| n["id"].clone())
                .collect();
            let parent = self
                .nodes
                .get(name)
                .and_then(|n| n["parent"].as_str())
                .map(str::to_owned);
            self.count(parent.as_deref(), -1);
            for id in &removed {
                self.children.remove(id);
            }
            self.nodes
                .retain(|_, n| !removed.iter().any(|r| n["id"] == *r));
            return Ok(json!({"op":"remove","ids":ids}));
        }
        let kind = v["type"].as_str().ok_or("SCHEMA")?;
        if v["op"] != "upsert"
            || obj
                .keys()
                .any(|k| !matches!(k.as_str(), "op" | "id" | "type" | "parent" | "props"))
            || self.components.get(kind).is_none()
            || !obj.contains_key("parent")
            || !(v["parent"].is_null() || id(&v["parent"]))
        {
            return Err("SCHEMA");
        }
        let props = v["props"].as_object().ok_or("SCHEMA")?;
        if !matches(&self.components[kind]["props"], &v["props"]) {
            return Err("PROPS");
        }
        if let Some(parent) = v["parent"].as_str() {
            let p = self.nodes.get(parent).ok_or("PARENT")?;
            if self.components[p["type"].as_str().unwrap()]["container"] != true {
                return Err("PARENT_TYPE");
            }
            let mut cursor = Some(parent);
            while let Some(c) = cursor {
                if c == name {
                    return Err("CYCLE");
                }
                cursor = self.nodes.get(c).and_then(|n| n["parent"].as_str());
            }
        }
        if self.components[kind]["container"] != true
            && self.children.get(name).copied().unwrap_or(0) > 0
        {
            return Err("HAS_CHILDREN");
        }
        let exists = self.nodes.contains_key(name);
        if !exists && self.nodes.len() >= 10000 {
            return Err("NODE_LIMIT");
        }
        let node = json!({"id":v["id"], "type":kind,"parent":v["parent"],"props":props});
        let old = self
            .nodes
            .get(name)
            .and_then(|n| n["parent"].as_str())
            .map(str::to_owned);
        let parent = v["parent"].as_str();
        if !exists || old.as_deref() != parent {
            if exists {
                self.count(old.as_deref(), -1);
            }
            self.count(parent, 1);
        }
        self.nodes.insert(name.to_owned(), node.clone());
        Ok(json!({"op":"upsert","node":node}))
    }
    fn parse(&mut self, changes: &mut Vec<Value>, errors: &mut Vec<Value>) {
        let source = match std::str::from_utf8(&self.pending) {
            Ok(s) => s,
            Err(_) => {
                issue(errors, self.line, "UTF8");
                return;
            }
        };
        if source
            .bytes()
            .all(|b| matches!(b, b' ' | b'\r' | b'\n' | b'\t'))
        {
            return;
        }
        if !valid_depth(source) {
            issue(errors, self.line, "JSON");
            return;
        }
        let value = match serde_json::from_str(source) {
            Ok(v) => v,
            Err(_) => {
                issue(errors, self.line, "JSON");
                return;
            }
        };
        match self.apply(value) {
            Ok(c) => changes.push(c),
            Err(code) => issue(errors, self.line, code),
        }
    }
    fn push(&mut self, bytes: &[u8]) -> Value {
        let (mut changes, mut errors) = (vec![], vec![]);
        if self.closed {
            issue(&mut errors, self.line + 1, "CLOSED");
            return json!({"changes":changes,"errors":errors});
        }
        for byte in bytes {
            self.bytes += 1;
            if self.bytes > STREAM_LIMIT {
                self.closed = true;
                self.pending.clear();
                issue(&mut errors, self.line + 1, "STREAM_LIMIT");
                break;
            }
            if *byte == b'\n' {
                self.line += 1;
                if !self.dropping {
                    self.parse(&mut changes, &mut errors);
                }
                self.pending.clear();
                self.dropping = false;
            } else if !self.dropping {
                if self.pending.len() >= LINE_LIMIT {
                    self.pending.clear();
                    self.dropping = true;
                    issue(&mut errors, self.line + 1, "LINE_LIMIT");
                } else {
                    self.pending.push(*byte);
                }
            }
        }
        json!({"changes":changes,"errors":errors})
    }
    fn finish(&mut self) -> Value {
        let (mut changes, mut errors) = (vec![], vec![]);
        if !self.closed {
            if !self.pending.is_empty() && !self.dropping {
                self.line += 1;
                self.parse(&mut changes, &mut errors);
            }
            self.pending.clear();
            self.closed = true;
        }
        json!({"changes":changes,"errors":errors})
    }
    fn output(&mut self, value: Value) -> *const u8 {
        self.output = serde_json::to_vec(&value).unwrap();
        self.output.as_ptr()
    }
}
// Private ABI: only the typed JS wrapper should call these pointer-based exports.
#[no_mangle]
pub extern "C" fn alloc(n: usize) -> *mut u8 {
    Box::into_raw(vec![0u8; n].into_boxed_slice()) as *mut u8
}
#[no_mangle]
pub unsafe extern "C" fn dealloc(p: *mut u8, n: usize) {
    drop(Box::from_raw(std::ptr::slice_from_raw_parts_mut(p, n)));
}
#[no_mangle]
pub extern "C" fn engine_new() -> *mut Engine {
    Box::into_raw(Box::new(Engine::default()))
}
#[no_mangle]
pub unsafe extern "C" fn engine_configure(h: *mut Engine, p: *const u8, n: usize) -> u32 {
    let Ok(value) = serde_json::from_slice::<Value>(std::slice::from_raw_parts(p, n)) else {
        return 0;
    };
    if !value.is_object() || !(*h).nodes.is_empty() || (*h).bytes != 0 {
        return 0;
    }
    (*h).components = value;
    1
}
#[no_mangle]
pub unsafe extern "C" fn engine_free(h: *mut Engine) {
    drop(Box::from_raw(h));
}
#[no_mangle]
pub unsafe extern "C" fn engine_push(h: *mut Engine, p: *const u8, n: usize) -> *const u8 {
    let engine = &mut *h;
    let value = engine.push(std::slice::from_raw_parts(p, n));
    engine.output(value)
}
#[no_mangle]
pub unsafe extern "C" fn engine_finish(h: *mut Engine) -> *const u8 {
    let e = &mut *h;
    let v = e.finish();
    e.output(v)
}
#[no_mangle]
pub unsafe extern "C" fn engine_snapshot(h: *mut Engine) -> *const u8 {
    let e = &mut *h;
    e.output(json!(e.nodes.values().collect::<Vec<_>>()))
}
#[no_mangle]
pub unsafe extern "C" fn result_len(h: *mut Engine) -> usize {
    (*h).output.len()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn partial_line_commits_only_after_finish() {
        let mut e = Engine::default();
        assert_eq!(
            e.push(
                br#"{"op":"upsert","id":"a","type":"text","parent":null,"props":{"text":"hi"}}"#
            )["changes"],
            json!([])
        );
        assert_eq!(e.finish()["changes"].as_array().unwrap().len(), 1);
    }
    #[test]
    fn invalid_line_is_atomic() {
        let mut e = Engine::default();
        assert_eq!(e.push(b"{}\n")["errors"][0]["code"], "SCHEMA");
        assert!(e.nodes.is_empty());
    }
}
