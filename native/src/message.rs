//! Cuts the message of a .fig to some nodes and what they use. The records that stay are copies of bytes.
use crate::{Res, kiwi::*};
use std::{collections::HashSet, ops::Range};

pub struct Cut { pub parts: Vec<Part>, pub nodes: (usize, usize), pub blobs: (usize, usize) }
/// A part of the new message: bytes of the old one, or new ones.
pub enum Part { Old(Range<usize>), New(Vec<u8>) }

impl Part {
    pub fn bytes<'a>(&'a self, message: &'a [u8]) -> &'a [u8] {
        match self { Part::Old(range) => &message[range.clone()], Part::New(bytes) => bytes }
    }
}

fn var_uint(mut value: u32) -> Vec<u8> {
    let mut out = Vec::new();
    loop {
        let byte = (value & 127) as u8;
        value >>= 7;
        out.push(if value > 0 { byte | 128 } else { byte });
        if value == 0 { return out }
    }
}

struct Types<'a> { schema: &'a Schema, message: &'a Definition, node: &'a Definition, kinds: &'a Definition, empty: Vec<u8> }

fn types_of(schema: &Schema) -> Result<Types<'_>, &'static str> {
    let (Some((_, message)), Some((node_type, node))) = (schema.find("Message"), schema.find("NodeChange")) else { return Err("the schema has no Message or NodeChange") };
    if message.kind != MESSAGE || node.kind != MESSAGE { return Err("the schema has no Message or NodeChange") }
    let Some((guid_type, guid)) = schema.find("GUID") else { return Err("the schema has another GUID") };
    if guid.kind != STRUCT || guid.fields.len() != 2 || guid.fields.iter().any(|f| f.ty != UINT || f.array) { return Err("the schema has another GUID") }
    if node.named("guid").is_none_or(|f| f.ty != guid_type || f.array) { return Err("NodeChange has no guid") }
    let inside = |f: &Field| usize::try_from(f.ty).ok().map(|i| &schema.all[i]);
    if node.named("parentIndex").is_none_or(|f| f.array || inside(f).and_then(|d| d.named("guid")).is_none_or(|g| g.ty != guid_type)) { return Err("NodeChange has no parentIndex") }
    let Some(kinds) = node.named("type").filter(|f| !f.array).and_then(inside).filter(|d| d.kind == ENUM) else { return Err("NodeChange has no type") };
    if node.named("key").is_some_and(|f| f.ty != STRING || f.array) { return Err("NodeChange has another key") }
    if message.named("nodeChanges").is_none_or(|f| f.ty != node_type || !f.array) { return Err("Message has no nodeChanges") }
    let blob = schema.find("Blob");
    if let Some(blobs) = message.named("blobs") {
        let right = blob.is_some_and(|(ty, b)| blobs.ty == ty && blobs.array && b.fields.len() == 1 && b.fields[0].ty == BYTE && b.fields[0].array);
        if !right { return Err("the schema has another Blob") }
    }
    // An empty list of bytes, and in a message the end of the message.
    let empty = match blob {
        Some((_, b)) if b.kind == MESSAGE && !b.fields.is_empty() => [var_uint(b.fields[0].value), vec![0, 0]].concat(),
        _ => vec![0],
    };
    Ok(Types { schema, message, node, kinds, empty })
}

/// Records by what links them, sorted: many records can have one guid or one key.
struct Index<K> { all: Vec<(K, u32)>, used: Vec<bool> }

impl<K: Ord + Copy> Index<K> {
    fn new(mut all: Vec<(K, u32)>) -> Self {
        all.sort_unstable();
        let used = vec![false; all.len()];
        Index { all, used }
    }
    fn range(&self, key: K) -> Range<usize> {
        let start = self.all.partition_point(|(k, _)| *k < key);
        start..start + self.all[start..].partition_point(|(k, _)| *k == key)
    }
    /// The records of a key, the first time only: so the cost stays linear.
    fn once(&mut self, key: K) -> Range<usize> {
        let range = self.range(key);
        if range.is_empty() || std::mem::replace(&mut self.used[range.start], true) { return 0..0 }
        range
    }
}

