//! SSE framing shared by all providers. Transport chunks are arbitrary bytes.
#[derive(Default)]
pub(crate) struct Lines(Vec<u8>);
impl Lines {
    pub fn feed(&mut self, chunk: &[u8]) -> Result<Vec<String>, String> {
        let mut out = Vec::new();
        for piece in chunk.split_inclusive(|&b| b == b'\n') {
            if self.0.len() + piece.len() > 2 * 1024 * 1024 {
                return Err("Linha de resposta muito grande.".into());
            }
            self.0.extend_from_slice(piece);
            if piece.ends_with(b"\n") {
                let line =
                    std::str::from_utf8(&self.0).map_err(|_| "Resposta com UTF-8 inválido.")?;
                out.push(line.trim_end_matches(['\r', '\n']).to_owned());
                self.0.clear();
            }
        }
        Ok(out)
    }
    pub fn finish(self) -> Result<(), String> {
        if self.0.iter().all(u8::is_ascii_whitespace) {
            Ok(())
        } else {
            Err("Transmissão interrompida. A última linha ficou incompleta.".into())
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn every_byte_boundary() {
        let raw = "data: ação amanhã 🚀\r\ndata: fim\n";
        for n in 0..=raw.len() {
            let mut lines = Lines::default();
            let (a, b) = raw.as_bytes().split_at(n);
            let mut got = lines.feed(a).unwrap();
            got.extend(lines.feed(b).unwrap());
            lines.finish().unwrap();
            assert_eq!(got, ["data: ação amanhã 🚀", "data: fim"]);
        }
    }
    #[test]
    fn reject_incomplete_or_invalid() {
        let mut s = Lines::default();
        assert!(s.feed(b"data: \xff\n").is_err());
        let mut s = Lines::default();
        s.feed(b"data: tail").unwrap();
        assert!(s.finish().is_err());
        assert!(Lines::default()
            .feed(&vec![0; 2 * 1024 * 1024 + 1])
            .is_err());
    }
}
