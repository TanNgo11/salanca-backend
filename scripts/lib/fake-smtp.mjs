import { randomUUID } from 'node:crypto';
import net from 'node:net';

/**
 * Local SMTP server for smokes: accepts mail on 127.0.0.1 and never forwards it.
 * `replyFor(recipient)` may return an SMTP error line (e.g. `550 No such user`).
 */
export async function startFakeSmtp({ port, replyFor = () => undefined }) {
  const messages = [];
  const sockets = new Set();
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => socket.destroy());
    const say = (line) => socket.write(`${line}\r\n`);
    let buffer = '';
    let recipients = [];
    let inData = false;
    say('220 fake-smtp');
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      for (;;) {
        const separator = inData ? '\r\n.\r\n' : '\r\n';
        const end = buffer.indexOf(separator);
        if (end < 0) return;
        const part = buffer.slice(0, end);
        buffer = buffer.slice(end + separator.length);
        if (inData) {
          inData = false;
          const id = randomUUID();
          messages.push({ id, recipients, raw: part });
          recipients = [];
          say(`250 ${id}`);
        } else if (/^(EHLO|HELO)/i.test(part)) {
          say('250 fake-smtp');
        } else if (/^RCPT TO:/i.test(part)) {
          const recipient = /<([^>]*)>/.exec(part)?.[1] ?? '';
          const error = replyFor(recipient);
          if (!error) recipients.push(recipient);
          say(error ?? '250 ok');
        } else if (/^DATA/i.test(part)) {
          inData = true;
          say('354 go ahead');
        } else if (/^QUIT/i.test(part)) {
          say('221 bye');
          socket.end();
        } else {
          say('250 ok');
        }
      }
    });
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  return {
    messages,
    async stop() {
      sockets.forEach((socket) => socket.destroy());
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
