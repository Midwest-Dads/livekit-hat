import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { Room, RoomEvent } from '@livekit/rtc-node';
import dotenv from 'dotenv';
import { AccessToken } from 'livekit-server-sdk';

dotenv.config({ path: '.env.local' });
dotenv.config();

const TTS_REQUEST_TOPIC = 'tts.request';
const TTS_STATUS_TOPIC = 'tts.status';

const requireEnv = (name) => {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required env var ${name}.`);
  }
  return value;
};

const createRoomToken = async (roomName, identity) => {
  const token = new AccessToken(requireEnv('LIVEKIT_API_KEY'), requireEnv('LIVEKIT_API_SECRET'), {
    identity,
    name: identity,
  });

  token.addGrant({
    roomJoin: true,
    room: roomName,
    canPublish: true,
    canSubscribe: true,
    canPublishData: true,
  });

  return token.toJwt();
};

const parseInput = (inputText) => {
  const trimmed = inputText.trim();

  if (!trimmed) return { type: 'skip' };
  if (trimmed === '/help') return { type: 'help' };
  if (trimmed === '/quit' || trimmed === '/exit') return { type: 'quit' };

  if (trimmed.startsWith('/say ')) {
    const text = trimmed.slice('/say '.length).trim();
    if (!text) return { type: 'error', message: 'Usage: /say <text>' };
    return { type: 'send', text, interrupt: false };
  }

  if (trimmed.startsWith('/interrupt ')) {
    const text = trimmed.slice('/interrupt '.length).trim();
    if (!text) return { type: 'error', message: 'Usage: /interrupt <text>' };
    return { type: 'send', text, interrupt: true };
  }

  if (trimmed.startsWith('/')) return { type: 'error', message: 'Unknown command. Use /help.' };

  return { type: 'send', text: trimmed, interrupt: false };
};

const printHelp = () => {
  console.log('\nCommands:');
  console.log('  <text>               Send TTS request');
  console.log('  /say <text>          Send TTS request');
  console.log('  /interrupt <text>    Interrupt current speech and speak text');
  console.log('  /help                Show this help');
  console.log('  /quit                Disconnect and exit\n');
};

const parseStatusPayload = (payload) => {
  try {
    return JSON.parse(new TextDecoder().decode(payload));
  } catch {
    return null;
  }
};

const main = async () => {
  const roomName = process.env.LIVEKIT_ROOM ?? 'dev-room';
  const identity = process.env.INTERACTIVE_IDENTITY ?? `interactive-${Math.floor(Math.random() * 10000)}`;
  const url = requireEnv('LIVEKIT_URL');

  const token = await createRoomToken(roomName, identity);
  const room = new Room();
  await room.connect(url, token);

  console.log(`Connected as ${identity} to room ${roomName}`);
  console.log(`Publishing ${TTS_REQUEST_TOPIC} and listening on ${TTS_STATUS_TOPIC}`);
  printHelp();

  room.on(RoomEvent.DataReceived, (payload, participant, _kind, topic) => {
    if (topic !== TTS_STATUS_TOPIC) return;

    const parsed = parseStatusPayload(payload);
    const source = participant?.identity ?? 'unknown';

    if (!parsed || typeof parsed !== 'object') {
      console.log(`[status:${source}] ${new TextDecoder().decode(payload)}`);
      return;
    }

    const errorSuffix = typeof parsed.error === 'string' ? ` error=${parsed.error}` : '';
    console.log(
      `[status:${source}] requestId=${parsed.requestId ?? 'unknown'} status=${parsed.status ?? 'unknown'}${errorSuffix}`,
    );
  });

  const rl = createInterface({ input, output });

  try {
    while (true) {
      const line = await rl.question('> ');
      const command = parseInput(line);

      if (command.type === 'skip') continue;
      if (command.type === 'help') {
        printHelp();
        continue;
      }
      if (command.type === 'error') {
        console.log(command.message);
        continue;
      }
      if (command.type === 'quit') break;

      const localParticipant = room.localParticipant;
      if (!localParticipant) throw new Error('Not connected as a local participant.');

      const requestId = randomUUID();
      const payload = {
        requestId,
        text: command.text,
        interrupt: command.interrupt,
      };

      await localParticipant.publishData(new TextEncoder().encode(JSON.stringify(payload)), {
        reliable: true,
        topic: TTS_REQUEST_TOPIC,
      });

      console.log(
        `[sent] requestId=${requestId} interrupt=${payload.interrupt} text="${payload.text}"`,
      );
    }
  } finally {
    rl.close();
    await room.disconnect();
    console.log('Disconnected');
  }
};

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
