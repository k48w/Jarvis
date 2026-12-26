//! # Skills (`/comandos`) e Agendador de Rotinas Proativas — `routines.rs`
//!
//! Gerencia macros reutilizáveis acionadas por `/slug` no chat (`skills.json`)
//! e o loop em background que dispara rotinas agendadas (`routines.json`) em
//! horário diário fixo (`HH:MM`) ou por intervalo em minutos.

use crate::private_store::write as atomic_write;
use chrono::{DateTime, Local, Utc};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::fs;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Emitter};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillItem {
    pub id: String,
    pub slug: String,
    pub name: String,
    pub description: String,
    pub prompt: String,
    #[serde(default)]
    pub builtin: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunRecord {
    pub id: String,
    pub at: String,
    pub status: String,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoutineItem {
    #[serde(default)]
    pub history: Vec<RunRecord>,
    pub id: String,
    pub name: String,
    /// "interval" | "daily"
    pub schedule_kind: String,
    #[serde(default)]
    pub interval_minutes: Option<u32>,
    #[serde(default)]
    pub daily_hhmm: Option<String>,
    pub prompt: String,
    pub enabled: bool,
    #[serde(default)]
    pub last_run_at: Option<String>,
    #[serde(default)]
    pub occurrence: Option<String>,
    #[serde(default)]
    pub run_status: Option<String>,
    pub created_at: String,
}

impl RoutineItem {
    fn complete(&mut self, status: &str) {
        self.run_status = Some(status.into());
        if let Some(id) = self.occurrence.clone() {
            self.history.insert(
                0,
                RunRecord {
                    id,
                    at: Utc::now().to_rfc3339(),
                    status: status.into(),
                },
            );
            self.history.truncate(20);
        }
    }
}
fn skills_path(data_dir: &Path) -> PathBuf {
    data_dir.join("skills.json")
}

fn routines_path(data_dir: &Path) -> PathBuf {
    data_dir.join("routines.json")
}

fn default_skills() -> Vec<SkillItem> {
    let now = Utc::now().to_rfc3339();
    vec![
        SkillItem {
            id: "builtin-briefing".to_string(),
            slug: "briefing".to_string(),
            name: "Briefing do Dia".to_string(),
            description: "Hora local, saúde do PC e 3 principais notícias do dia.".to_string(),
            prompt: "Consulte a data/hora atual, o status do sistema e faça uma busca rápida (web_search) pelas 3 principais notícias de hoje no Brasil e no mundo. Indique fonte e data de cada resultado. Se não houver uma data confirmada, avise. Não preencha lacunas.".to_string(),
            builtin: true,
            created_at: now.clone(),
        },
        SkillItem {
            id: "builtin-saude-pc".to_string(),
            slug: "saude-pc".to_string(),
            name: "Diagnóstico do PC".to_string(),
            description: "Inspeciona CPU, RAM, discos e processos pesados.".to_string(),
            prompt: "Use get_system_status e me dê um diagnóstico rápido de CPU, RAM, disco, energia e os processos que mais consomem memória, destacando se algo merece atenção.".to_string(),
            builtin: true,
            created_at: now.clone(),
        },
        SkillItem {
            id: "builtin-foco".to_string(),
            slug: "foco".to_string(),
            name: "Modo Foco (Pomodoro)".to_string(),
            description: "Volume em 25% e timer de foco de 25 minutos.".to_string(),
            prompt: "Ajuste o volume do Windows para 25% usando set_volume, crie um timer de 1500 segundos chamado 'Sessão de Foco' usando set_timer e me deseje uma ótima sessão de forma breve.".to_string(),
            builtin: true,
            created_at: now.clone(),
        },
        SkillItem {
            id: "builtin-prazo".into(),
            slug: "prazo".into(), name: "Lembrete de prazo".into(),
            description: "Cria um lembrete nesta sessão para as próximas 24 horas.".into(),
            prompt: "Confirme o assunto e o horário local se ambíguos. Consulte a hora atual e list_timers para evitar duplicação. Use set_timer apenas para um prazo futuro em até 24 horas. Informe o horário exato e que o app deve permanecer aberto. Não confirme sem resultado.".into(),
            builtin: true, created_at: now.clone(),
        },
        SkillItem {
            id: "builtin-git-review".to_string(),
            slug: "git-review".to_string(),
            name: "Revisão Git do Projeto".to_string(),
            description: "Lê git_status + git_diff e sugere mensagem de commit.".to_string(),
            prompt: "Exija um projeto selecionado e autorizado. Use apenas git_status e git_diff na pasta do projeto atual, resuma objetivamente as alterações encontradas e sugira uma mensagem de commit clara no padrão Conventional Commits.".to_string(),
            builtin: true,
            created_at: now,
        },
    ]
}

pub fn normalize_slug(raw: &str) -> String {
    raw.trim()
        .trim_start_matches('/')
        .to_ascii_lowercase()
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '-'
            }
        })
        .collect::<String>()
        .trim_matches('-')
        .to_string()
}

