//! The Kiwi format of the .fig: the schema and a walk through the values, which builds no objects.
use crate::{Res, bad};
use std::collections::BTreeMap;

pub const BOOL: i32 = -1;
pub const BYTE: i32 = -2;
pub const INT: i32 = -3;
pub const UINT: i32 = -4;
pub const FLOAT: i32 = -5;
pub const STRING: i32 = -6;
pub const INT64: i32 = -7;
pub const UINT64: i32 = -8;
pub const ENUM: u8 = 0;
pub const STRUCT: u8 = 1;
pub const MESSAGE: u8 = 2;
/// Values inside values: the limit of the engine.
const MAX_DEPTH: usize = 384;
const NONE: u32 = u32::MAX;

/// What a field is for the cut, by its name.
#[derive(Clone, Copy, PartialEq)]
pub enum Role { Other, Guid, Parent, Type, StyleType, Key, Deleted, Set, NotFollowed, Interactions }

pub struct Field { pub name: String, pub ty: i32, pub array: bool, pub value: u32, pub role: Role, blob: bool }
/// `by` gives the place of a field by its number, and `rare` does it for a number too large for a table of that size.
pub struct Definition { pub name: String, pub kind: u8, pub fields: Vec<Field>, by: Vec<u32>, rare: BTreeMap<u32, u32> }

impl Definition {
    pub fn field(&self, value: u32) -> Res<&Field> {
        let place = self.by.get(value as usize).filter(|i| **i != NONE).or_else(|| self.rare.get(&value));
        place.map(|i| &self.fields[*i as usize]).ok_or(()).or_else(|()| bad(&format!("{} has no field {value}", self.name)))
    }
    pub fn named(&self, name: &str) -> Option<&Field> { self.fields.iter().find(|f| f.name == name) }
}

#[derive(Clone)]
pub struct Reader<'a> { pub data: &'a [u8], pub at: usize }

impl<'a> Reader<'a> {
    pub fn new(data: &'a [u8], at: usize) -> Self { Reader { data, at } }
    #[inline]
    pub fn byte(&mut self) -> Res<u8> {
        let Some(byte) = self.data.get(self.at) else { return bad("it ends in the middle of a value") };
        self.at += 1;
        Ok(*byte)
    }
    pub fn skip(&mut self, length: usize) -> Res<()> {
        if length > self.data.len() - self.at { return bad("it ends in the middle of a value") }
        self.at += length;
        Ok(())
    }
    #[inline]
    pub fn uint(&mut self) -> Res<u32> {
        let (mut value, mut shift) = (0u32, 0);
        loop {
            let byte = self.byte()?;
            value |= u32::from(byte & 127) << shift;
            shift += 7;
            if byte & 128 == 0 || shift >= 35 { return Ok(value) }
        }
    }
    /// Each item of a list takes a byte or more.
    pub fn count(&mut self) -> Res<usize> {
        let count = self.uint()? as usize;
        if count > self.data.len() - self.at { return bad("a list is longer than what is left") }
        Ok(count)
    }
    pub fn string(&mut self) -> Res<&'a [u8]> {
        let data = self.data;
        let Some(length) = data[self.at..].iter().position(|b| *b == 0) else { return bad("a text has no end") };
        let text = &data[self.at..self.at + length];
        self.at += length + 1;
        Ok(text)
    }
}

fn signed(value: u32) -> i32 { (value >> 1) as i32 ^ -((value & 1) as i32) }

fn role(name: &str) -> Role {
    match name {
        "guid" => Role::Guid,
        "parentIndex" => Role::Parent,
        "type" => Role::Type,
        "styleType" => Role::StyleType,
        "key" => Role::Key,
        "isSoftDeleted" => Role::Deleted,
        "variableSetID" => Role::Set,
        // They point to other nodes, and a response does not show them.
        "handoffStatusMap" | "ancestorPathBeforeDeletion" | "detachedSymbolId" | "hyperlink" | "editInfo" => Role::NotFollowed,
        "prototypeInteractions" => Role::Interactions,
        _ => Role::Other,
    }
}

pub struct Schema { pub all: Vec<Definition>, guid: i32 }

