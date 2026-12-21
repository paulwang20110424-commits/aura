# Project AURA API Reference

Reference for AURA Desktop's Tauri 2 IPC commands, runtime events, Mobile Companion `wss://` protocol, and `@aura-assistant/plugin-sdk`.

---

## 1. Tauri IPC Commands

All commands are registered in `src-tauri/src/lib.rs` and wrapped by `auraIpc` in `src/lib/ipc.ts`.

### Shell, Window & Settings
| Command | Purpose |
| ------- | ------- |
| `get_settings`, `update_settings`, `reset_settings`, `get_settings_path` | Read, atomically save (`0600`), reset, or locate `settings.json` |
| `get_runtime_snapshot`, `set_assistant_mode` | Current platform info, window/orb state, shortcut statuses, assistant mode |
| `window_minimize`, `window_toggle_maximize`, `window_restore`, `window_close`, `show_main_window` | Native window lifecycle controls |
| `toggle_orb`, `set_orb_visible`, `set_orb_always_on_top` | Floating orb window controls |
| `update_shortcuts`, `set_launch_at_login`, `quit_application` | Global shortcut binding, autostart toggle, graceful shutdown |

### Model Hub (`aura-providers`)
| Command | Purpose |
| ------- | ------- |
| `list_providers_status`, `upsert_provider`, `delete_provider`, `clear_provider_api_key` | Manage providers with OS Keychain credential storage |
| `test_provider_connection`, `update_model_routing` | Test connectivity (SSRF-guarded) and map 7 model categories |
| `get_usage_summary`, `reset_usage_summary`, `run_assistant_prompt` | Token usage telemetry and routed assistant inference |

### Live Voice (`aura-audio`)
| Command | Purpose |
| ------- | ------- |
| `list_audio_devices`, `get_voice_snapshot` | Enumerate audio devices and read pipeline/latency state |
| `start_voice_session`, `stop_voice_session`, `set_voice_muted` | Session lifecycle and mute control |
| `interrupt_voice`, `push_to_talk_set`, `update_voice_preferences` | Generation-ID barge-in interruption, PTT, and VAD/voice prefs |

### Live Vision (`aura-vision`)
| Command | Purpose |
| ------- | ------- |
| `list_camera_devices`, `get_vision_snapshot` | Enumerate cameras and read capture state |
| `set_camera_active`, `report_camera_disconnected`, `submit_camera_frame` | Camera lifecycle & adaptive frame ingestion |
| `capture_screen_frame`, `stop_all_vision_capture`, `analyze_vision`, `update_vision_preferences` | Screen capture, emergency capture stop, VQA/OCR |

### Computer Control (`aura-automation`)
| Command | Purpose |
| ------- | ------- |
| `get_task_snapshot`, `get_desktop_environment_status` | Task execution state and OS permission diagnostics |
| `start_computer_task`, `pause_computer_task`, `resume_computer_task`, `cancel_computer_task` | Task execution lifecycle |
| `respond_task_approval`, `trigger_emergency_stop`, `reset_emergency_stop`, `update_automation_preferences` | Safety approval gate and global emergency stop |

### Mobile Companion (`aura-companion`)
| Command | Purpose |
| ------- | ------- |
| `get_companion_snapshot`, `start_companion_gateway`, `stop_companion_gateway` | Manage encrypted `wss://` LAN gateway |
| `create_companion_pairing_offer`, `disconnect_companion_device`, `revoke_companion_device` | QR pairing offers and device auth/revocation |
| `select_phone_camera`, `stop_phone_camera`, `update_companion_preferences` | Route mobile camera frames into `VisionEngine` |

### Autonomous Agents (`aura-agents`)
| Command | Purpose |
| ------- | ------- |
| `get_agent_control_center`, `submit_agent_task` | View task queues and launch multi-step plans |
| `interrupt_agent_task`, `voice_interrupt_agent`, `recover_agent_task`, `update_agent_preferences` | Real-time cancellation, voice steering, recovery |

### Persistent Memory (`aura-memory`)
| Command | Purpose |
| ------- | ------- |
| `get_memory_snapshot`, `search_memories`, `save_memory`, `update_memory`, `delete_memory` | Local SQLite WAL + FTS5 CRUD |
| `summarize_to_memory`, `retrieve_memory_context` | Summarization and relevance-ranked context retrieval |
| `export_memories_json`, `import_memories_json`, `update_memory_preferences` | Portable backup/restore with privacy guard filtering |