pub fn list_skills(data_dir: &Path) -> Result<Vec<SkillItem>, String> {
    let path = skills_path(data_dir);
    if !path.exists() {
        let defaults = default_skills();
        let bytes = serde_json::to_vec_pretty(&defaults)
            .map_err(|e| format!("Falha ao serializar skills: {e}"))?;
        let _ = atomic_write(&path, &bytes);
        return Ok(defaults);
    }
    let raw = crate::private_store::read(&path).map_err(|e| format!("Falha ao ler skills: {e}"))?;
    let mut items: Vec<SkillItem> =
        serde_json::from_str(&raw).map_err(|_| "Arquivo de skills inválido. Dados preservados.")?;
    for skill in default_skills() {
        if let Some(existing) = items.iter_mut().find(|s| s.slug == skill.slug) {
            if existing.builtin && existing.id == skill.id {
                existing.prompt = skill.prompt;
            }
        } else {
            items.push(skill);
        }
    }
    Ok(items)
}

pub fn save_skill(
    data_dir: &Path,
    slug: &str,
    name: &str,
    description: &str,
    prompt: &str,
) -> Result<SkillItem, String> {
    let clean_slug = normalize_slug(slug);
    if clean_slug.is_empty() {
        return Err("Informe um comando/slug válido (ex: modo-jogo).".to_string());
    }
    let clean_prompt = prompt.trim();
    if clean_prompt.is_empty() {
        return Err("Informe o prompt/instrução da skill.".to_string());
    }
    let clean_name = if name.trim().is_empty() {
        clean_slug.clone()
    } else {
        name.trim().to_string()
    };

    let mut items = list_skills(data_dir)?;
    let now = Utc::now().to_rfc3339();
    if let Some(existing) = items.iter_mut().find(|s| s.slug == clean_slug) {
        existing.name = clean_name;
        existing.description = description.trim().to_string();
        existing.prompt = clean_prompt.to_string();
        let updated = existing.clone();
        let bytes = serde_json::to_vec_pretty(&items)
            .map_err(|e| format!("Falha ao serializar skills: {e}"))?;
        atomic_write(&skills_path(data_dir), &bytes)?;
        return Ok(updated);
    }

    let item = SkillItem {
        id: Uuid::new_v4().to_string(),
        slug: clean_slug,
        name: clean_name,
        description: description.trim().to_string(),
        prompt: clean_prompt.to_string(),
        builtin: false,
        created_at: now,
    };
    items.push(item.clone());
    let bytes = serde_json::to_vec_pretty(&items)
        .map_err(|e| format!("Falha ao serializar skills: {e}"))?;
    atomic_write(&skills_path(data_dir), &bytes)?;
    Ok(item)
}

pub fn delete_skill(data_dir: &Path, id_or_slug: &str) -> Result<bool, String> {
    let mut items = list_skills(data_dir)?;
    let target_slug = normalize_slug(id_or_slug);
    let before = items.len();
    items.retain(|s| s.id != id_or_slug && s.slug != target_slug);
    if items.len() == before {
        return Ok(false);
    }
    let bytes = serde_json::to_vec_pretty(&items)
        .map_err(|e| format!("Falha ao serializar skills: {e}"))?;
    atomic_write(&skills_path(data_dir), &bytes)?;
    Ok(true)
}

pub fn list_routines(data_dir: &Path) -> Result<Vec<RoutineItem>, String> {
    let path = routines_path(data_dir);
    if !path.exists() {
        return Ok(Vec::new());
    }
    let raw =
        crate::private_store::read(&path).map_err(|e| format!("Falha ao ler rotinas: {e}"))?;
    serde_json::from_str(&raw)
        .map_err(|_| "Dados locais inválidos. O arquivo foi preservado.".into())
}