struct Node { start: u32, end: u32, guid: Guid, parent: Option<Guid>, top: bool, style: bool, variable: bool, deleted: bool, set: Option<Guid> }
struct Nodes<'a> { all: Vec<Node>, keys: Vec<(&'a [u8], u32)> }

fn index_nodes<'a>(r: &mut Reader<'a>, t: &Types) -> Res<Nodes<'a>> {
    let count = r.count()?;
    let (mut all, mut keys, mut found) = (Vec::with_capacity(count), Vec::new(), Found::default());
    for i in 0..count {
        let start = r.at as u32;
        let (mut guid, mut parent, mut top, mut style, mut variable, mut deleted, mut set) = (None, None, false, false, false, false, None);
        loop {
            let id = r.uint()?;
            if id == 0 { break }
            let f = t.node.field(id)?;
            match f.role {
                Role::Guid | Role::Parent | Role::Set => {
                    found.guids.clear();
                    t.schema.field(r, f, Mode::References, &mut found, 0)?;
                    let first = found.guids.first().copied();
                    match f.role { Role::Guid => guid = first, Role::Set => set = first, _ => parent = first }
                }
                Role::Type => {
                    let value = r.uint()?;
                    let name = t.kinds.field(value).map_or("", |f| f.name.as_str());
                    top = name == "DOCUMENT" || name == "CANVAS";
                    variable = name == "VARIABLE" || name == "VARIABLE_SET";
                }
                Role::Deleted if f.ty == BOOL && !f.array => deleted = r.byte()? != 0,
                Role::Key => keys.push((r.string()?, i as u32)),
                role => {
                    style |= role == Role::StyleType;
                    t.schema.field(r, f, Mode::Skip, &mut found, 0)?;
                }
            }
        }
        let Some(guid) = guid else { return crate::bad("a node has no guid") };
        all.push(Node { start, end: r.at as u32, guid, parent, top, style, variable, deleted, set });
    }
    Ok(Nodes { all, keys })
}

/// What stays. `to_read` and `to_expand` are the work that is left.
struct Choice<'a, 'b> {
    message: &'a [u8], t: &'b Types<'b>, nodes: &'b [Node],
    guids: Index<Guid>, climbed: Vec<bool>, keys: Index<&'a [u8]>, children: Index<Guid>,
    wanted: Vec<bool>, expanded: Vec<bool>, blobs: Vec<bool>, far: Vec<Guid>, to_read: Vec<u32>, to_expand: Vec<u32>,
}

