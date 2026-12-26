//! A newline finishes a transport frame, never a model turn.
use serde_json::Value;
#[derive(Default)]
pub struct Completion(bool);
impl Completion {
    pub fn gemini(&mut self, event: &Value) -> Result<(), String> {
        if !event["error"].is_null() || !event["promptFeedback"]["blockReason"].is_null() {
            return Err("Gemini recusou o pedido ou não conseguiu responder.".into());
        }
        match event["candidates"][0]["finishReason"].as_str() {
            None => (),
            Some("STOP") => self.0 = true,
            Some(_) => return Err("Resposta do Gemini interrompida pelo provedor.".into()),
        }
        Ok(())
    }
    pub fn responses(&mut self, event: &Value) -> Result<(), String> {
        match event["type"].as_str() {
            Some("response.completed")
                if matches!(
                    event["response"]["status"].as_str(),
                    None | Some("completed")
                ) =>
            {
                self.0 = true
            }
            Some(
                "response.completed"
                | "response.incomplete"
                | "response.cancelled"
                | "response.failed"
                | "error",
            ) => {
                return Err(
                    "O provedor não concluiu a resposta. Revise o pedido antes de repetir.".into(),
                )
            }
            _ => (),
        }
        Ok(())
    }
    pub fn local(&mut self, event: &Value) -> Result<(), String> {
        if !event["error"].is_null() {
            return Err("Falha na resposta do modelo local.".into());
        }
        match event["choices"][0]["finish_reason"].as_str() {
            None | Some("") => (),
            Some("stop" | "tool_calls") => self.0 = true,
            Some(_) => return Err("O modelo local interrompeu a resposta.".into()),
        }
        Ok(())
    }
    pub fn local_done(&mut self) {
        self.0 = true;
    }
    pub fn require(self) -> Result<(), String> {
        if self.0 {
            Ok(())
        } else {
            Err("Conexão encerrada antes da confirmação do modelo.".into())
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn clean_eof_without_completion_is_not_success() {
        let mut state = Completion::default();
        state
            .local(&json!({"choices":[{"delta":{"content":"Oi"}}]}))
            .unwrap();
        assert!(state.require().is_err());
    }
    #[test]
    fn interrupted_responses_never_dispatch_tools() {
        let mut state = Completion::default();
        assert!(state
            .local(&json!({"choices":[{"finish_reason":"length"}]}))
            .is_err());
        assert!(state
            .gemini(&json!({"promptFeedback":{"blockReason":"SAFETY"}}))
            .is_err());
        assert!(state
            .responses(&json!({"type":"response.incomplete"}))
            .is_err());
        assert!(state.require().is_err());
    }
    #[test]
    fn accepts_provider_markers() {
        let mut state = Completion::default();
        state
            .gemini(&json!({"candidates":[{"finishReason":"STOP"}]}))
            .unwrap();
        state.require().unwrap();
        let mut state = Completion::default();
        state
            .responses(&json!({"type":"response.completed"}))
            .unwrap();
        state.require().unwrap();
        let mut state = Completion::default();
        state
            .local(&json!({"choices":[{"finish_reason":"tool_calls"}]}))
            .unwrap();
        state.require().unwrap();
    }
}
