# AURA Plugin Development Guide

Third-party developers can extend Project AURA across **productivity**, **browsers**, **developer tools**, **file management**, **calendars**, and **communication** without modifying AURA core.

## 1. Quick Start (`@aura-assistant/plugin-sdk`)

Use the zero-dependency Node ESM SDK in `packages/aura-plugin-sdk/index.mjs`:

```js
import { createAuraPlugin } from './packages/aura-plugin-sdk/index.mjs';

createAuraPlugin({
  name: 'my-plugin',
  version: '0.1.0',
  tools: [
    {
      name: 'hello',
      description: 'Greet the user by name.',
      inputSchema: {
        type: 'object',
        properties: { name: { type: 'string' } },
        required: ['name'],
      },
      handler: ({ name }) => ({ message: `Hello, ${name}!` }),
    },
  ],
});
```

## 2. Plugin Manifest (`aura-plugin.json`)

Every plugin ships an `aura-plugin.json` declaring its metadata, required permissions, entry command, and tool JSON Schemas. See:
- `examples/plugins/calendar-mcp-plugin/aura-plugin.json`
- `examples/plugins/devtools-file-plugin/aura-plugin.json`

Place plugin folders inside `<app_config_dir>/plugins/` for automatic discovery, or paste the manifest JSON into **AURA → MCP & Plugins → Plugins → Install Plugin Manifest**.

## 3. Security Model

- **Environment Scrubbing:** Local `stdio` subprocesses start with `env_clear()` and receive only minimal OS vars (`PATH`, `HOME`, `TMPDIR`, `LANG`) plus explicitly allowlisted variables. AURA API keys are never inherited.
- **Schema Validation:** Root schemas must be `type: "object"`, depth ≤ 12, size ≤ 64 KB. Runtime arguments are checked before invoking any tool.
- **Permission Gates:** Plugins cannot invoke tools until the user grants every declared `PluginPermission`.
- **Sensitive Tool Approvals:** Any write, delete, send, payment, shell, or calendar-write tool prompts for explicit one-time user approval.
- **Audit Logging:** All connects, tool calls, blocks, denials, and errors are recorded in the execution log.