impl<'a> Choice<'a, '_> {
    /// Keeps a node and its ancestors. A cycle stops at a kept node. The new ones go into `to_read`.
    fn keep(&mut self, start: u32) {
        let mut stack = vec![start];
        while let Some(i) = stack.pop() {
            if std::mem::replace(&mut self.wanted[i as usize], true) { continue }
            self.to_read.push(i);
            let Some(parent) = self.nodes[i as usize].parent else { continue };
            let range = self.guids.range(parent);
            if range.is_empty() || std::mem::replace(&mut self.climbed[range.start], true) { continue }
            stack.extend(self.guids.all[range].iter().map(|(_, i)| *i));
        }
    }
    /// Keeps a node with all of its descendants. A page that is only referred to keeps no child.
    fn subtree(&mut self, i: u32, asked: bool) {
        if self.expanded[i as usize] { return }
        self.keep(i);
        let node = &self.nodes[i as usize];
        if !asked && (node.top || node.parent.is_none()) { return }
        self.expanded[i as usize] = true;
        self.to_expand.push(i);
    }
    fn refer(&mut self, guid: Guid) {
        for at in self.guids.once(guid) { self.subtree(self.guids.all[at].1, false) }
    }
    fn scan(&self, i: u32, mode: Mode, out: &mut Found<'a>) -> Res<()> {
        let mut r = Reader::new(self.message, self.nodes[i as usize].start as usize);
        loop {
            let id = r.uint()?;
            if id == 0 { return Ok(()) }
            let f = self.t.node.field(id)?;
            // The own guid, the parent and the own key are not references.
            let own = matches!(f.role, Role::Guid | Role::Parent | Role::Key);
            self.t.schema.field(&mut r, f, if own { Mode::Skip } else { mode }, out, 0)?;
        }
    }
    fn blobs_of(&mut self, out: &mut Found) {
        for blob in out.blobs.drain(..) { if let Some(used) = self.blobs.get_mut(blob as usize) { *used = true } }
    }
    fn run(&mut self, ids: &[String]) -> Res<()> {
        for i in 0..self.nodes.len() { if self.nodes[i].top { self.keep(i as u32) } }
        for id in ids {
            match id.as_str() {
                "@variables" => for i in 0..self.nodes.len() { if self.nodes[i].style || self.nodes[i].variable { self.subtree(i as u32, false) } },
                // Without the ones that a person deleted in Figma, as its panel lists them. The engine does not tell them.
                "@listed" => {
                    let gone: HashSet<Guid> = self.nodes.iter().filter(|n| n.deleted).map(|n| n.guid).collect();
                    // A variable of a deleted collection has no mark of its own. One that another still points at comes with it.
                    for i in 0..self.nodes.len() {
                        let n = &self.nodes[i];
                        if n.variable && !n.deleted && !n.set.is_some_and(|set| gone.contains(&set)) { self.subtree(i as u32, false) }
                    }
                }
                // The pages are always kept.
                "@pages" => {}
                _ => {
                    for (n, part) in id.trim_start_matches('I').split(';').enumerate() {
                        let mut numbers = part.split([':', '-']).map(str::parse);
                        let (Some(Ok(session)), Some(Ok(local))) = (numbers.next(), numbers.next()) else { continue };
                        if n > 0 { self.refer((session, local)); continue }
                        for at in self.guids.range((session, local)) { self.subtree(self.guids.all[at].1, true) }
                    }
                }
            }
        }
        let mut out = Found::default();
        loop {
            if let Some(i) = self.to_expand.pop() {
                for at in self.children.once(self.nodes[i as usize].guid) { self.subtree(self.children.all[at].1, true) }
            } else if let Some(i) = self.to_read.pop() {
                self.scan(i, Mode::References, &mut out)?;
                self.blobs_of(&mut out);
                self.far.append(&mut out.far);
                for guid in out.guids.drain(..) { self.refer(guid) }
                for key in out.keys.drain(..) { for at in self.keys.once(key) { self.subtree(self.keys.all[at].1, false) } }
            } else { break }
        }
        // Of a destination, only its blobs: what it refers to does not show.
        let mut far = std::mem::take(&mut self.far);
        far.sort_unstable();
        far.dedup();
        for guid in far { for at in self.guids.range(guid) { self.keep(self.guids.all[at].1) } }
        while let Some(i) = self.to_read.pop() {
            self.scan(i, Mode::OnlyBlobs, &mut out)?;
            self.blobs_of(&mut out);
        }
        Ok(())
    }
}

/// `I12:34;56:78`, as the engine writes an id.
fn is_id(id: &str) -> bool {
    let digits = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit());
    id.strip_prefix('I').unwrap_or(id).split(';').all(|part| part.split_once([':', '-']).is_some_and(|(a, b)| digits(a) && digits(b)))
}

enum Piece { Old(Range<usize>), Nodes(u32), Blobs(u32) }

