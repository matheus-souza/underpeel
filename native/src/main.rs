//! Writes a .fig with only some nodes and what they use: `underpeel-cut <file> <out> [MB]`, with one node id on each line
//! of the input. No part of the file takes more than MB when it is read, and the program takes four times that at most.
//! It answers with JSON, as `src/fig/main.ts` does.
mod kiwi;
mod limit;
mod message;
mod zip;

use std::{env, fs::{File, OpenOptions}, io::{Read, Write}, os::unix::fs::{FileExt, OpenOptionsExt}, process::exit};

#[global_allocator]
static MEMORY: limit::Limited = limit::Limited;

pub enum Error { Bad(String), TooLarge(&'static str), Io(std::io::Error) }
pub type Res<T> = Result<T, Error>;
pub fn bad<T>(what: &str) -> Res<T> { Err(Error::Bad(format!("not a .fig that underpeel can read: {what}"))) }
impl From<std::io::Error> for Error { fn from(e: std::io::Error) -> Self { Error::Io(e) } }

const MAGIC: &[u8] = b"fig-kiwi";
const HEADER: usize = 12;
const ZSTD: [u8; 4] = [0x28, 0xb5, 0x2f, 0xfd];

fn is_zstd(chunk: &[u8]) -> bool { chunk.starts_with(&ZSTD) }

/// A stream of deflate, without a header.
fn deflated(data: &[u8], most: usize, large: &'static str, broken: &str) -> Res<Vec<u8>> {
    use miniz_oxide::inflate::{TINFLStatus, decompress_to_vec_with_limit};
    decompress_to_vec_with_limit(data, most).or_else(|e| if e.status == TINFLStatus::HasMoreOutput { Err(Error::TooLarge(large)) } else { bad(broken) })
}

fn inflate(chunk: &[u8], most: usize) -> Res<Vec<u8>> {
    let large = "a chunk is too large to decompress";
    inflate_to(chunk, most, large).map_err(|error| if limit::reached() { Error::TooLarge(large) } else { error })
}

fn inflate_to(chunk: &[u8], most: usize, large: &'static str) -> Res<Vec<u8>> {
    let broken = "a chunk does not decompress";
    if !is_zstd(chunk) { return deflated(chunk, most, large, broken) }
    let Ok(mut decoder) = ruzstd::decoding::StreamingDecoder::new(chunk) else { return bad(broken) };
    // The size that the chunk says is only a hint: a small chunk can say any number.
    let hint = usize::try_from(decoder.decoder.content_size()).unwrap_or(most).min(most).min(chunk.len().saturating_mul(64));
    let mut out = Vec::with_capacity(hint + 1);
    if (&mut decoder).take(most as u64 + 1).read_to_end(&mut out).is_err() { return bad(broken) }
    if out.len() > most { return Err(Error::TooLarge(large)) }
    let said = decoder.decoder.get_checksum_from_data();
    if said.is_some() && said != decoder.decoder.get_calculated_checksum() { return bad(broken) }
    Ok(out)
}

/// Blocks that are only copies, in zstd or in deflate: the engine reads them at once, and there is nothing to compress.
struct Blocks { zstd: bool, size: usize }

impl Blocks {
    fn most(&self) -> usize { if self.zstd { 1 << 17 } else { 65_535 } }
    fn count(&self) -> usize { self.size.div_ceil(self.most()).max(1) }
    fn length(&self) -> usize { self.size + if self.zstd { 10 + 3 * self.count() } else { 5 * self.count() } }
    fn start(&self) -> Vec<u8> {
        if !self.zstd { return vec![] }
        // The size of the content in 4 bytes, and a window of 128 KiB.
        [&ZSTD[..], &[0x80, 0x38], &(self.size as u32).to_le_bytes()].concat()
    }
    fn header(&self, size: usize, last: bool) -> Vec<u8> {
        if self.zstd { return ((size as u32) << 3 | u32::from(last)).to_le_bytes()[..3].to_vec() }
        [&[u8::from(last)][..], &(size as u16).to_le_bytes(), &(!(size as u16)).to_le_bytes()].concat()
    }
}

struct Output<'a> { to: std::io::BufWriter<&'a mut File>, crc: crc32fast::Hasher }
impl Output<'_> {
    fn put(&mut self, bytes: &[u8]) -> Res<()> { self.crc.update(bytes); Ok(self.to.write_all(bytes)?) }
}

