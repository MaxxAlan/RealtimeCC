import http from 'node:http';
import { TabAudioSession } from './tab-audio-session';
import { mountTabAudioTransport } from './tab-audio-transport';

export async function startTabAudioServer(session: TabAudioSession, port = 9877) {
  const server = http.createServer((_req, res) => { res.writeHead(404); res.end(); });
  const unmount = mountTabAudioTransport(server, session);
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '127.0.0.1', () => {
        server.removeListener('error', reject);
        resolve();
      });
    });
  } catch (error) {
    unmount();
    throw error;
  }
  const address = server.address();
  let closed = false;
  return {
    port: typeof address === 'object' && address ? address.port : port,
    async stop(): Promise<void> {
      if (closed) return;
      closed = true;
      session.stop();
      unmount();
      await new Promise<void>((resolve, reject) => {
        server.close(error => error ? reject(error) : resolve());
      });
    }
  };
}