### Desktop Presence & Notifications (Phase 11)
| Command | Purpose |
| ------- | ------- |
| `set_global_mic_disabled` | Hardware kill switch: stops audio streams and blocks capture when `true` |
| `set_orb_layout` | Configure `OrbSize`, `OrbPositionPreset`, and custom `(x, y)` coordinates |
| `set_main_always_on_top`, `hide_assistant` | Pin Studio window above apps or hide Studio + Orb without quitting |
| `quick_screenshot_analysis` | Capture screen and post visual summary as a persistent notification |
| `list_notifications`, `dismiss_notification`, `clear_notifications` | Manage persistent task and system notifications |

### MCP & Plugins (`aura-mcp`)
| Command | Purpose |
| ------- | ------- |
| `get_mcp_ecosystem`, `upsert_mcp_server`, `delete_mcp_server` | Manage stdio and HTTP MCP server configs |
| `connect_mcp_server`, `disconnect_mcp_server`, `set_mcp_tool_enabled` | Connect, discover tools, toggle individual tools |
| `install_plugin_manifest`, `set_plugin_enabled`, `update_plugin_permissions` | Install `aura-plugin.json` manifests and manage permissions |
| `invoke_ecosystem_tool`, `respond_tool_approval`, `update_mcp_preferences` | Schema-validated execution, approval gate, and preferences |

---

## 2. Tauri Runtime Events (`aura://*`)

| Event Name | Payload Summary |
| ---------- | --------------- |
| `aura://settings-changed` | Updated `AuraSettings` object |
| `aura://runtime-changed` | `RuntimeSnapshot` (window, orb, shortcuts, autostart, platform) |
| `aura://navigate` | Target `NavSectionId` string (e.g. `"settings"`) |
| `aura://providers-changed` | Updated `ProviderRuntimeStatus[]` |
| `aura://inference-delta` | Streaming assistant text chunk with request ID |
| `aura://voice-state` | `VoiceSnapshot` (state, waveform, latency metrics) |
| `aura://vision-state` | `VisionSnapshot` (capture indicators, latest analysis) |
| `aura://task-state` | `TaskSnapshot` (phase, logs, approval prompt) |
| `aura://companion-state` | `CompanionSnapshot` (gateway status, QR offer, paired devices) |
| `aura://agents-state` | `AgentControlCenterSnapshot` |
| `aura://memory-changed` | `MemorySnapshot` |
| `aura://mcp-changed` | `McpEcosystemSnapshot` |
| `aura://notifications-changed` | `DesktopNotification[]` |

---

## 3. Mobile Companion Protocol (`wss://`)

Defined in `src/lib/companionProtocol.ts` and `crates/aura-companion/src/protocol.rs`.
- **Transport:** WebSocket over TLS (ECDSA P-256 certificate pinned via QR `cert_sha256`).
- **Pairing URI:** Encodes host, port, expiring pairing token, expiration timestamp, and certificate SHA-256 fingerprint.
- **Client → Server:** `pair_request`, `auth`, `camera_frame`, `voice_audio`, `lifecycle`, `heartbeat`.
- **Server → Client:** `pair_result`, `auth_result`, `bandwidth_hint`, `task_notification`, `error`.

---

## 4. Plugin SDK (`@aura-assistant/plugin-sdk`)

Location: [packages/aura-plugin-sdk/index.mjs](../packages/aura-plugin-sdk/index.mjs) | Types: [packages/aura-plugin-sdk/index.d.ts](../packages/aura-plugin-sdk/index.d.ts).

```js
import { createAuraPlugin } from '../../../packages/aura-plugin-sdk/index.mjs';

createAuraPlugin({
  name: 'my-plugin',
  version: '1.0.0',
  tools: [
    {
      name: 'hello',
      description: 'Greet the user.',
      inputSchema: {
        type: 'object',
        properties: { name: { type: 'string' } },
        required: ['name'],
      },
      handler: async ({ name }) => ({ message: `Hello, ${name}` }),
    },
  ],
}).start();
```

Supports JSON-RPC 2.0 `initialize`, `notifications/initialized`, `tools/list`, and `tools/call` with built-in `validateArguments()` returning `-32602` on missing or mistyped arguments. See [PLUGIN_DEVELOPMENT.md](PLUGIN_DEVELOPMENT.md).
