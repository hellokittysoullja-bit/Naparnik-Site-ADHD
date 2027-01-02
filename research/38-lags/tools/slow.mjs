// посредник с задержкой и узкой полосой: node slow.mjs <слушать> <куда> <RTT мс> <кбит/с> — действует и на воркер, а не только на страницу
import net from 'node:net'
const [, , from, to, rtt, kbps] = process.argv.map(Number), half = rtt / 2, bpms = kbps / 8
let free = 0
const later = (ms, f) => setTimeout(f, ms)
net.createServer((c) => {
  const s = net.connect(to, '127.0.0.1'); let open = false; const q = []
  // рукопожатия TCP и TLS: два круга до первого байта запроса
  later(rtt * 2, () => { open = true; q.forEach((b) => later(half, () => s.write(b))); q.length = 0 })
  c.on('data', (b) => (open ? later(half, () => s.writable && s.write(b)) : q.push(b)))
  s.on('data', (b) => {
    // общая полоса на все соединения: кусками по 4 КБ
    for (let i = 0; i < b.length; i += 4096) {
      const part = b.subarray(i, i + 4096), now = performance.now(); free = Math.max(free, now) + part.length / bpms
      later(free - now + half, () => c.writable && c.write(part))
    }
  })
  const end = () => later(Math.max(0, free - performance.now()) + half + 5, () => c.end())
  s.on('end', end); c.on('close', () => s.destroy()); s.on('close', end); c.on('error', () => s.destroy()); s.on('error', () => c.destroy())
}).listen(from, '127.0.0.1')
