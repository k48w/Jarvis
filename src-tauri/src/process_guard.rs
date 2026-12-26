//! Bound the lifetime of spawned tools to their owner. This is not a sandbox.
use tokio::process::{Child, Command};
pub fn prepare(cmd: &mut Command) {
    cmd.env_clear().kill_on_drop(true);
    for key in [
        "PATH",
        "SystemRoot",
        "WINDIR",
        "TEMP",
        "TMP",
        "LANG",
        "PATHEXT",
        "USERPROFILE",
        "LOCALAPPDATA",
        "APPDATA",
        "ProgramFiles",
        "ComSpec",
        "PSModulePath",
    ] {
        if let Some(v) = std::env::var_os(key) {
            cmd.env(key, v);
        }
    }
}

#[cfg(windows)]
pub fn attach(child: &Child) -> Result<std::os::windows::io::OwnedHandle, String> {
    use std::os::windows::io::FromRawHandle;
    use windows::Win32::{Foundation::HANDLE, System::JobObjects::*};
    let handle = child.raw_handle().ok_or("Processo indisponível")?;
    // The owned job handle is unique. The process handle is borrowed from child.
    unsafe {
        let job = CreateJobObjectW(None, None).map_err(|e| e.to_string())?;
        let owner = std::os::windows::io::OwnedHandle::from_raw_handle(job.0);
        let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        limits.BasicLimitInformation.LimitFlags =
            JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_ACTIVE_PROCESS;
        limits.BasicLimitInformation.ActiveProcessLimit = 32;
        SetInformationJobObject(
            job,
            JobObjectExtendedLimitInformation,
            std::ptr::from_ref(&limits).cast(),
            std::mem::size_of_val(&limits) as u32,
        )
        .map_err(|e| e.to_string())?;
        AssignProcessToJobObject(job, HANDLE(handle)).map_err(|e| e.to_string())?;
        Ok(owner)
    }
}
#[cfg(not(windows))]
pub fn attach(_: &Child) -> Result<Box<()>, String> {
    Ok(Box::new(()))
}