/// The parts of the message with the nodes of `ids`, their descendants and ancestors, and all that they refer to, or why
/// there is none. A blob that nothing uses stays empty in its place, because the nodes give blobs by position.
pub fn cut(message: &[u8], schema: &Schema, ids: &[String]) -> Res<Result<Cut, &'static str>> {
    if ids.iter().any(|id| !is_id(id) && id != "@variables" && id != "@listed" && id != "@pages") { return Ok(Err("not a node id")) }
    let t = match types_of(schema) { Ok(t) => t, Err(reason) => return Ok(Err(reason)) };
    let (mut r, mut pieces, mut skipped) = (Reader::new(message, 0), Vec::new(), Found::default());
    let (mut nodes, mut blob_at): (Option<Nodes>, Option<Vec<u32>>) = (None, None);
    loop {
        let start = r.at;
        let id = r.uint()?;
        if id == 0 { break }
        let f = t.message.field(id)?;
        if f.name == "nodeChanges" {
            if nodes.is_some() { return Ok(Err("the message has two lists of nodes")) }
            nodes = Some(index_nodes(&mut r, &t)?);
            pieces.push(Piece::Nodes(id));
        } else if f.name == "blobs" {
            if blob_at.is_some() { return Ok(Err("the message has two lists of blobs")) }
            let count = r.count()?;
            let single = &schema.all[f.ty as usize];
            let mut at = Vec::with_capacity(count + 1);
            for _ in 0..count {
                at.push(r.at as u32);
                if single.kind == STRUCT { schema.field(&mut r, &single.fields[0], Mode::Skip, &mut skipped, 1)?; continue }
                loop {
                    let id = r.uint()?;
                    if id == 0 { break }
                    schema.field(&mut r, single.field(id)?, Mode::Skip, &mut skipped, 1)?;
                }
            }
            at.push(r.at as u32);
            blob_at = Some(at);
            pieces.push(Piece::Blobs(id));
        } else {
            // The positions of the blobs would not start at zero.
            if f.name == "blobBaseIndex" && r.clone().uint()? != 0 { return Ok(Err("the blobs of the message have a base position")) }
            schema.field(&mut r, f, Mode::Skip, &mut skipped, 0)?;
            pieces.push(Piece::Old(start..r.at));
        }
    }
    let Some(Nodes { all: nodes, keys }) = nodes else { return Ok(Err("the message has no nodeChanges")) };
    let blob_at = blob_at.unwrap_or_else(|| vec![0]);
    let (count, blob_count) = (nodes.len(), blob_at.len() - 1);
    let mut choice = Choice {
        message, t: &t, nodes: &nodes,
        guids: Index::new(nodes.iter().enumerate().map(|(i, n)| (n.guid, i as u32)).collect()), climbed: vec![false; count],
        keys: Index::new(keys),
        children: Index::new(nodes.iter().enumerate().filter_map(|(i, n)| Some((n.parent?, i as u32))).collect()),
        wanted: vec![false; count], expanded: vec![false; count], blobs: vec![false; blob_count], far: vec![], to_read: vec![], to_expand: vec![],
    };
    choice.run(ids)?;
    let (wanted, blobs) = (choice.wanted, choice.blobs);
    let (kept, used) = (wanted.iter().filter(|w| **w).count(), blobs.iter().filter(|b| **b).count());

    let mut parts: Vec<Part> = Vec::new();
    // Neighbors in the old message go in one piece.
    let old = |parts: &mut Vec<Part>, range: Range<usize>| match parts.last_mut() {
        Some(Part::Old(last)) if last.end == range.start => last.end = range.end,
        _ => parts.push(Part::Old(range)),
    };
    for piece in pieces {
        match piece {
            Piece::Old(range) => old(&mut parts, range),
            Piece::Nodes(id) => {
                parts.push(Part::New([var_uint(id), var_uint(kept as u32)].concat()));
                for (i, node) in nodes.iter().enumerate() { if wanted[i] { old(&mut parts, node.start as usize..node.end as usize) } }
            }
            Piece::Blobs(id) => {
                parts.push(Part::New([var_uint(id), var_uint(blob_count as u32)].concat()));
                for (i, at) in blob_at.windows(2).enumerate() {
                    if blobs[i] { old(&mut parts, at[0] as usize..at[1] as usize) }
                    else if let Some(Part::New(bytes)) = parts.last_mut() { bytes.extend(&t.empty) }
                    else { parts.push(Part::New(t.empty.clone())) }
                }
            }
        }
    }
    // The end of the message, and whatever is after it.
    parts.push(Part::Old(r.at - 1..message.len()));
    Ok(Ok(Cut { parts, nodes: (kept, count), blobs: (used, blob_count) }))
}
