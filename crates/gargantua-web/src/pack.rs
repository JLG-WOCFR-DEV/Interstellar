//! Little-endian packing of baked startup assets, so a Web Worker can transfer
//! them to the page as one `ArrayBuffer`. Every array starts on a 4-byte
//! boundary, which lets the reader copy it through a typed-array view.

use gargantua_core::{CubeMipLevel, SchwarzschildTables, StarAtlas, Table2D};
use js_sys::{Float32Array, Uint8Array, Uint16Array, Uint32Array};

pub const MAGIC_TABLES: u32 = u32::from_le_bytes(*b"GTB1");
pub const MAGIC_CUBE: u32 = u32::from_le_bytes(*b"GCB1");
pub const MAGIC_ATLAS: u32 = u32::from_le_bytes(*b"GAT1");

#[derive(Default)]
pub struct Writer(pub Vec<u8>);

impl Writer {
    pub fn u32(&mut self, v: u32) {
        self.0.extend_from_slice(&v.to_le_bytes());
    }

    fn align(&mut self) {
        while !self.0.len().is_multiple_of(4) {
            self.0.push(0);
        }
    }

    pub fn f32s(&mut self, v: &[f32]) {
        self.u32(v.len() as u32);
        self.0.reserve(v.len() * 4);
        for x in v {
            self.0.extend_from_slice(&x.to_le_bytes());
        }
    }

    pub fn u16s(&mut self, v: &[u16]) {
        self.u32(v.len() as u32);
        self.0.reserve(v.len() * 2 + 2);
        for x in v {
            self.0.extend_from_slice(&x.to_le_bytes());
        }
        self.align();
    }

    pub fn u32s(&mut self, v: &[u32]) {
        self.u32(v.len() as u32);
        self.0.reserve(v.len() * 4);
        for x in v {
            self.0.extend_from_slice(&x.to_le_bytes());
        }
    }

    fn table(&mut self, t: &Table2D) {
        self.u32(t.width);
        self.u32(t.height);
        self.u32(t.channels);
        self.f32s(&t.data);
    }

    pub fn tables(mut self, t: &SchwarzschildTables) -> Vec<u8> {
        self.u32(MAGIC_TABLES);
        self.table(&t.defl);
        self.table(&t.apsis);
        self.table(&t.inv);
        self.0
    }

    pub fn cube(mut self, levels: &[CubeMipLevel]) -> Vec<u8> {
        self.u32(MAGIC_CUBE);
        self.u32(levels.len() as u32);
        for l in levels {
            self.u32(l.size);
            self.u32(l.layers);
            self.u16s(&l.data);
        }
        self.0
    }

    pub fn atlas(mut self, a: &StarAtlas) -> Vec<u8> {
        self.u32(MAGIC_ATLAS);
        self.u32(a.n);
        self.u32(a.layers);
        self.u32(a.star_count as u32);
        self.u32(a.merged_count as u32);
        self.u32s(&a.data);
        self.0
    }
}

/// Reads a packed buffer straight from JS memory: headers word by word, arrays
/// with one typed-array copy each.
pub struct Reader {
    bytes: Uint8Array,
    pos: u32,
}

impl Reader {
    pub fn new(bytes: &Uint8Array) -> Self {
        // Typed views need an aligned byte offset; a fresh copy starts at 0.
        let bytes = if bytes.byte_offset().is_multiple_of(4) {
            bytes.clone()
        } else {
            Uint8Array::new(bytes)
        };
        Self { bytes, pos: 0 }
    }

    fn take(&mut self, n: u32) -> Result<u32, String> {
        let end = self.pos.checked_add(n).ok_or("asset overflow")?;
        if end > self.bytes.length() {
            return Err("truncated asset buffer".into());
        }
        let at = self.bytes.byte_offset() + self.pos;
        self.pos = end.next_multiple_of(4);
        Ok(at)
    }

    pub fn u32(&mut self) -> Result<u32, String> {
        let at = self.take(4)? - self.bytes.byte_offset();
        let mut b = [0u8; 4];
        self.bytes.subarray(at, at + 4).copy_to(&mut b);
        Ok(u32::from_le_bytes(b))
    }

    pub fn f32s(&mut self) -> Result<Vec<f32>, String> {
        let n = self.u32()?;
        let at = self.take(n.checked_mul(4).ok_or("asset overflow")?)?;
        Ok(Float32Array::new_with_byte_offset_and_length(&self.bytes.buffer(), at, n).to_vec())
    }

    pub fn u16s(&mut self) -> Result<Vec<u16>, String> {
        let n = self.u32()?;
        let at = self.take(n.checked_mul(2).ok_or("asset overflow")?)?;
        Ok(Uint16Array::new_with_byte_offset_and_length(&self.bytes.buffer(), at, n).to_vec())
    }

    pub fn u32s(&mut self) -> Result<Vec<u32>, String> {
        let n = self.u32()?;
        let at = self.take(n.checked_mul(4).ok_or("asset overflow")?)?;
        Ok(Uint32Array::new_with_byte_offset_and_length(&self.bytes.buffer(), at, n).to_vec())
    }

    fn expect(&mut self, magic: u32) -> Result<(), String> {
        if self.u32()? != magic {
            return Err("unexpected asset kind".into());
        }
        Ok(())
    }

    fn table(&mut self) -> Result<Table2D, String> {
        Ok(Table2D {
            width: self.u32()?,
            height: self.u32()?,
            channels: self.u32()?,
            data: self.f32s()?,
        })
    }

    pub fn tables(mut self) -> Result<SchwarzschildTables, String> {
        self.expect(MAGIC_TABLES)?;
        Ok(SchwarzschildTables {
            defl: self.table()?,
            apsis: self.table()?,
            inv: self.table()?,
        })
    }

    pub fn cube(mut self) -> Result<Vec<CubeMipLevel>, String> {
        self.expect(MAGIC_CUBE)?;
        let count = self.u32()?;
        (0..count)
            .map(|_| {
                Ok(CubeMipLevel {
                    size: self.u32()?,
                    layers: self.u32()?,
                    data: self.u16s()?,
                })
            })
            .collect()
    }

    pub fn atlas(mut self) -> Result<StarAtlas, String> {
        self.expect(MAGIC_ATLAS)?;
        Ok(StarAtlas {
            n: self.u32()?,
            layers: self.u32()?,
            star_count: self.u32()? as usize,
            merged_count: self.u32()? as usize,
            data: self.u32s()?,
        })
    }
}
