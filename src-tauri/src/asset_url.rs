use url::Url;
const ALLOWED_DOWNLOAD_HOSTS: &[&str] = &[
    "github.com",
    "objects.githubusercontent.com",
    "release-assets.githubusercontent.com",
];

/// Garante que o download do instalador só ocorra a partir do repositório oficial no GitHub via HTTPS.
pub fn validate_release_asset_url(raw_url: &str) -> Result<Url, String> {
    let parsed =
        Url::parse(raw_url.trim()).map_err(|e| format!("URL de atualização inválida: {e}"))?;
    if parsed.scheme() != "https" {
        return Err("O download de atualização exige HTTPS.".to_string());
    }
    if parsed.port().is_some()
        || !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.fragment().is_some()
        || raw_url.chars().any(|c| c.is_control() || c == '\\')
    {
        return Err("Origem de atualização inválida.".into());
    }
    let host = parsed
        .host_str()
        .ok_or_else(|| "URL de atualização sem host válido.".to_string())?
        .to_ascii_lowercase();
    if !ALLOWED_DOWNLOAD_HOSTS.contains(&host.as_str()) {
        return Err(format!(
            "Host '{}' não autorizado para download de atualização.",
            host
        ));
    }
    if host == "github.com" && !parsed.path().starts_with("/k48w/Jarvis/releases/download/") {
        return Err(
            "O instalador deve pertencer exclusivamente a github.com/k48w/Jarvis/releases."
                .to_string(),
        );
    }
    if host != "github.com"
        && !parsed
            .path()
            .starts_with("/github-production-release-asset-")
    {
        return Err("Redirecionamento fora da área de instaladores.".into());
    }
    Ok(parsed)
}

#[test]
fn refuses_ambiguous_redirects() {
    for origin in [
        "github.com:8443",
        "test@github.com",
        "user:pass@github.com",
        "github.com.example",
    ] {
        assert!(validate_release_asset_url(&format!(
            "https://{origin}/k48w/Jarvis/releases/download/v1/app.exe"
        ))
        .is_err());
    }
    assert!(validate_release_asset_url(
        "https://github.com/k48w/Jarvis/releases/download/v1/app.exe#anchor"
    )
    .is_err());
    assert!(validate_release_asset_url("https://objects.githubusercontent.com/unrelated").is_err());
    assert!(validate_release_asset_url("https://release-assets.githubusercontent.com/github-production-release-asset-2e65be/1/test?sig=fixture").is_ok());
    assert!(validate_release_asset_url(
        "https://github.com/k48w/Jarvis/releases/download/v1/app.exe"
    )
    .is_ok());
}
