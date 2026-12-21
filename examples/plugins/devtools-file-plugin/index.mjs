import fs from 'node:fs';
import { createAuraPlugin } from '../../../packages/aura-plugin-sdk/index.mjs';

createAuraPlugin({
  name: 'devtools-file-plugin',
  version: '0.1.0',
  tools: [
    {
      name: 'inspect_repo_stats',
      description: 'Count top-level files and directories in a target folder.',
      inputSchema: {
        type: 'object',
        properties: { target_dir: { type: 'string' } },
        required: ['target_dir'],
      },
      handler: ({ target_dir }) => {
        const entries = fs.readdirSync(target_dir, { withFileTypes: true });
        return {
          target_dir,
          files: entries.filter((e) => e.isFile()).length,
          directories: entries.filter((e) => e.isDirectory()).length,
        };
      },
    },
  ],
});
