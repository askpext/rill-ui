use indexmap::IndexMap;
use serde_json::{json, Value};
const LINE_LIMIT: usize = 1048576;
const STREAM_LIMIT: usize = 8388608;
#[derive(Default)]
pub struct Engine {
    nodes: IndexMap<String, Value>,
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
fn container(s: &str) -> bool {
    matches!(s, "stack" | "row" | "card")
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
            self.nodes
                .retain(|_, n| !removed.iter().any(|r| n["id"] == *r));
            return Ok(json!({"op":"remove","ids":ids}));
        }
        let kind = v["type"].as_str().ok_or("SCHEMA")?;
        if v["op"] != "upsert"
            || obj
                .keys()
                .any(|k| !matches!(k.as_str(), "op" | "id" | "type" | "parent" | "props"))
            || !matches!(
                kind,
                "stack" | "row" | "card" | "text" | "button" | "input" | "progress"
            )
            || !obj.contains_key("parent")
            || !(v["parent"].is_null() || id(&v["parent"]))
        {
            return Err("SCHEMA");
        }
        let props = v["props"].as_object().ok_or("SCHEMA")?;
        for (k, value) in props {
            let allowed = match kind {
                "card" => k == "label",
                "text" => k == "text",
                "button" => matches!(k.as_str(), "label" | "action"),
                "input" => matches!(k.as_str(), "label" | "value" | "placeholder"),
                "progress" => matches!(k.as_str(), "label" | "value"),
                _ => false,
            };
            if !allowed {
                return Err("PROPS");
            }
            if kind == "progress" && k == "value" {
                let number = value.as_f64().ok_or("PROPS")?;
                if !number.is_finite() || !(0.0..=100.0).contains(&number) {
                    return Err("PROPS");
                }
            } else if !value.is_string() {
                return Err("PROPS");
            }
        }
        if let Some(parent) = v["parent"].as_str() {
            let p = self.nodes.get(parent).ok_or("PARENT")?;
            if !container(p["type"].as_str().unwrap()) {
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
        if !container(kind) && self.nodes.values().any(|n| n["parent"] == name) {
            return Err("HAS_CHILDREN");
        }
        let exists = self.nodes.contains_key(name);
        if !exists && self.nodes.len() >= 10000 {
            return Err("NODE_LIMIT");
        }
        let node = json!({"id":v["id"], "type":kind,"parent":v["parent"],"props":props});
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
