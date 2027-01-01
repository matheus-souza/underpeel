//! The ZIP of a .fig: stored and deflated entries, without ZIP64 and without encryption. A name is only bytes to copy.
use crate::{Res, bad};
use std::{fs::File, io::Write, os::unix::fs::FileExt};

const LOCAL: u32 = 0x0403_4b50;
const CENTRAL: u32 = 0x0201_4b50;
const END: u32 = 0x0605_4b50;
pub const STORED: u16 = 0;

#[derive(Clone)]
pub struct Entry { pub name: Vec<u8>, pub flags: u16, pub method: u16, pub time: u32, pub crc: u32, pub compressed: u32, pub size: u32, pub at: u64 }

pub fn read_at(file: &File, at: u64, length: usize) -> Res<Vec<u8>> {
    let mut data = vec![0; length];
    match file.read_exact_at(&mut data, at) {
        Err(e) if e.kind() == std::io::ErrorKind::UnexpectedEof => bad("the ZIP ends too soon"),
        Err(e) => Err(e.into()),
        Ok(()) => Ok(data),
    }
}
fn u16_at(b: &[u8], at: usize) -> u16 { u16::from_le_bytes([b[at], b[at + 1]]) }
pub fn u32_at(b: &[u8], at: usize) -> u32 { u32::from_le_bytes([b[at], b[at + 1], b[at + 2], b[at + 3]]) }

pub fn read(file: &File) -> Res<Vec<Entry>> {
    let length = file.metadata()?.len();
    if length < 22 { return bad("it is not a ZIP") }
    let tail = read_at(file, length.saturating_sub(22 + 0xffff), length.min(22 + 0xffff) as usize)?;
    let Some(end) = (0..=tail.len() - 22).rev().find(|at| u32_at(&tail, *at) == END) else { return bad("it is not a ZIP") };
    let (count, size, start) = (u16_at(&tail, end + 10), u32_at(&tail, end + 12), u32_at(&tail, end + 16));
    // ZIP64 puts these marks in place of the numbers.
    if count == 0xffff || size == u32::MAX || start == u32::MAX { return bad("it is a ZIP64") }
    if u16_at(&tail, end + 4) != 0 || u16_at(&tail, end + 6) != 0 { return bad("the ZIP has more than one disk") }
    if u64::from(start) + u64::from(size) > length { return bad("the list of the ZIP is out of the file") }
    let list = read_at(file, start.into(), size as usize)?;
    let (mut entries, mut used, mut at) = (Vec::new(), 0u64, 0usize);
    for _ in 0..count {
        if at + 46 > list.len() || u32_at(&list, at) != CENTRAL { return bad("the list of the ZIP is broken") }
        let (flags, method) = (u16_at(&list, at + 8), u16_at(&list, at + 10));
        let (compressed, plain, local) = (u32_at(&list, at + 20), u32_at(&list, at + 24), u32_at(&list, at + 42));
        let name = u16_at(&list, at + 28) as usize;
        let next = at + 46 + name + u16_at(&list, at + 30) as usize + u16_at(&list, at + 32) as usize;
        if next > list.len() { return bad("the list of the ZIP is broken") }
        if flags & 0x41 != 0 { return bad("the ZIP is encrypted") }
        if method != STORED && method != 8 { return bad("the ZIP has an unknown compression") }
        if compressed == u32::MAX || plain == u32::MAX || local == u32::MAX { return bad("it is a ZIP64") }
        if u64::from(local) + 30 > length { return bad("an entry of the ZIP is out of the file") }
        let header = read_at(file, local.into(), 30)?;
        if u32_at(&header, 0) != LOCAL { return bad("an entry of the ZIP has no header") }
        let data = u64::from(local) + 30 + u64::from(u16_at(&header, 26)) + u64::from(u16_at(&header, 28));
        if data + u64::from(compressed) > length { return bad("an entry of the ZIP is out of the file") }
        // Entries that share their bytes would multiply them in a copy.
        used += u64::from(compressed);
        if used > length { return bad("the entries of the ZIP share their data") }
        entries.push(Entry { name: list[at + 46..at + 46 + name].to_vec(), flags, method, time: u32_at(&list, at + 12), crc: u32_at(&list, at + 16), compressed, size: plain, at: data });
        at = next;
    }
    Ok(entries)
}

/// What the local header and the list have alike.
fn same(e: &Entry) -> Vec<u8> {
    let mut out = Vec::with_capacity(26);
    for v in [20, e.flags & !0x08, e.method] { out.extend(v.to_le_bytes()) }
    for v in [e.time, e.crc, e.compressed, e.size] { out.extend(v.to_le_bytes()) }
    out.extend((e.name.len() as u16).to_le_bytes());
    out.extend([0, 0]);
    out
}

/// Writes a ZIP with the entries, in their order. The data of an entry is copied as it is compressed, but the one of
/// `made`, of `length` bytes, comes from `write`, which gives its checksum.
pub fn write(out: &mut File, source: &File, entries: &[Entry], made: usize, length: u32, mut write: impl FnMut(&mut File) -> Res<u32>) -> Res<()> {
    let (mut list, mut at) = (Vec::new(), 0u64);
    for (i, entry) in entries.iter().enumerate() {
        let mut e = entry.clone();
        if i == made { (e.method, e.compressed, e.size, e.crc) = (STORED, length, length, 0) }
        out.write_all(&[&LOCAL.to_le_bytes(), same(&e).as_slice(), &e.name].concat())?;
        if i == made {
            e.crc = write(out)?;
            out.write_all_at(&e.crc.to_le_bytes(), at + 14)?;
        } else {
            let mut done = 0;
            while done < e.compressed {
                let size = (e.compressed - done).min(1 << 20);
                out.write_all(&read_at(source, e.at + u64::from(done), size as usize)?)?;
                done += size;
            }
        }
        list.extend([&CENTRAL.to_le_bytes()[..], &[20, 0], same(&e).as_slice(), &[0; 10], &(at as u32).to_le_bytes(), &e.name].concat());
        at += 30 + e.name.len() as u64 + u64::from(e.compressed);
        if at >= 0xffff_ffff { return bad("the ZIP would be a ZIP64") }
    }
    let count = (entries.len() as u16).to_le_bytes();
    out.write_all(&list)?;
    out.write_all(&[&END.to_le_bytes(), &[0; 4][..], &count, &count, &(list.len() as u32).to_le_bytes(), &(at as u32).to_le_bytes(), &[0, 0]].concat())?;
    Ok(())
}
