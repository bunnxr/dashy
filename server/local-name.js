// Makes Dashy open as http://dashy.local on the home network. Phones and computers look for a .local name by asking everybody
// on the network (multicast DNS), and this answers for that one name, so nothing has to be installed or set in the router.
import dgram from 'node:dgram';
import { networkInterfaces } from 'node:os';

const GROUP = '224.0.0.251';
const PORT = 5353;
const A = 1, AAAA = 28, NSEC = 47, ANY = 255;

const number = (address) => address.split('.').reduce((sum, part) => sum * 256 + Number(part), 0);
const network = (address, mask) => (number(address) & number(mask)) >>> 0;
// Tailscale does not carry these questions, and 169.254 means that there is no real address.
const useless = (address) => /^(169\.254\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(address);

// The name to use, or nothing: LOCAL_NAME=off, only for this computer, or not the installed one (that one has the name).
export function localName({ LOCAL_NAME, HOST, INVOCATION_ID }) {
  const name = (LOCAL_NAME || (INVOCATION_ID ? 'dashy' : 'off')).trim().toLowerCase().replace(/\.local$/, '');
  if (name === 'off' || !/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(name)) return null;
  if (HOST && HOST !== '0.0.0.0' && (!/^\d+(\.\d+){3}$/.test(HOST) || HOST.startsWith('127.') || useless(HOST))) return null;
  return `${name}.local`;
}

// The questions in a message, or none if it is not a question.
export function readQuestions(message) {
  if (message.length < 12 || message.readUInt16BE(2) & 0xf800) return [];
  const questions = [];
  let at = 12;
  const readName = () => {
    const words = [];
    let after = 0;
    for (let steps = 0; steps < 64; steps++) {
      const size = message.readUInt8(at++);
      if (size >= 0xc0) { // the rest of the name is somewhere else in the message
        const to = ((size & 0x3f) << 8) | message.readUInt8(at++);
        after ||= at;
        at = to;
      } else if (!size) { at = after || at; return words.join('.').toLowerCase(); }
      else { words.push(message.toString('utf8', at, at + size)); at += size; }
    }
    throw new Error('endless name');
  };
  try {
    for (let left = message.readUInt16BE(4); left > 0; left--) {
      const name = readName();
      questions.push({ name, type: message.readUInt16BE(at), direct: Boolean(message.readUInt16BE(at + 2) & 0x8000) });
      at += 4;
    }
  } catch { return []; }
  return questions;
}

// "This name is at this address", and that there is no IPv6 address, so nobody waits for one.
// A plain DNS program (old) wants its own question back and an answer that it does not keep long.
export function makeAnswer(name, address, old) {
  const label = Buffer.concat([...name.split('.').map((word) => Buffer.from([word.length, ...Buffer.from(word)])), Buffer.from([0])]);
  const record = (type, data) => {
    const head = Buffer.alloc(10);
    head.writeUInt16BE(type, 0);
    head.writeUInt16BE(old ? 1 : 0x8001, 2);
    head.writeUInt32BE(old ? 10 : 120, 4);
    head.writeUInt16BE(data.length, 8);
    return Buffer.concat([label, head, data]);
  };
  const head = Buffer.alloc(12);
  head.writeUInt16BE(old?.id ?? 0, 0);
  head.writeUInt16BE(0x8400, 2);
  head.writeUInt16BE(old ? 1 : 0, 4);
  head.writeUInt16BE(old ? 1 : 2, 6);
  const parts = [head];
  if (old) parts.push(label, Buffer.from([0, old.type, 0, 1]));
  parts.push(record(A, Buffer.from(address.split('.').map(Number))));
  if (!old) parts.push(record(NSEC, Buffer.concat([label, Buffer.from([0, 1, 0x40])])));
  return Buffer.concat(parts);
}

export function announce(name, only) {
  const places = new Map(); // address -> { mask, socket }
  const problem = (error) => console.error(`${name}:`, error.message);

  function hear(message, from) {
    const asked = readQuestions(message).find((q) => q.name === name && [A, AAAA, ANY].includes(q.type));
    if (!asked) return;
    // Every network gets the address that Dashy has there.
    for (const [address, { mask, socket }] of places) {
      if (network(address, mask) !== network(from.address, mask)) continue;
      const old = from.port !== PORT && { id: message.readUInt16BE(0), type: asked.type };
      const direct = old || asked.direct;
      socket.send(makeAnswer(name, address, old || undefined), direct ? from.port : PORT, direct ? from.address : GROUP, (error) => error && problem(error));
      return;
    }
  }

  const ear = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  ear.on('error', (error) => { problem(error); clearInterval(timer); });
  ear.on('message', hear);
  // Addresses come and go: at start-up the network may not be there yet.
  function look() {
    const now = new Map(Object.values(networkInterfaces()).flat()
      .filter((i) => i.family === 'IPv4' && !i.internal && !useless(i.address) && (!only || only === '0.0.0.0' || only === i.address))
      .map((i) => [i.address, i.netmask]));
    for (const [address, { socket }] of places) if (!now.has(address)) { places.delete(address); socket.close(); }
    for (const [address, mask] of now) {
      if (places.has(address)) continue;
      // Sends from this address, so the answer goes to the right network.
      const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      places.set(address, { mask, socket });
      socket.on('message', hear);
      socket.on('error', (error) => { problem(error); if (places.get(address)?.socket === socket) { places.delete(address); socket.close(); } });
      socket.bind(PORT, address, () => {
        try {
          socket.setMulticastTTL(255);
          socket.setMulticastInterface(address);
          try { ear.addMembership(GROUP, address); } catch (error) { if (error.code !== 'EADDRINUSE') throw error; } // already a member
          socket.send(makeAnswer(name, address), PORT, GROUP, (error) => error && problem(error));
        } catch (error) { problem(error); }
      });
    }
  }
  const timer = setInterval(look, 30e3);
  ear.bind(PORT, look);
}
