//! A limit of memory for the whole program. What a file says can take much more memory than the file itself: an empty
//! definition of its schema is 3 bytes there and about 100 here. Past the limit, an allocation fails, and Rust stops the
//! program with a message that says so.
use std::{alloc::{GlobalAlloc, Layout, System}, ptr::null_mut, sync::atomic::{AtomicBool, AtomicUsize, Ordering::Relaxed}};

static USED: AtomicUsize = AtomicUsize::new(0);
static MOST: AtomicUsize = AtomicUsize::new(usize::MAX);

static REACHED: AtomicBool = AtomicBool::new(false);

pub fn set(most: usize) { MOST.store(most, Relaxed) }

/// True when an allocation failed. A library can say it in its own way, as data that it cannot read.
pub fn reached() -> bool { REACHED.load(Relaxed) }

pub struct Limited;

/// Counts `size` more bytes, when they fit.
fn take(size: usize) -> bool {
    let fits = USED.fetch_add(size, Relaxed).saturating_add(size) <= MOST.load(Relaxed);
    if !fits { give(size); REACHED.store(true, Relaxed) }
    fits
}
fn give(size: usize) { USED.fetch_sub(size, Relaxed); }

// SAFETY: each call goes to the allocator of the system with the same arguments, or answers null, which means no memory.
unsafe impl GlobalAlloc for Limited {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        if !take(layout.size()) { return null_mut() }
        let got = unsafe { System.alloc(layout) };
        if got.is_null() { give(layout.size()) }
        got
    }
    unsafe fn alloc_zeroed(&self, layout: Layout) -> *mut u8 {
        if !take(layout.size()) { return null_mut() }
        let got = unsafe { System.alloc_zeroed(layout) };
        if got.is_null() { give(layout.size()) }
        got
    }
    unsafe fn dealloc(&self, at: *mut u8, layout: Layout) {
        unsafe { System.dealloc(at, layout) };
        give(layout.size());
    }
    unsafe fn realloc(&self, at: *mut u8, layout: Layout, size: usize) -> *mut u8 {
        // The new block and the old one can be there at the same time.
        if !take(size) { return null_mut() }
        let got = unsafe { System.realloc(at, layout, size) };
        give(if got.is_null() { size } else { layout.size() });
        got
    }
}
