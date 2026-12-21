import readline from 'node:readline';

/**
 * Validates runtime tool arguments against a JSON Schema subset (`type`, `required`, `properties`).
 * Returns an error message string when invalid, or `null` when valid.
 */
export function validateArguments(schema, args) {
  if (!schema || typeof schema !== 'object') return null;
  if (schema.type && schema.type !== 'object') {
    return "Root inputSchema 'type' must be 'object'.";
  }
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    return 'Tool arguments must be a JSON object.';
  }
  const required = Array.isArray(schema.required) ? schema.required : [];
  for (const field of required) {
    if (typeof field === 'string' && !(field in args)) {
      return `Missing required argument '${field}'.`;
    }
  }
  const props = schema.properties && typeof schema.properties === 'object' ? schema.properties : {};
  for (const [key, value] of Object.entries(args)) {
    const expected = props[key]?.type;
    if (!expected) continue;
    const valid =
      (expected === 'string' && typeof value === 'string') ||
      (expected === 'number' && typeof value === 'number') ||
      (expected === 'integer' && Number.isInteger(value)) ||
      (expected === 'boolean' && typeof value === 'boolean') ||
      (expected === 'array' && Array.isArray(value)) ||
      (expected === 'object' && value !== null && typeof value === 'object' && !Array.isArray(value));
    if (!valid) {
      return `Argument '${key}' must be of type '${expected}'.`;
    }
  }
  return null;
}

/**
 * Creates and starts a zero-dependency newline-delimited JSON-RPC 2.0 MCP
 * server over stdio compatible with AURA's `crates/aura-mcp` runtime.
 *
 * @param {object} config
 * @param {string} config.name - Plugin server name.
 * @param {string} config.version - Semver version string.
 * @param {Array<{name: string, description: string, inputSchema: object, handler: Function}>} config.tools
 */
export function createAuraPlugin({ name, version, tools }) {
  const toolMap = new Map();
  for (const tool of tools) {
    if (!tool.name || typeof tool.handler !== 'function') {
      throw new Error(`Invalid tool definition: ${tool.name}`);
    }
    toolMap.set(tool.name, tool);
  }

  const send = (payload) => {
    process.stdout.write(JSON.stringify(payload) + '\n');
  };

  const handleRequest = async (req) => {
    if (!req || req.jsonrpc !== '2.0') return;
    const hasId = Object.prototype.hasOwnProperty.call(req, 'id') && req.id !== null;

    if (req.method === 'notifications/initialized') {
      return;
    }

    if (req.method === 'initialize') {
      if (hasId) {
        send({
          jsonrpc: '2.0',
          id: req.id,
          result: {
            protocolVersion: '2024-11-05',
            serverInfo: { name, version },
            capabilities: { tools: {} },
          },
        });
      }
      return;
    }

    if (req.method === 'tools/list') {
      if (hasId) {
        send({
          jsonrpc: '2.0',
          id: req.id,
          result: {
            tools: tools.map(({ name: tName, description, inputSchema }) => ({
              name: tName,
              description,
              inputSchema: inputSchema ?? { type: 'object', properties: {} },
            })),
          },
        });
      }
      return;
    }

    if (req.method === 'tools/call') {
      const toolName = req.params?.name;
      const args = req.params?.arguments ?? {};
      const tool = toolMap.get(toolName);
      if (!tool) {
        if (hasId) {
          send({
            jsonrpc: '2.0',
            id: req.id,
            error: { code: -32601, message: `Unknown tool: ${toolName}` },
          });
        }
        return;
      }

      const argErr = validateArguments(tool.inputSchema, args);
      if (argErr) {
        if (hasId) {
          send({
            jsonrpc: '2.0',
            id: req.id,
            error: { code: -32602, message: argErr },
          });
        }
        return;
      }

      try {
        const result = await tool.handler(args);
        if (hasId) {
          send({
            jsonrpc: '2.0',
            id: req.id,
            result: {
              content: [
                {
                  type: 'text',
                  text: typeof result === 'string' ? result : JSON.stringify(result, null, 2),
                },
              ],
            },
          });
        }
      } catch (err) {
        if (hasId) {
          send({
            jsonrpc: '2.0',
            id: req.id,
            error: {
              code: -32000,
              message: err instanceof Error ? err.message : String(err),
            },
          });
        }
      }
      return;
    }

    if (hasId) {
      send({
        jsonrpc: '2.0',
        id: req.id,
        error: { code: -32601, message: `Unsupported method: ${req.method}` },
      });
    }
  };

  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const parsed = JSON.parse(trimmed);
      void handleRequest(parsed);
    } catch {
      send({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Invalid JSON received on stdio.' },
      });
    }
  });
}
