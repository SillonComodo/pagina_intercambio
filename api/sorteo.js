import { randomInt, randomUUID, timingSafeEqual, createHash } from 'node:crypto';

// Lista con la que arranca el sorteo. Después se edita desde el panel del organizador.
const INICIALES = ['Bruno', 'Bryan', 'Ale', 'Barrios', 'Brandon', 'Anibal', 'Gallo', 'Leo', 'Licea'];
const KEY = 'sorteo:laboratorio';
const ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

async function redis(...cmd) {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) throw new Fail('Falta conectar la base de datos Redis en Vercel.', 500);
  const r = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(cmd) });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j.result;
}
class Fail extends Error { constructor(m, status = 400) { super(m); this.status = status; } }

const same = (a, b) => a.toLocaleLowerCase() === b.toLocaleLowerCase();
const clean = n => String(n || '').trim().replace(/\s+/g, ' ').slice(0, 28);
function person(n, people) {
  let c;
  do c = Array.from({ length: 8 }, () => ABC[randomInt(ABC.length)]).join('');
  while (people.some(p => p.c === c));
  return { id: randomUUID().slice(0, 8), n, c };
}
function initial() {
  const people = [];
  INICIALES.forEach(n => people.push(person(n, people)));
  return { people, a: {} };
}

// Guarda solo si nadie más cambió el sorteo entre la lectura y la escritura.
const CAS = "local c=redis.call('GET',KEYS[1]) if (c or '')==ARGV[1] then redis.call('SET',KEYS[1],ARGV[2]) return 1 end return 0";
async function transact(fn) {
  for (let i = 0; i < 25; i++) {
    const raw = await redis('GET', KEY);
    const st = raw ? JSON.parse(raw) : initial();
    const out = fn(st);
    const next = JSON.stringify(st);
    if (next === raw || (await redis('EVAL', CAS, '1', KEY, raw || '', next)) === 1) return out;
    await new Promise(r => setTimeout(r, 30 + randomInt(120)));
  }
  throw new Fail('Hay muchas personas girando. Intenta otra vez.', 409);
}

const free = st => { const t = new Set(Object.values(st.a)); return st.people.filter(p => !t.has(p.id)); };
// Nunca a sí mismo, sin repetir y sin dejar a la última persona con su propio nombre.
function candidates(st, giver) {
  const open = free(st);
  const pending = st.people.filter(p => !st.a[p.id] && p.id !== giver);
  return open.filter(r => {
    if (r.id === giver) return false;
    if (pending.length !== 1) return true;
    const rest = open.filter(x => x.id !== r.id);
    return !(rest.length === 1 && rest[0].id === pending[0].id);
  });
}
function checkNotStuck(st) {
  const pending = st.people.filter(p => !st.a[p.id]);
  if (pending.length === 1 && free(st)[0]?.id === pending[0].id)
    throw new Fail('Con ese cambio alguien solo podría sacarse a sí mismo. Agrega dos personas a la vez o libera antes un resultado.');
}

// Lo que ve un participante: nombres y candados, nunca quién tiene a quién.
function view(st, me) {
  const mine = st.a[me.id];
  const taken = new Set(Object.values(st.a));
  return {
    name: me.n,
    target: mine || null,
    wheel: st.people.map(p => ({ id: p.id, n: p.n, self: p.id === me.id, locked: p.id !== mine && taken.has(p.id) })),
  };
}

async function participant({ action, code }) {
  const c = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return transact(st => {
    const me = st.people.find(p => p.c === c);
    if (!me) throw new Fail('Ese código no existe. Revisa que esté completo.', 404);
    if (action === 'spin' && !st.a[me.id]) {
      const options = candidates(st, me.id);
      if (!options.length) throw new Fail('No quedan nombres disponibles. Avisa al organizador.', 409);
      st.a[me.id] = options[randomInt(options.length)].id;
    }
    return view(st, me);
  });
}

async function admin(body, ip) {
  const pin = process.env.ADMIN_PIN;
  if (!pin) throw new Fail('Falta la variable ADMIN_PIN en Vercel.', 500);
  const tries = `intentos:${ip}`;
  if (Number(await redis('GET', tries)) >= 8) throw new Fail('Demasiados intentos. Espera 10 minutos.', 429);
  const h = s => createHash('sha256').update(String(s)).digest();
  if (!timingSafeEqual(h(body.pin), h(pin))) {
    await redis('INCR', tries);
    await redis('EXPIRE', tries, '600');
    throw new Fail('PIN incorrecto.', 401);
  }
  return transact(st => {
    const { op, id } = body;
    const target = st.people.find(p => p.id === id);
    if (['rename', 'del', 'free'].includes(op) && !target) throw new Fail('Esa persona ya no está en la lista.');
    if (op === 'add') {
      const names = [];
      String(body.names || '').split(/[\n,]/).map(clean).filter(Boolean).forEach(n => {
        if (!names.some(m => same(m, n)) && !st.people.some(p => same(p.n, n))) names.push(n);
      });
      if (!names.length) throw new Fail('Escribe un nombre que no esté en la lista.');
      if (st.people.length + names.length > 60) throw new Fail('Máximo 60 personas.');
      names.forEach(n => st.people.push(person(n, st.people)));
      checkNotStuck(st);
    } else if (op === 'rename') {
      const n = clean(body.name);
      if (!n || st.people.some(p => p.id !== id && same(p.n, n))) throw new Fail('Nombre vacío o repetido.');
      target.n = n;
    } else if (op === 'del') {
      if (st.people.length <= 3) throw new Fail('Deben quedar al menos 3 personas.');
      st.people = st.people.filter(p => p.id !== id);
      delete st.a[id];
      for (const g in st.a) if (st.a[g] === id) delete st.a[g];
      checkNotStuck(st);
    } else if (op === 'free') {
      delete st.a[id];
    } else if (op === 'reset') {
      st.a = {};
    }
    const name = x => st.people.find(p => p.id === x)?.n;
    return {
      people: st.people.map(p => ({
        id: p.id, n: p.n, c: p.c, done: !!st.a[p.id],
        to: body.reveal && st.a[p.id] ? name(st.a[p.id]) : null,
      })),
    };
  });
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido.' });
  try {
    const body = req.body || {};
    const ip = String(req.headers['x-forwarded-for'] || 'local').split(',')[0].trim();
    res.status(200).json(await (body.action === 'admin' ? admin(body, ip) : participant(body)));
  } catch (e) {
    if (!(e instanceof Fail)) console.error(e);
    res.status(e.status || 500).json({ error: e instanceof Fail ? e.message : 'Algo falló en el servidor. Intenta de nuevo.' });
  }
}
