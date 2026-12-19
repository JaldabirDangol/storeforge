import { once } from 'node:events';
import net from 'node:net';

/** One message as the fake server received it. */
export interface ReceivedMail {
  from: string;
  to: string[];
  /** The raw message (headers and body), dot-stuffing undone. */
  data: string;
  /** Credentials of an `AUTH PLAIN` login, when the client logged in. */
  auth?: { user: string; pass: string };
}

export interface FakeSmtpOptions {
  /** Advertise AUTH PLAIN and accept these credentials only. */
  credentials?: { user: string; pass: string };
  /** Reply 550 to RCPT TO for these addresses. */
  rejectRecipients?: string[];
  /** Reply 451 (try again later) after DATA, this many times. */
  failDataTimes?: number;
}

/**
 * A minimal SMTP server on 127.0.0.1 for tests: EHLO, AUTH PLAIN, MAIL, RCPT, DATA, RSET, QUIT.
 * No STARTTLS, no pipelining. It never relays anything; it only records what it was given.
 */
export class FakeSmtpServer {
  readonly received: ReceivedMail[] = [];
  private readonly server: net.Server;
  private readonly sockets = new Set<net.Socket>();
  private failDataLeft: number;

  constructor(private readonly options: FakeSmtpOptions = {}) {
    this.failDataLeft = options.failDataTimes ?? 0;
    this.server = net.createServer((socket) => this.session(socket));
  }

  async start(): Promise<number> {
    this.server.listen(0, '127.0.0.1');
    await once(this.server, 'listening');
    return (this.server.address() as net.AddressInfo).port;
  }

  async stop(): Promise<void> {
    for (const socket of this.sockets) socket.destroy();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  /** The decoded text body of a received message (quoted-printable undone). */
  static textOf(mail: ReceivedMail): string {
    const [head = '', ...rest] = mail.data.split('\r\n\r\n');
    const body = rest.join('\r\n\r\n');
    if (!/content-transfer-encoding:\s*quoted-printable/i.test(head)) return body;
    return body
      .replace(/=\r\n/g, '')
      .replace(/=([0-9A-F]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
  }

  /** A header of a received message, unfolded. */
  static headerOf(mail: ReceivedMail, name: string): string | undefined {
    const head = (mail.data.split('\r\n\r\n')[0] ?? '').replace(/\r\n[ \t]+/g, ' ');
    const line = head
      .split('\r\n')
      .find((l) => l.toLowerCase().startsWith(`${name.toLowerCase()}:`));
    return line?.slice(name.length + 1).trim();
  }

  private session(socket: net.Socket): void {
    this.sockets.add(socket);
    socket.on('close', () => this.sockets.delete(socket));
    socket.on('error', () => socket.destroy());
    socket.setEncoding('utf8');
    const reply = (line: string) => socket.write(`${line}\r\n`);

    let buffer = '';
    let inData = false;
    let dataLines: string[] = [];
    let auth: ReceivedMail['auth'];
    let from = '';
    let to: string[] = [];

    reply('220 fake-smtp ready');
    socket.on('data', (chunk: string) => {
      buffer += chunk;
      let index: number;
      while ((index = buffer.indexOf('\r\n')) >= 0) {
        const line = buffer.slice(0, index);
        buffer = buffer.slice(index + 2);
        if (inData) {
          if (line === '.') {
            inData = false;
            if (this.failDataLeft > 0) {
              this.failDataLeft -= 1;
              reply('451 4.3.0 try again later');
            } else {
              this.received.push({ from, to, data: dataLines.join('\r\n'), auth });
              reply('250 2.0.0 queued');
            }
            from = '';
            to = [];
          } else {
            dataLines.push(line.startsWith('..') ? line.slice(1) : line);
          }
          continue;
        }
        this.command(line, reply, {
          setAuth: (a) => (auth = a),
          setFrom: (f) => (from = f),
          addTo: (t) => to.push(t),
          startData: () => {
            inData = true;
            dataLines = [];
          },
          reset: () => {
            from = '';
            to = [];
          },
          hasRecipients: () => to.length > 0,
          close: () => socket.end(),
        });
      }
    });
  }

  private command(
    line: string,
    reply: (line: string) => void,
    s: {
      setAuth: (a: { user: string; pass: string }) => void;
      setFrom: (f: string) => void;
      addTo: (t: string) => void;
      startData: () => void;
      reset: () => void;
      hasRecipients: () => boolean;
      close: () => void;
    },
  ): void {
    const verb = line.split(' ')[0]!.toUpperCase();
    const address = () => /<([^>]*)>/.exec(line)?.[1] ?? '';
    switch (verb) {
      case 'EHLO':
        if (this.options.credentials) {
          reply('250-fake-smtp');
          reply('250 AUTH PLAIN');
        } else {
          reply('250 fake-smtp');
        }
        return;
      case 'HELO':
        reply('250 fake-smtp');
        return;
      case 'AUTH': {
        const [, mechanism, initial] = line.split(' ');
        const decoded = Buffer.from(initial ?? '', 'base64')
          .toString('utf8')
          .split('\u0000');
        const user = decoded[1] ?? '';
        const pass = decoded[2] ?? '';
        const expected = this.options.credentials;
        if (
          mechanism?.toUpperCase() === 'PLAIN' &&
          expected &&
          user === expected.user &&
          pass === expected.pass
        ) {
          s.setAuth({ user, pass });
          reply('235 2.7.0 authenticated');
        } else {
          reply('535 5.7.8 authentication failed');
        }
        return;
      }
      case 'MAIL':
        s.setFrom(address());
        reply('250 2.1.0 ok');
        return;
      case 'RCPT': {
        const to = address();
        if (this.options.rejectRecipients?.includes(to)) {
          reply(`550 5.1.1 <${to}>: recipient address rejected`);
        } else {
          s.addTo(to);
          reply('250 2.1.5 ok');
        }
        return;
      }
      case 'DATA':
        if (!s.hasRecipients()) {
          reply('554 5.5.1 no valid recipients');
          return;
        }
        s.startData();
        reply('354 end data with <CR><LF>.<CR><LF>');
        return;
      case 'RSET':
        s.reset();
        reply('250 2.0.0 ok');
        return;
      case 'NOOP':
        reply('250 2.0.0 ok');
        return;
      case 'QUIT':
        reply('221 2.0.0 bye');
        s.close();
        return;
      default:
        reply('502 5.5.2 command not recognized');
    }
  }
}
