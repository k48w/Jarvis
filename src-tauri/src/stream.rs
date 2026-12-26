//! SSE framing shared by all providers. Transport chunks are arbitrary bytes.
#[derive(Default)]
pub(crate) struct Lines {
    line: Vec<u8>,
    after_cr: bool,
    started: bool,
}
impl Lines {
    pub fn feed(&mut self, chunk: &[u8]) -> Result<Vec<String>, String> {
        let mut out = Vec::new();
        for &byte in chunk {
            if std::mem::take(&mut self.after_cr) && byte == b'\n' {
                continue;
            }
            if matches!(byte, b'\r' | b'\n') {
                self.after_cr = byte == b'\r';
                let line = std::str::from_utf8(&self.line)
                    .map_err(|_| "Resposta com UTF-8 inválido.")?;
                let line = if self.started { line } else { line.strip_prefix('\u{feff}').unwrap_or(line) };
                self.started = true;
                out.push(line.to_owned());
                self.line.clear();
            } else {
                if self.line.len() >= 2 * 1024 * 1024 {
                    return Err("Linha de resposta muito grande.".into());
                }
                self.line.push(byte);
            }
        }
        Ok(out)
    }
    pub fn finish(self) -> Result<(), String> {
        if self.line.iter().all(u8::is_ascii_whitespace) {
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
        let raw = "\u{feff}data: ação amanhã 🚀\r\ndata: fim\r\rdata: ok\n";
        for n in 0..=raw.len() {
            let mut lines = Lines::default();
            let (a, b) = raw.as_bytes().split_at(n);
            let mut got = lines.feed(a).unwrap();
            got.extend(lines.feed(b).unwrap());
            lines.finish().unwrap();
            assert_eq!(got, ["data: ação amanhã 🚀", "data: fim", "", "data: ok"]);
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
