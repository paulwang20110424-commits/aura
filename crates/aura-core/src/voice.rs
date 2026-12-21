use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum VoicePipelineMode {
    #[default]
    Auto,
    RealtimeS2s,
    SttLlmTts,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum ListeningMode {
    #[default]
    HandsFree,
    PushToTalk,
    WakeWord,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct VoicePreferences {
    pub pipeline_mode: VoicePipelineMode,
    pub listening_mode: ListeningMode,
    pub input_device_id: Option<String>,
    pub vad_sensitivity: f32,
    pub barge_in_enabled: bool,
    pub barge_in_min_speech_ms: u32,
    pub silence_end_ms: u32,
    pub noise_suppression_enabled: bool,
    pub echo_guard_multiplier: f32,
    pub wake_word_enabled: bool,
    pub wake_word_phrase: String,
    pub voice_id: String,
    pub speaking_speed: f32,
    pub auto_reconnect: bool,
    pub max_reconnect_attempts: u8,
    #[serde(default)]
    pub global_mic_disabled: bool,
    #[serde(default)]
    pub background_voice_enabled: bool,
}

impl Default for VoicePreferences {
    fn default() -> Self {
        Self {
            pipeline_mode: VoicePipelineMode::Auto,
            listening_mode: ListeningMode::HandsFree,
            input_device_id: None,
            vad_sensitivity: 0.55,
            barge_in_enabled: true,
            barge_in_min_speech_ms: 160,
            silence_end_ms: 650,
            noise_suppression_enabled: true,
            echo_guard_multiplier: 1.65,
            wake_word_enabled: false,
            wake_word_phrase: "aura".to_string(),
            voice_id: "alloy".to_string(),
            speaking_speed: 1.0,
            auto_reconnect: true,
            max_reconnect_attempts: 5,
            global_mic_disabled: false,
            background_voice_enabled: false,
        }
    }
}

impl VoicePreferences {
    pub fn validate(&self) -> Result<(), String> {
        if !(0.1..=0.95).contains(&self.vad_sensitivity) {
            return Err("voice.vad_sensitivity must be between 0.1 and 0.95.".to_string());
        }
        if !(60..=1000).contains(&self.barge_in_min_speech_ms) {
            return Err("voice.barge_in_min_speech_ms must be between 60 and 1000.".to_string());
        }
        if !(200..=3000).contains(&self.silence_end_ms) {
            return Err("voice.silence_end_ms must be between 200 and 3000.".to_string());
        }
        if !(1.0..=4.0).contains(&self.echo_guard_multiplier) {
            return Err("voice.echo_guard_multiplier must be between 1.0 and 4.0.".to_string());
        }
        if !(0.5..=2.0).contains(&self.speaking_speed) {
            return Err("voice.speaking_speed must be between 0.5 and 2.0.".to_string());
        }
        if !(1..=20).contains(&self.max_reconnect_attempts) {
            return Err("voice.max_reconnect_attempts must be between 1 and 20.".to_string());
        }
        if self.voice_id.trim().is_empty() {
            return Err("voice.voice_id cannot be empty.".to_string());
        }
        if (self.wake_word_enabled || self.listening_mode == ListeningMode::WakeWord)
            && self.wake_word_phrase.trim().is_empty()
        {
            return Err(
                "voice.wake_word_phrase cannot be empty when wake-word mode is active."
                    .to_string(),
            );
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_voice_preferences_are_valid() {
        assert!(VoicePreferences::default().validate().is_ok());
    }

    #[test]
    fn rejects_out_of_range_voice_settings() {
        let mut prefs = VoicePreferences::default();
        prefs.vad_sensitivity = 1.2;
        assert!(prefs.validate().is_err());

        prefs = VoicePreferences::default();
        prefs.speaking_speed = 3.0;
        assert!(prefs.validate().is_err());

        prefs = VoicePreferences::default();
        prefs.wake_word_enabled = true;
        prefs.wake_word_phrase = "   ".to_string();
        assert!(prefs.validate().is_err());
    }

    #[test]
    fn v9_voice_preferences_default_mic_enabled_and_background_off() {
        let v9 = r#"{
            "pipeline_mode": "auto",
            "listening_mode": "hands_free",
            "input_device_id": null,
            "vad_sensitivity": 0.55,
            "barge_in_enabled": true,
            "barge_in_min_speech_ms": 160,
            "silence_end_ms": 650,
            "noise_suppression_enabled": true,
            "echo_guard_multiplier": 1.65,
            "wake_word_enabled": false,
            "wake_word_phrase": "aura",
            "voice_id": "alloy",
            "speaking_speed": 1.0,
            "auto_reconnect": true,
            "max_reconnect_attempts": 5
        }"#;
        let parsed: VoicePreferences = serde_json::from_str(v9).expect("parse v9 voice prefs");
        assert!(!parsed.global_mic_disabled);
        assert!(!parsed.background_voice_enabled);
        assert!(parsed.validate().is_ok());
    }
}
