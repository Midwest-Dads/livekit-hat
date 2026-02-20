import { describe, expect, it, vi } from 'vitest';
import {
  TTS_REQUEST_TOPIC,
  type TtsStatusMessage,
  handleTtsRequestMessage,
  parseTtsRequestPayload,
} from './data-channel-tts';

const encoder = new TextEncoder();

describe('parseTtsRequestPayload', () => {
  it('parses a valid payload', () => {
    const parsed = parseTtsRequestPayload(
      encoder.encode(JSON.stringify({ requestId: 'abc', text: 'hello world', interrupt: true })),
    );

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      return;
    }

    expect(parsed.request).toEqual({ requestId: 'abc', text: 'hello world', interrupt: true });
  });

  it('fails for invalid JSON', () => {
    const parsed = parseTtsRequestPayload(encoder.encode('{'));
    expect(parsed).toEqual({ ok: false, error: 'Invalid JSON payload.' });
  });
});

describe('handleTtsRequestMessage', () => {
  it('publishes queued, started, and completed for a valid request', async () => {
    const statuses: TtsStatusMessage[] = [];

    const handled = await handleTtsRequestMessage({
      topic: TTS_REQUEST_TOPIC,
      payload: encoder.encode(JSON.stringify({ requestId: 'req-1', text: 'hello' })),
      interrupt: vi.fn(async () => undefined),
      say: vi.fn(async () => undefined),
      publishStatus: vi.fn(async (message) => {
        statuses.push(message);
      }),
    });

    expect(handled).toBe(true);
    expect(statuses).toEqual([
      { requestId: 'req-1', status: 'queued' },
      { requestId: 'req-1', status: 'started' },
      { requestId: 'req-1', status: 'completed' },
    ]);
  });

  it('publishes failed status for invalid payload', async () => {
    const publishStatus = vi.fn(async () => undefined);

    const handled = await handleTtsRequestMessage({
      topic: TTS_REQUEST_TOPIC,
      payload: encoder.encode('{'),
      interrupt: vi.fn(async () => undefined),
      say: vi.fn(async () => undefined),
      publishStatus,
    });

    expect(handled).toBe(true);
    expect(publishStatus).toHaveBeenCalledOnce();
    expect(publishStatus.mock.calls[0][0].status).toBe('failed');
  });

  it('ignores non tts topics', async () => {
    const handled = await handleTtsRequestMessage({
      topic: 'other.topic',
      payload: encoder.encode(JSON.stringify({ text: 'hello' })),
      interrupt: vi.fn(async () => undefined),
      say: vi.fn(async () => undefined),
      publishStatus: vi.fn(async () => undefined),
    });

    expect(handled).toBe(false);
  });
});
