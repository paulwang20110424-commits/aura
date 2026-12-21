import { describe, expect, it, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MainApp } from '@/windows/MainApp';
import { auraIpc } from '@/lib/ipc';
import {
  normalizeProviderBaseUrlClient,
  validateCustomHeadersClient,
  validateProviderEndpointUrl,
  validateWebsiteUrlClient,
} from '@/features/providers/providerPresets';

describe('AURA Phase 2 Model Hub', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('blocks SSRF metadata hosts, file schemes, remote HTTP, and forbidden headers', () => {
    expect(validateProviderEndpointUrl('file:///etc/passwd', false)).toMatch(/scheme/i);
    expect(
      validateProviderEndpointUrl('http://169.254.169.254/latest/meta-data', true),
    ).toMatch(/metadata|blocked/i);
    expect(
      validateProviderEndpointUrl('https://metadata.google.internal/computeMetadata/v1', true),
    ).toMatch(/metadata|blocked/i);
    expect(
      validateProviderEndpointUrl('http://api.example.com/v1', false),
    ).toMatch(/https/i);
    expect(
      validateProviderEndpointUrl('http://192.168.1.25:11434', false),
    ).toMatch(/private lan/i);
    expect(
      validateProviderEndpointUrl('http://192.168.1.25:11434', true),
    ).toBeNull();
    expect(
      validateProviderEndpointUrl('http://127.0.0.1:11434', false),
    ).toBeNull();
    expect(
      validateCustomHeadersClient([{ name: 'Authorization', value: 'Bearer raw' }]),
    ).toMatch(/forbidden/i);
    expect(
      validateCustomHeadersClient([{ name: 'X-Tenant', value: 'ok\r\nBad: 1' }]),
    ).toMatch(/newline/i);
    expect(
      validateCustomHeadersClient([{ name: 'HTTP-Referer', value: 'https://aura.local' }]),
    ).toBeNull();
  });

  it('adds, edits, tests, and deletes a provider without exposing API keys in localStorage or DOM', async () => {
    const user = userEvent.setup();
    render(<MainApp />);

    const sidebar = await screen.findByRole('complementary', { name: /primary navigation/i });
    await user.click(within(sidebar).getByRole('button', { name: /^Model Providers/ }));

    expect(await screen.findByRole('heading', { level: 2, name: 'Model Hub' })).toBeInTheDocument();

    // Open Add Provider dialog
    await user.click(screen.getByRole('button', { name: /^Add Provider$/i }));
    const dialog = screen.getByRole('dialog');

    await user.type(within(dialog).getByLabelText(/Display name/i), 'OpenRouter Work');
    const urlInput = within(dialog).getByLabelText(/API base URL/i);
    await user.clear(urlInput);
    await user.type(urlInput, 'https://openrouter.ai/api/v1');
    const modelInput = within(dialog).getByLabelText(/Default model identifier/i);
    await user.clear(modelInput);
    await user.type(modelInput, 'openai/gpt-4.1');

    const secret = 'sk-or-super-secret-value-9876';
    await user.type(within(dialog).getByLabelText(/^API Key \(/i), secret);

    // Add custom header
    await user.click(within(dialog).getByRole('button', { name: /Add Header/i }));
    await user.type(within(dialog).getByLabelText('Custom header name 1'), 'HTTP-Referer');
    await user.type(within(dialog).getByLabelText('Custom header value 1'), 'https://aura.local');

    await user.click(within(dialog).getByRole('button', { name: /^Add Provider$/i }));

    await waitFor(() => {
      expect(screen.getByText('OpenRouter Work')).toBeInTheDocument();
    });

    // Secret must NEVER appear in localStorage or rendered DOM (only masked tail)
    expect(window.localStorage.getItem('aura.preview.settings.v2') ?? '').not.toContain(secret);
    expect(document.body.textContent ?? '').not.toContain(secret);
    expect(screen.getByText(/••••9876/)).toBeInTheDocument();

    // Edit provider name
    await user.click(screen.getByRole('button', { name: 'Edit OpenRouter Work' }));
    const editDialog = screen.getByRole('dialog');
    const nameEdit = within(editDialog).getByLabelText(/Display name/i);
    await user.clear(nameEdit);
    await user.type(nameEdit, 'OpenRouter Team');
    await user.click(within(editDialog).getByRole('button', { name: /Save Provider/i }));

    await waitFor(() => {
      expect(screen.getByText('OpenRouter Team')).toBeInTheDocument();
    });

    // Delete provider
    await user.click(screen.getByRole('button', { name: 'Delete OpenRouter Team' }));
    const confirmDialog = screen.getByRole('dialog');
    await user.click(within(confirmDialog).getByRole('button', { name: /^Delete Provider$/i }));

    await waitFor(() => {
      expect(screen.queryByText('OpenRouter Team')).not.toBeInTheDocument();
    });
  }, 30000);

  it('flags capability mismatches across the 7 model routing categories', async () => {
    const user = userEvent.setup();
    render(<MainApp />);

    const sidebar = await screen.findByRole('complementary', { name: /primary navigation/i });
    await user.click(within(sidebar).getByRole('button', { name: /^Model Providers/ }));

    await user.click(await screen.findByRole('tab', { name: /Model Routing/i }));

    // All 7 categories must render
    for (const label of [
      'General Text',
      'Reasoning',
      'Vision',
      'Real-Time Audio',
      'Speech-to-Text',
      'Text-to-Speech',
      'Embeddings',
    ]) {
      expect(screen.getByRole('heading', { name: label })).toBeInTheDocument();
    }

    // Assigning conservative Custom OpenAI-Compatible to Vision triggers warning
    await user.selectOptions(screen.getByLabelText('Vision provider'), 'custom-openai');
    await waitFor(() => {
      expect(screen.getByText(/Capability not declared/i)).toBeInTheDocument();
    });
  });

  it('keeps test connection and assistant inference honest in preview harness', async () => {
    const testResult = await auraIpc.testProviderConnection('ollama-local');
    expect(testResult.ok).toBe(false);
    expect(testResult.message).toMatch(/unavailable|preview/i);

    await expect(
      auraIpc.runAssistantPrompt({
        request_id: 'r1',
        category: 'general_text',
        messages: [{ role: 'user', content: 'hi' }],
      }),
    ).rejects.toThrow(/Tauri 2 Rust backend/i);
  });

  it('validates official website URLs, normalizes pasted API URLs, and supports Quick Presets with auto-connect', async () => {
    expect(validateWebsiteUrlClient('https://platform.deepseek.com')).toBeNull();
    expect(validateWebsiteUrlClient('')).toBeNull();
    expect(validateWebsiteUrlClient('javascript:alert(1)')).toMatch(/https/i);
    expect(validateWebsiteUrlClient('file:///etc/passwd')).toMatch(/https/i);
    expect(validateWebsiteUrlClient('https://user:pass@example.com')).toMatch(/credentials/i);

    expect(
      normalizeProviderBaseUrlClient(
        ' https://api.deepseek.com/v1/chat/completions/ ',
        'openai_compatible',
      ),
    ).toBe('https://api.deepseek.com/v1');
    expect(
      normalizeProviderBaseUrlClient('https://api.openai.com/v1/models', 'openai'),
    ).toBe('https://api.openai.com/v1');
    expect(
      normalizeProviderBaseUrlClient(
        'https://example.com/custom/chat/completions/',
        'custom_http',
      ),
    ).toBe('https://example.com/custom/chat/completions');

    const user = userEvent.setup();
    render(<MainApp />);

    const sidebar = await screen.findByRole('complementary', { name: /primary navigation/i });
    await user.click(within(sidebar).getByRole('button', { name: /^Model Providers/ }));

    expect(await screen.findByRole('heading', { level: 2, name: 'Model Hub' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Add Provider$/i }));
    const dialog = screen.getByRole('dialog');

    // One-click Quick Preset fills website, API base URL, and model
    await user.click(within(dialog).getByRole('button', { name: 'DeepSeek' }));
    expect(within(dialog).getByLabelText(/Official website URL/i)).toHaveValue(
      'https://platform.deepseek.com',
    );
    expect(within(dialog).getByLabelText(/API base URL/i)).toHaveValue(
      'https://api.deepseek.com/v1',
    );
    expect(within(dialog).getByLabelText(/Default model identifier/i)).toHaveValue(
      'deepseek-chat',
    );

    // Override with pasted /chat/completions suffix + custom website URL + API Key
    const websiteInput = within(dialog).getByLabelText(/Official website URL/i);
    await user.clear(websiteInput);
    await user.type(websiteInput, 'https://platform.deepseek.com/api_keys');
    const urlInput = within(dialog).getByLabelText(/API base URL/i);
    await user.clear(urlInput);
    await user.type(urlInput, 'https://api.deepseek.com/v1/chat/completions');
    const secret = 'sk-ds-auto-connect-secret-4321';
    await user.type(within(dialog).getByLabelText(/^API Key \(/i), secret);

    await user.click(within(dialog).getByRole('button', { name: /^Add Provider$/i }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 3, name: 'DeepSeek' })).toBeInTheDocument();
    });

    // Website link button renders on card, base URL normalized, key never leaked
    expect(screen.getByRole('button', { name: 'Open DeepSeek website' })).toBeInTheDocument();
    expect(screen.getByText('https://api.deepseek.com/v1')).toBeInTheDocument();
    expect(window.localStorage.getItem('aura.preview.settings.v10') ?? '').not.toContain(secret);
    expect(document.body.textContent ?? '').not.toContain(secret);
  }, 30000);
});
