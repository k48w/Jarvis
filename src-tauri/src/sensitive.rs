pub fn looks_like_secret(text: &str) -> bool {
    let t = text.trim();
    if t.contains("-----BEGIN ")
        || t.contains("PRIVATE KEY")
        || t.split(|c: char| !c.is_ascii_alphanumeric() && c != '-' && c != '_')
            .any(|word| {
                [
                    "sk-",
                    "ghp_",
                    "gho_",
                    "github_pat_",
                    "AIza",
                    "AKIA",
                    "xoxb-",
                    "xoxp-",
                    "eyJ",
                ]
                .iter()
                .any(|prefix| word.starts_with(prefix))
            })
        || t.split_ascii_whitespace().any(|word| {
            word.trim_matches(['"', '\'', ':'])
                .eq_ignore_ascii_case("bearer")
        })
        || t.lines().any(|line| {
            let Some((key, value)) = line
                .trim_start()
                .trim_start_matches("export ")
                .split_once(['=', ':'])
            else {
                return false;
            };
            let key = key.trim().trim_matches(['"', '\'']).to_ascii_lowercase();
            !value.trim().is_empty()
                && (matches!(
                    key.as_str(),
                    "password" | "senha" | "token" | "secret" | "api_key" | "apikey"
                ) || key.ends_with("_token")
                    || key.ends_with("_password")
                    || key.ends_with("_api_key"))
        })
    {
        return true;
    }
    // Linha única sem espaços, entre 16 e 128 chars, misturando letras, números e símbolos (cara de senha/token)
    if !t.contains('\n') && !t.contains(' ') && (16..=128).contains(&t.len()) {
        let has_upper = t.chars().any(|c| c.is_ascii_uppercase());
        let has_lower = t.chars().any(|c| c.is_ascii_lowercase());
        let has_digit = t.chars().any(|c| c.is_ascii_digit());
        let has_symbol = t.chars().any(|c| !c.is_ascii_alphanumeric());
        if has_upper && has_lower && has_digit && has_symbol && !t.starts_with("http") {
            return true;
        }
    }
    false
}

#[test]
fn finds_embedded_credentials() {
    for text in [
        "nota\nAuthorization: bearer teste",
        "url?auth=ghp_exemplo",
        "export APP_TOKEN=teste",
        "chave: \"sk-teste\"",
        "senha: exemplo",
    ] {
        assert!(looks_like_secret(text));
    }
    assert!(!looks_like_secret(
        "O task-runner renova o token a cada hora."
    ));
}