enum Answer { Cut { nodes: (usize, usize), blobs: (usize, usize) }, Whole(&'static str) }

fn cut_file(file: &str, ids: &[String], out: &str, most: usize) -> Res<Answer> {
    let source = File::open(file)?;
    let size = source.metadata()?.len();
    // An old Figma saved the `canvas.fig` itself as the .fig, with no ZIP around it.
    let mut first = [0; HEADER];
    let bare = size >= HEADER as u64 && source.read_exact_at(&mut first, 0).is_ok() && first.starts_with(MAGIC);
    let entries = if bare {
        let Ok(size) = u32::try_from(size) else { return Err(Error::TooLarge("canvas.fig is too large to read")) };
        vec![zip::Entry { name: b"canvas.fig".to_vec(), flags: 0, method: zip::STORED, time: 0, crc: 0, compressed: size, size, at: 0 }]
    } else { zip::read(&source)? };
    let mut found = entries.iter().enumerate().filter(|(_, e)| e.name == b"canvas.fig");
    let (Some((made, entry)), None) = (found.next(), found.next()) else { return Ok(Answer::Whole("the file has no single canvas.fig")) };
    if entry.compressed as usize > most { return Err(Error::TooLarge("canvas.fig is too large to read")) }
    let mut canvas = zip::read_at(&source, entry.at, entry.compressed as usize)?;
    if entry.method != zip::STORED {
        canvas = deflated(&canvas, most, "canvas.fig is too large to decompress", "canvas.fig does not decompress")?;
    }
    if !canvas.starts_with(MAGIC) { return Ok(Answer::Whole("canvas.fig is of another format")) }
    let (mut chunks, mut at) = (Vec::new(), HEADER);
    while at < canvas.len() {
        if at + 4 > canvas.len() { return bad("a chunk has no length") }
        let length = zip::u32_at(&canvas, at) as usize;
        at += 4;
        if length > canvas.len() - at { return bad("a chunk is longer than the file") }
        chunks.push(at..at + length);
        at += length;
    }
    if chunks.len() < 2 { return bad("it has no schema or no message") }
    let schema = kiwi::Schema::parse(&inflate(&canvas[chunks[0].clone()], most)?)?;
    let zstd = is_zstd(&canvas[chunks[1].clone()]);
    let message = inflate(&canvas[chunks[1].clone()], most)?;
    // Only what the new file copies stays in the memory.
    let (before, after) = (canvas[..chunks[0].end].to_vec(), canvas[chunks[1].end..].to_vec());
    drop(canvas);
    let cut = match message::cut(&message, &schema, ids)? { Ok(cut) => cut, Err(reason) => return Ok(Answer::Whole(reason)) };

    let blocks = Blocks { zstd, size: cut.parts.iter().map(|p| p.bytes(&message).len()).sum() };
    let Ok(length) = u32::try_from(before.len() + 4 + blocks.length() + after.len()) else { return bad("the ZIP would be a ZIP64") };
    let write = |to: &mut File| -> Res<u32> {
        let mut o = Output { to: std::io::BufWriter::with_capacity(1 << 18, to), crc: crc32fast::Hasher::new() };
        o.put(&before)?;
        o.put(&(blocks.length() as u32).to_le_bytes())?;
        o.put(&blocks.start())?;
        let (mut left, mut block) = (blocks.size, 0);
        if left == 0 { o.put(&blocks.header(0, true))? }
        for part in &cut.parts {
            let mut bytes = part.bytes(&message);
            while !bytes.is_empty() {
                if block == 0 {
                    block = left.min(blocks.most());
                    left -= block;
                    o.put(&blocks.header(block, left == 0))?;
                }
                let (now, rest) = bytes.split_at(bytes.len().min(block));
                o.put(now)?;
                block -= now.len();
                bytes = rest;
            }
        }
        o.put(&after)?;
        o.to.flush()?;
        Ok(o.crc.finalize())
    };
    let mut target = OpenOptions::new().write(true).create_new(true).mode(0o600).open(out)?;
    // In the format of the file: the engine finds the images of an old one only in that format.
    let written = if bare { write(&mut target).map(|_| ()) } else { zip::write(&mut target, &source, &entries, made, length, write) };
    if let Err(error) = written {
        drop(target);
        let _ = std::fs::remove_file(out);
        return Err(error);
    }
    Ok(Answer::Cut { nodes: cut.nodes, blobs: cut.blobs })
}

fn quoted(text: &str) -> String {
    let mut out = String::with_capacity(text.len() + 2);
    out.push('"');
    for c in text.chars() {
        match c {
            '"' | '\\' => out.extend(['\\', c]),
            c if (c as u32) < 32 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    let mut input = String::new();
    let read = std::io::stdin().read_to_string(&mut input);
    let ids: Vec<String> = input.lines().map(str::trim).filter(|l| !l.is_empty()).map(String::from).collect();
    let ([file, out] | [file, out, _], true, true) = (&args[..], read.is_ok(), !ids.is_empty()) else {
        eprintln!("underpeel: the cut needs a file, an output and node ids");
        exit(2);
    };
    let most = args.get(2).and_then(|mb| mb.parse::<usize>().ok()).map_or(1 << 30, |mb| mb << 20);
    limit::set(most.saturating_mul(4));
    let whole = |reason: &str, memory: &str| println!("{{\"cut\":false,\"reason\":{}{memory}}}", quoted(reason));
    match cut_file(file, &ids, out, most) {
        Ok(Answer::Cut { nodes, blobs }) => println!("{{\"cut\":true,\"nodes\":{{\"kept\":{},\"total\":{}}},\"blobs\":{{\"kept\":{},\"total\":{}}}}}", nodes.0, nodes.1, blobs.0, blobs.1),
        Ok(Answer::Whole(reason)) => whole(reason, ""),
        Err(Error::Bad(reason)) => whole(&reason, ""),
        Err(Error::TooLarge(reason)) => whole(reason, ",\"memory\":true"),
        Err(Error::Io(error)) => {
            eprintln!("underpeel: {error}");
            exit(1);
        }
    }
}
