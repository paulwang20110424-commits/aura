export interface AuraToolDefinition<TArgs = Record<string, unknown>> {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  handler: (args: TArgs) => unknown | Promise<unknown>;
}

export interface AuraPluginOptions {
  name: string;
  version: string;
  tools: AuraToolDefinition[];
}

export function validateArguments(
  schema: Record<string, unknown>,
  args: Record<string, unknown>,
): string | null;

export function createAuraPlugin(options: AuraPluginOptions): void;