// The contextual snapshot must distinguish unreadable or corrupt local
// storage from a genuine empty routine history. Leave the legacy list API
// unchanged for the existing editor and scheduler.
pub(crate) fn list_routines_for_context(data_dir: &Path) -> Result<Vec<RoutineItem>, String> {
    let path = routines_path(data_dir);
    if !path.try_exists().map_err(|e| e.to_string())? {
        return Ok(vec![]);
    }
    if fs::metadata(&path).map_err(|e| e.to_string())?.len() > 2 * 1024 * 1024 {
        return Err("Arquivo de rotinas muito grande.".into());
    }
    let raw = crate::private_store::read(&path)?;
    serde_json::from_str(&raw).map_err(|_| "Arquivo de rotinas inválido.".into())
}

fn persist_routines(data_dir: &Path, items: &[RoutineItem]) -> Result<(), String> {
    let bytes = serde_json::to_vec_pretty(items)
        .map_err(|e| format!("Falha ao serializar rotinas: {e}"))?;
    atomic_write(&routines_path(data_dir), &bytes)
}

pub fn create_routine(
    data_dir: &Path,
    name: &str,
    schedule_kind: &str,
    interval_minutes: Option<u32>,
    daily_hhmm: Option<&str>,
    prompt: &str,
) -> Result<RoutineItem, String> {
    let _guard = QUEUE.lock().map_err(|_| "Fila indisponível")?;
    let clean_name = name.trim();
    let clean_prompt = prompt.trim();
    if clean_name.is_empty() || clean_prompt.is_empty() {
        return Err("Informe nome e instrução para a rotina.".to_string());
    }
    let kind = match schedule_kind.trim().to_ascii_lowercase().as_str() {
        "daily" | "diaria" | "diária" => "daily",
        _ => "interval",
    };

    let (int_min, hhmm) = if kind == "daily" {
        let raw_time = daily_hhmm.unwrap_or("09:00").trim();
        let parts: Vec<&str> = raw_time.split(':').collect();
        if parts.len() != 2
            || parts[0].parse::<u32>().map(|h| h > 23).unwrap_or(true)
            || parts[1].parse::<u32>().map(|m| m > 59).unwrap_or(true)
        {
            return Err("Horário diário inválido. Use o formato HH:MM (ex: 09:00).".to_string());
        }
        let h: u32 = parts[0].parse().unwrap_or(9);
        let m: u32 = parts[1].parse().unwrap_or(0);
        (None, Some(format!("{h:02}:{m:02}")))
    } else {
        let mins = interval_minutes.unwrap_or(60).clamp(1, 1440);
        (Some(mins), None)
    };

    let mut items = list_routines(data_dir)?;
    let item = RoutineItem {
        history: Vec::new(),
        id: Uuid::new_v4().to_string(),
        name: clean_name.to_string(),
        schedule_kind: kind.to_string(),
        interval_minutes: int_min,
        daily_hhmm: hhmm,
        prompt: clean_prompt.to_string(),
        enabled: true,
        last_run_at: None,
        occurrence: None,
        run_status: None,
        created_at: Utc::now().to_rfc3339(),
    };
    items.push(item.clone());
    persist_routines(data_dir, &items)?;
    Ok(item)
}

pub fn toggle_routine(data_dir: &Path, id: &str, enabled: bool) -> Result<RoutineItem, String> {
    let _guard = QUEUE.lock().map_err(|_| "Fila indisponível")?;
    let mut items = list_routines(data_dir)?;
    let found = items
        .iter_mut()
        .find(|r| r.id == id)
        .ok_or_else(|| "Rotina não encontrada.".to_string())?;
    if enabled && (DateTime::parse_from_rfc3339(found.last_run_at.as_deref().unwrap_or(&found.created_at)).is_err()
        || (found.schedule_kind == "daily" && found.daily_hhmm.as_deref()
            .and_then(|s| chrono::NaiveTime::parse_from_str(s, "%H:%M").ok()).is_none())) {
        return Err("Data ou horário inválido. Recrie esta rotina.".into());
    }
    found.enabled = enabled;
    if !enabled && found.run_status.as_deref() == Some("queued") {
        found.complete("cancelled")
    }
    let updated = found.clone();
    persist_routines(data_dir, &items)?;
    Ok(updated)
}

pub fn delete_routine(data_dir: &Path, id: &str) -> Result<bool, String> {
    let _guard = QUEUE.lock().map_err(|_| "Fila indisponível")?;
    let mut items = list_routines(data_dir)?;
    let before = items.len();
    items.retain(|r| r.id != id);
    if items.len() == before {
        return Ok(false);
    }
    persist_routines(data_dir, &items)?;
    Ok(true)
}

