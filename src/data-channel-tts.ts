export const TTS_REQUEST_TOPIC = 'tts.request';
export const TTS_STATUS_TOPIC = 'tts.status';

export type TtsStatus = 'queued' | 'started' | 'completed' | 'failed';

export interface TtsRequest {
  requestId: string;
  text: string;
  interrupt: boolean;
}

interface ParsedRequestSuccess {
  ok: true;
  request: TtsRequest;
}

interface ParsedRequestFailure {
  ok: false;
  error: string;
  requestId: string | undefined;
}

export type ParsedTtsRequest = ParsedRequestSuccess | ParsedRequestFailure;

export interface TtsStatusMessage {
  requestId: string;
  status: TtsStatus;
  error?: string;
}

export interface TtsRequestRuntime {
  topic: string | undefined;
  payload: Uint8Array;
  say: (text: string) => Promise<void>;
  interrupt: () => Promise<void>;
  publishStatus: (message: TtsStatusMessage) => Promise<void>;
}

const decoder = new TextDecoder();

const generateRequestId = (): string =>
  `req_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

export const parseTtsRequestPayload = (payload: Uint8Array): ParsedTtsRequest => {
  let parsed: unknown;

  try {
    parsed = JSON.parse(decoder.decode(payload));
  } catch {
    return { ok: false, error: 'Invalid JSON payload.', requestId: undefined };
  }

  if (typeof parsed !== 'object' || parsed === null) {
    return { ok: false, error: 'Payload must be a JSON object.', requestId: undefined };
  }

  const requestRecord = parsed as Record<string, unknown>;
  const requestIdRaw = requestRecord.requestId;
  const textRaw = requestRecord.text;
  const interruptRaw = requestRecord.interrupt;

  if (typeof textRaw !== 'string' || textRaw.trim().length === 0) {
    return {
      ok: false,
      error: 'Field "text" must be a non-empty string.',
      requestId: typeof requestIdRaw === 'string' ? requestIdRaw : undefined,
    };
  }

  if (interruptRaw !== undefined && typeof interruptRaw !== 'boolean') {
    return {
      ok: false,
      error: 'Field "interrupt" must be a boolean when provided.',
      requestId: typeof requestIdRaw === 'string' ? requestIdRaw : undefined,
    };
  }

  return {
    ok: true,
    request: {
      requestId:
        typeof requestIdRaw === 'string' && requestIdRaw.trim()
          ? requestIdRaw
          : generateRequestId(),
      text: textRaw,
      interrupt: interruptRaw ?? false,
    },
  };
};

export const handleTtsRequestMessage = async ({
  topic,
  payload,
  say,
  interrupt,
  publishStatus,
}: TtsRequestRuntime): Promise<boolean> => {
  if (topic !== TTS_REQUEST_TOPIC) {
    return false;
  }

  const parsedRequest = parseTtsRequestPayload(payload);

  if (!parsedRequest.ok) {
    await publishStatus({
      requestId: parsedRequest.requestId ?? generateRequestId(),
      status: 'failed',
      error: parsedRequest.error,
    });
    return true;
  }

  const { request } = parsedRequest;

  await publishStatus({ requestId: request.requestId, status: 'queued' });

  if (request.interrupt) {
    await interrupt();
  }

  await publishStatus({ requestId: request.requestId, status: 'started' });

  try {
    await say(request.text);
    await publishStatus({ requestId: request.requestId, status: 'completed' });
  } catch (error) {
    await publishStatus({
      requestId: request.requestId,
      status: 'failed',
      error: error instanceof Error ? error.message : 'Unknown TTS error.',
    });
  }

  return true;
};
