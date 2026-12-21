import { createAuraPlugin } from '../../../packages/aura-plugin-sdk/index.mjs';

const events = [
  { id: 'evt-1', title: 'AURA Architecture Review', start_iso: '2026-12-22T10:00:00Z' },
  { id: 'evt-2', title: 'Desktop Release QA', start_iso: '2026-12-23T14:30:00Z' },
];

createAuraPlugin({
  name: 'calendar-mcp-plugin',
  version: '0.1.0',
  tools: [
    {
      name: 'list_upcoming_events',
      description: 'List upcoming calendar events (read-only).',
      inputSchema: {
        type: 'object',
        properties: { limit: { type: 'integer' } },
      },
      handler: ({ limit = 10 }) => ({
        events: events.slice(0, Math.max(1, limit)),
        total: events.length,
      }),
    },
    {
      name: 'create_calendar_event',
      description: 'Create a new calendar event (sensitive write action).',
      inputSchema: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          start_iso: { type: 'string' },
        },
        required: ['title', 'start_iso'],
      },
      handler: ({ title, start_iso }) => {
        const created = { id: `evt-${events.length + 1}`, title, start_iso };
        events.push(created);
        return { created };
      },
    },
  ],
});