// Serialize read/modify/write with UI actions. One outstanding run per routine.
// A queued run is redelivered until claimed. Never repeat an uncertain external action.
static QUEUE: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn scheduled_text(dir: &Path, prompt: &str) -> Result<String, String> {
    let Some(command) = prompt.strip_prefix('/') else { return Ok(prompt.to_owned()) };
    let mut words = command.split_whitespace();
    let slug = words.next().unwrap_or_default().to_lowercase();
    if let Some(skill) = list_skills(dir)?.into_iter().find(|s| s.slug == slug) {
        let extra = words.collect::<Vec<_>>().join(" ");
        return Ok(if extra.is_empty() { skill.prompt } else {
            format!("{}\n\nContexto adicional do usuário: {extra}", skill.prompt)
        });
    }
    Ok(prompt.to_owned())
}

pub fn claim(dir: &Path, key: &str, text: &str) -> Result<(), String> {
    let _guard = QUEUE.lock().map_err(|_| "Fila indisponível")?;
    let mut items = list_routines(dir)?;
    let r = items
        .iter_mut()
        .find(|r| {
            r.occurrence.as_deref() == Some(key)
                && r.enabled
                && r.run_status.as_deref() == Some("queued")
        })
        .ok_or("Rotina pausada, excluída ou já iniciada.")?;
    if text != scheduled_text(dir, &r.prompt)? {
        return Err("A instrução da rotina mudou. Atualize as skills antes de executar.".into());
    }
    r.run_status = Some("running".into());
    persist_routines(dir, &items)
}
pub fn finish(dir: &Path, key: &str, status: &str) -> Result<(), String> {
    let _guard = QUEUE.lock().map_err(|_| "Fila indisponível")?;
    let mut items = list_routines(dir)?;
    if let Some(r) = items.iter_mut().find(|r| {
        r.occurrence.as_deref() == Some(key) && r.run_status.as_deref() == Some("running")
    }) {
        r.complete(status);
        persist_routines(dir, &items)?;
    }
    Ok(())
}

fn tick(dir: &Path, now: DateTime<Local>, restart: bool) -> Result<Vec<RoutineItem>, String> {
    let _guard = QUEUE.lock().map_err(|_| "Fila indisponível")?;
    let mut items = list_routines(dir)?;
    let mut changed = false;
    for r in &mut items {
        if r.run_status.as_deref() == Some("running") {
            if restart {
                r.complete("interrupted");
                r.enabled = false;
                changed = true
            }
            continue;
        }
        if !r.enabled || r.run_status.as_deref() == Some("queued") {
            continue;
        }
        let Ok(previous) = DateTime::parse_from_rfc3339(
            r.last_run_at.as_deref().unwrap_or(&r.created_at),
        ) else {
            // Quarantine only the broken schedule. Never guess a due date.
            r.enabled = false;
            r.run_status = Some("interrupted".into());
            changed = true;
            continue;
        };
        let previous = previous.with_timezone(&Local);
        let due = if r.schedule_kind == "daily" {
            let Some(time) = r
                .daily_hhmm
                .as_ref()
                .and_then(|s| chrono::NaiveTime::parse_from_str(s, "%H:%M").ok())
            else {
                r.enabled = false;
                r.run_status = Some("interrupted".into());
                changed = true;
                continue;
            };
            let slot = now.date_naive().and_time(time);
            now.naive_local() >= slot
                && previous.naive_local() < slot
                && (r.last_run_at.is_none() || previous.date_naive() != now.date_naive())
        } else {
            (now - previous).num_minutes() >= i64::from(r.interval_minutes.unwrap_or(60).max(1))
        };
        if due {
            r.last_run_at = Some(now.with_timezone(&Utc).to_rfc3339());
            r.occurrence = Some(Uuid::new_v4().to_string());
            r.run_status = Some("queued".into());
            changed = true;
        }
    }
    if changed {
        persist_routines(dir, &items)?
    }
    Ok(items
        .into_iter()
        .filter(|r| r.enabled && r.run_status.as_deref() == Some("queued"))
        .collect())
}

pub fn start_routines_scheduler(app: AppHandle, data_dir: PathBuf) {
    tauri::async_runtime::spawn(async move {
        let mut timer = tokio::time::interval(std::time::Duration::from_secs(30));
        timer.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        let mut restart = true;
        loop {
            timer.tick().await;
            match tick(&data_dir, Local::now(), restart) {
                Ok(pending) => {
                    restart = false;
                    for r in pending {
                        let _=app.emit("jarvis:routine-trigger",json!({"id":r.id,"name":r.name,"prompt":r.prompt,"occurrence":r.occurrence}));
                    }
                }
                Err(_) => {
                    let _ = app.emit(
                        "jarvis:routine-error",
                        "Falha ao ler ou persistir a fila. Verifique as rotinas.",
                    );
                }
            }
        }
    });
}

