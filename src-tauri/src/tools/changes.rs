//! Persist the full preimage before replacing a file. The UI only owns an opaque id.
use crate::private_store;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
};
use uuid::Uuid;
static SERIAL: Mutex<()> = Mutex::new(());
const LIMIT: u64 = 16 * 1024 * 1024;
#[derive(Serialize, Deserialize)]
struct Backup {
    path: PathBuf,
    original: Option<String>,
    before: String,
    after: String,
}
pub struct Change {
    pub id: String,
    pub path: PathBuf,
    pub original: Option<String>,
    pub updated: String,
}
fn hash(text: &str) -> String {
    format!("{:x}", Sha256::digest(text.as_bytes()))
}
fn current(path: &Path) -> Result<Option<String>, String> {
    match fs::symlink_metadata(path) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Ok(m) if m.is_file() && m.len() <= LIMIT && !m.permissions().readonly() => {
            fs::read_to_string(path)
                .map(Some)
                .map_err(|_| "Edição exige texto UTF-8 legível.".into())
        }
        _ => Err("Arquivo protegido, inválido ou maior que 16 MiB.".into()),
    }
}
fn record(dir: &Path, id: &str) -> Result<PathBuf, String> {
    let key = Uuid::parse_str(id).map_err(|_| "Identificador inválido")?;
    Ok(dir.join("undo").join(format!("{key}.snapshot")))
}
pub fn apply(
    dir: &Path,
    path: PathBuf,
    transform: impl FnOnce(Option<&str>) -> Result<String, String>,
) -> Result<Change, String> {
    let _lock = SERIAL.lock().map_err(|_| "Edição indisponível")?;
    super::files::check_path(&path)?;
    let original = current(&path)?;
    let updated = transform(original.as_deref())?;
    if updated.len() as u64 > LIMIT {
        return Err("Resultado maior que 16 MiB.".into());
    }
    let id = Uuid::new_v4().to_string();
    let backup = Backup {
        before: hash(original.as_deref().unwrap_or("")),
        after: hash(&updated),
        path: path.clone(),
        original,
    };
    let key = record(dir, &id)?;
    private_store::write(
        &key,
        &serde_json::to_vec(&backup).map_err(|e| e.to_string())?,
    )?;
    let stored = load(&key)?;
    if stored.before != backup.before
        || stored.after != backup.after
        || stored.path != path
        || stored.original != backup.original
    {
        return Err("Cópia não confirmada.".into());
    }
    super::files::check_path(&path)?;
    if current(&path)? != backup.original {
        return Err("Arquivo alterado por outro processo.".into());
    }
    private_store::atomic(&path, updated.as_bytes())?;
    Ok(Change {
        id,
        path,
        original: backup.original,
        updated,
    })
}
fn load(key: &Path) -> Result<Backup, String> {
    let b: Backup =
        serde_json::from_str(&private_store::read(key)?).map_err(|_| "Cópia ilegível")?;
    if hash(b.original.as_deref().unwrap_or("")) != b.before {
        return Err("Cópia danificada.".into());
    }
    Ok(b)
}
pub fn restore(dir: &Path, id: &str) -> Result<String, String> {
    let _lock = SERIAL.lock().map_err(|_| "Restauração indisponível")?;
    let key = record(dir, id)?;
    let b = load(&key)?;
    super::files::check_path(&b.path)?;
    let now = current(&b.path)?.ok_or("Arquivo movido ou ausente.")?;
    if hash(&now) != b.after {
        return Err("O arquivo mudou. Revise a versão atual antes de restaurar.".into());
    }
    if let Some(text) = b.original {
        private_store::atomic(&b.path, text.as_bytes())?
    } else {
        // Move the newly created file aside first, preserving it on any conflict.
        let aside = b.path.with_file_name(format!(".jarvis-{id}.undo"));
        if aside.exists() {
            return Err("Já existe uma cópia local.".into());
        }
        fs::rename(&b.path, &aside).map_err(|e| e.to_string())?;
        if current(&aside)?.as_deref() != Some(&now) {
            return Err(format!(
                "Conflito. Arquivo preservado em {}",
                aside.display()
            ));
        }
        fs::remove_file(aside).map_err(|e| e.to_string())?;
    }
    let _ = fs::remove_file(key);
    Ok("Alteração desfeita.".into())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn exact_restore() {
        let d = std::env::temp_dir().join(Uuid::new_v4().to_string());
        fs::create_dir_all(&d).unwrap();
        let p = d.join("a.txt");
        for n in [0, 159999, 160000, 160001, 300000] {
            let plain = "a".repeat(n);
            fs::write(&p, &plain).unwrap();
            let change = apply(&d, p.clone(), |_| Ok("novo".into())).unwrap();
            restore(&d, &change.id).unwrap();
            assert_eq!(fs::read(&p).unwrap(), plain.as_bytes());
            let old = format!("\u{feff}{}\r\nFIM", "ç".repeat(n));
            fs::write(&p, &old).unwrap();
            let c = apply(&d, p.clone(), |_| Ok("novo".into())).unwrap();
            restore(&d, &c.id).unwrap();
            assert_eq!(fs::read(&p).unwrap(), old.as_bytes());
            assert!(restore(&d, &c.id).is_err());
        }
    }
    #[test]
    fn unavailable_backup_aborts_before_write() {
        let d = std::env::temp_dir().join(Uuid::new_v4().to_string());
        fs::create_dir_all(&d).unwrap();
        let p = d.join("file.txt");
        fs::write(&p, "original").unwrap();
        assert!(apply(&p, p.clone(), |_| Ok("novo".into())).is_err());
        assert_eq!(fs::read_to_string(p).unwrap(), "original");
    }
    #[test]
    fn invalid_input_leaves_data_untouched() {
        let dir = std::env::temp_dir().join(Uuid::new_v4().to_string());
        fs::create_dir_all(&dir).unwrap();
        let file = dir.join("binary.txt");
        fs::write(&file, [255, 254]).unwrap();
        assert!(apply(&dir, file.clone(), |_| Ok("replacement".into())).is_err());
        assert_eq!(fs::read(file).unwrap(), [255, 254]);
    }
    #[test]
    fn conflict_and_corruption() {
        let d = std::env::temp_dir().join(Uuid::new_v4().to_string());
        let p = d.join("a.txt");
        let c = apply(&d, p.clone(), |_| Ok("novo".into())).unwrap();
        fs::write(&p, "externo").unwrap();
        assert!(restore(&d, &c.id).is_err());
        assert_eq!(fs::read_to_string(&p).unwrap(), "externo");
        fs::write(&p, "novo").unwrap();
        fs::write(record(&d, &c.id).unwrap(), "!").unwrap();
        assert!(restore(&d, &c.id).is_err());
        assert!(p.exists());
        assert!(restore(&d, "../x").is_err());
    }
}
