use serde_json::Value;

pub fn validate(name: &str, args: &Value) -> Result<(), String> {
    if name.trim().is_empty() || !args.is_object() {
        return Err("Chamada de ferramenta sem nome ou argumentos válidos.".into());
    }
    Ok(())
}

pub fn parse(name: &str, raw: &str) -> Result<Value, String> {
    let args: Value = serde_json::from_str(raw)
        .map_err(|_| "Argumentos incompletos. O lote de ferramentas não foi iniciado.")?;
    validate(name, &args)?;
    Ok(args)
}

#[test]
fn invalid_batch_cannot_run_a_valid_first_action() {
    let calls = [("first", "{}"), ("second", "{")];
    let batch = calls
        .iter()
        .map(|(n, raw)| parse(n, raw))
        .collect::<Result<Vec<_>, _>>();
    assert!(batch.is_err());
    for raw in ["", "null", "[]", "42"] {
        assert!(parse("tool", raw).is_err());
    }
    assert!(parse(" ", "{}").is_err());
    assert!(parse("tool", "{}").is_ok());
}