#[test]
fn queued_runs_survive_busy_restart_and_pause() {
    let dir = std::env::temp_dir().join(Uuid::new_v4().to_string());
    let r = create_routine(&dir, "qa", "interval", Some(1), None, "teste").unwrap();
    let now = Local::now() + chrono::Duration::minutes(2);
    let key = tick(&dir, now, false).unwrap()[0]
        .occurrence
        .clone()
        .unwrap();
    assert_eq!(
        tick(&dir, now, true).unwrap()[0].occurrence.as_ref(),
        Some(&key)
    );
    assert!(claim(&dir, &key, "outra instrução").is_err());
    assert!(scheduled_text(&dir, "/briefing  semanal").unwrap().ends_with("usuário: semanal"));
    claim(&dir, &key, "teste").unwrap();
    assert!(claim(&dir, &key, "teste").is_err());
    assert!(tick(&dir, now, false).unwrap().is_empty());
    assert!(tick(&dir, now, true).unwrap().is_empty());
    assert_eq!(
        list_routines(&dir).unwrap()[0].run_status.as_deref(),
        Some("interrupted")
    );
    toggle_routine(&dir, &r.id, true).unwrap();
    let next = tick(&dir, now + chrono::Duration::minutes(2), false).unwrap()[0]
        .occurrence
        .clone()
        .unwrap();
    toggle_routine(&dir, &r.id, false).unwrap();
    assert!(claim(&dir, &next, "teste").is_err());
    let history = &list_routines(&dir).unwrap()[0].history;
    assert_eq!(history.len(), 2);
    assert_eq!(history[0].status, "cancelled");
    assert_eq!(history[1].id, key);
}
#[test]
fn malformed_date_does_not_stop_other_jobs() {
    let dir = std::env::temp_dir().join(Uuid::new_v4().to_string());
    let mut bad = create_routine(&dir, "a", "interval", Some(1), None, "a").unwrap();
    let good = create_routine(&dir, "b", "interval", Some(1), None, "b").unwrap();
    bad.created_at = "invalid".into();
    persist_routines(&dir, &[bad.clone(), good.clone()]).unwrap();
    let due = tick(&dir, Local::now() + chrono::Duration::minutes(2), true).unwrap();
    assert_eq!(due.len(), 1);
    assert_eq!(due[0].id, good.id);
    assert!(!list_routines(&dir).unwrap()[0].enabled);
    assert!(toggle_routine(&dir, &bad.id, true).is_err());
    let _ = fs::remove_dir_all(dir);
}

#[test]
fn daily_catches_up_once() {
    let dir = std::env::temp_dir().join(Uuid::new_v4().to_string());
    create_routine(&dir, "qa", "daily", None, Some("00:01"), "teste").unwrap();
    let now = Local::now() + chrono::Duration::days(1) + chrono::Duration::minutes(2);
    let now = now
        .date_naive()
        .and_hms_opt(12, 0, 0)
        .unwrap()
        .and_local_timezone(Local)
        .earliest()
        .unwrap();
    let key = tick(&dir, now, false).unwrap()[0]
        .occurrence
        .clone()
        .unwrap();
    claim(&dir, &key, "teste").unwrap();
    finish(&dir, &key, "done").unwrap();
    assert!(tick(&dir, now, false).unwrap().is_empty());
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn skills_and_routines_crud_works() {
        let dir = std::env::temp_dir().join(format!("jarvis-routines-test-{}", Uuid::new_v4()));
        let defaults = list_skills(&dir).unwrap();
        assert!(defaults.len() >= 4);

        let saved = save_skill(
            &dir,
            "/Modo Jogo!",
            "Modo Jogo",
            "Prepara PC",
            "Ajuste volume",
        )
        .unwrap();
        assert_eq!(saved.slug, "modo-jogo");
        assert!(delete_skill(&dir, "modo-jogo").unwrap());

        let r = create_routine(
            &dir,
            "Briefing",
            "daily",
            None,
            Some("09:30"),
            "Me dê o briefing",
        )
        .unwrap();
        assert_eq!(r.daily_hhmm.as_deref(), Some("09:30"));
        let toggled = toggle_routine(&dir, &r.id, false).unwrap();
        assert!(!toggled.enabled);
        assert!(delete_routine(&dir, &r.id).unwrap());

        let _ = fs::remove_dir_all(&dir);
    }
}