impl Schema {
    pub fn parse(data: &[u8]) -> Res<Schema> {
        let mut r = Reader::new(data, 0);
        let text = |b: &[u8]| String::from_utf8_lossy(b).into_owned();
        let mut all = Vec::new();
        for _ in 0..r.count()? {
            let name = text(r.string()?);
            let kind = r.byte()?;
            if kind > MESSAGE { return bad("the schema has a definition of an unknown kind") }
            let count = r.count()?;
            // A few bytes can give a field any number, so the table grows with the fields and not with their numbers.
            let (mut fields, mut by, mut rare) = (Vec::new(), vec![NONE; count * 4], BTreeMap::new());
            for i in 0..count as u32 {
                let name = text(r.string()?);
                let (ty, array, value) = (signed(r.uint()?), r.byte()? != 0, r.uint()?);
                match by.get_mut(value as usize) { Some(place) => *place = i, None => { rare.insert(value, i); } }
                fields.push(Field { role: role(&name), blob: name.to_ascii_lowercase().contains("blob"), name, ty, array, value });
            }
            // A struct without fields takes no bytes: an array of it would have no limit.
            if kind == STRUCT && fields.is_empty() { return bad("the schema has an empty struct") }
            all.push(Definition { name, kind, fields, by, rare });
        }
        let size = all.len() as i32;
        if all.iter().any(|d| d.kind != ENUM && d.fields.iter().any(|f| f.ty < UINT64 || f.ty >= size)) { return bad("the schema has an unknown type") }
        let guid = all.iter().position(|d| d.name == "GUID").map_or(NONE as i32, |i| i as i32);
        Ok(Schema { all, guid })
    }
    pub fn find(&self, name: &str) -> Option<(i32, &Definition)> {
        self.all.iter().position(|d| d.name == name).map(|i| (i as i32, &self.all[i]))
    }
}

/// How a walk treats what it finds.
#[derive(Clone, Copy, PartialEq)]
pub enum Mode {
    /// Reads past the values.
    Skip,
    /// Reports the references, and the destinations of the interactions apart.
    References,
    /// Inside an interaction: a node there stays without its children.
    Destination,
    OnlyBlobs,
}

pub type Guid = (u32, u32);

#[derive(Default)]
pub struct Found<'a> { pub guids: Vec<Guid>, pub far: Vec<Guid>, pub keys: Vec<&'a [u8]>, pub blobs: Vec<u32> }

impl Schema {
    pub fn field<'a>(&self, r: &mut Reader<'a>, f: &Field, mut mode: Mode, out: &mut Found<'a>, depth: usize) -> Res<()> {
        match (f.role, mode) {
            (Role::NotFollowed, Mode::References | Mode::Destination) => mode = Mode::Skip,
            (Role::Interactions, Mode::References) => mode = Mode::Destination,
            _ => {}
        }
        if !f.array { return self.value(r, f, mode, out, depth) }
        let count = r.count()?;
        if f.ty == BYTE { return r.skip(count) }
        for _ in 0..count { self.value(r, f, mode, out, depth)? }
        Ok(())
    }

    fn value<'a>(&self, r: &mut Reader<'a>, f: &Field, mode: Mode, out: &mut Found<'a>, depth: usize) -> Res<()> {
        match f.ty {
            BOOL | BYTE => { r.byte()?; }
            FLOAT => if r.byte()? != 0 { r.skip(3)? },
            INT64 | UINT64 => {
                for _ in 0..8 { if r.byte()? & 128 == 0 { return Ok(()) } }
                r.byte()?;
            }
            STRING => {
                let text = r.string()?;
                if f.role == Role::Key && mode == Mode::References { out.keys.push(text) }
            }
            INT | UINT => {
                let value = r.uint()?;
                if f.blob && mode != Mode::Skip {
                    // A negative position is of no blob.
                    if f.ty == UINT { out.blobs.push(value) } else if value & 1 == 0 { out.blobs.push(value >> 1) }
                }
            }
            ty => {
                if depth >= MAX_DEPTH { return bad("its values are too deep") }
                let d = &self.all[ty as usize];
                if d.kind == ENUM {
                    r.uint()?;
                } else if ty == self.guid && mode != Mode::Skip {
                    let guid = (r.uint()?, r.uint()?);
                    match mode {
                        Mode::References => out.guids.push(guid),
                        Mode::Destination => out.far.push(guid),
                        _ => {}
                    }
                } else if d.kind == STRUCT {
                    for f in &d.fields { self.field(r, f, mode, out, depth + 1)? }
                } else {
                    loop {
                        let id = r.uint()?;
                        if id == 0 { break }
                        self.field(r, d.field(id)?, mode, out, depth + 1)?;
                    }
                }
            }
        }
        Ok(())
    }
}
