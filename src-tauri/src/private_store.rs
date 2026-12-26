//! Private records are readable from legacy JSON and sealed on the next write.
use std::{fs, io::Write, path::Path};
use uuid::Uuid;

pub fn atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let dir = path.parent().ok_or("Destino inválido")?;
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let tmp = dir.join(format!(".jarvis-{}.tmp", Uuid::new_v4()));
    let mut f = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&tmp)
        .map_err(|e| e.to_string())?;
    let result = (|| -> std::io::Result<()> {
        f.write_all(bytes)?;
        f.sync_all()?;
        drop(f);
        fs::rename(&tmp, path)
    })();
    if let Err(e) = result {
        let _ = fs::remove_file(tmp);
        return Err(format!("Não foi possível substituir o arquivo: {e}"));
    }
    Ok(())
}
#[cfg(windows)]
const HEADER: &[u8] = b"JARVIS/DPAPI/1\n";
pub fn write(path: &Path, data: &[u8]) -> Result<(), String> {
    #[cfg(windows)]
    {
        let mut sealed = HEADER.to_vec();
        sealed.extend(crate::config::protect_bytes_dpapi(data)?);
        atomic(path, &sealed)
    }
    #[cfg(not(windows))]
    atomic(path, data)
}
pub fn read(path: &Path) -> Result<String, String> {
    let bytes = fs::read(path).map_err(|e| e.to_string())?;
    #[cfg(windows)]
    let bytes = if let Some(payload) = bytes.strip_prefix(HEADER) {
        crate::config::unprotect_bytes_dpapi(payload)?
    } else {
        bytes
    };
    String::from_utf8(bytes).map_err(|_| "Registro inválido".into())
}
