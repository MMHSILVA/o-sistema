// Persistência. Sem DATABASE_URL usa SQLite (node:sqlite); com DATABASE_URL usa Postgres (pg).
const crypto = require('crypto'), fs = require('fs'), path = require('path');

function adapter() {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { Pool } = require('pg');
    const pool = new Pool({ connectionString: url, ssl: /localhost|127\.0\.0\.1/.test(url) ? false : { rejectUnauthorized: false } });
    const conv = s => { let i = 0; return s.replace(/\?/g, () => '$' + (++i)); };
    const mk = c => async (sql, p = []) => { const r = await c.query(conv(sql), p); return { rows: r.rows, changes: r.rowCount }; };
    return {
      kind: 'pg', exec: mk(pool),
      async tx(fn) {
        const c = await pool.connect();
        try { await c.query('BEGIN'); const v = await fn(mk(c)); await c.query('COMMIT'); return v; }
        catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; }
        finally { c.release(); }
      }
    };
  }
  const { DatabaseSync } = require('node:sqlite');
  const dir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
  const file = process.env.DB_FILE || path.join(dir, 'sistema.db');
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  if (file !== ':memory:') db.exec('PRAGMA journal_mode=WAL');
  const x = async (sql, p = []) => {
    const st = db.prepare(sql), args = p.map(v => v === undefined ? null : v);
    if (/^\s*select/i.test(sql)) return { rows: st.all(...args), changes: 0 };
    return { rows: [], changes: Number(st.run(...args).changes) };
  };
  let chain = Promise.resolve();
  return {
    kind: 'sqlite', exec: x,
    tx(fn) { // serializa as transações para não misturar comandos de pedidos diferentes
      const r = chain.then(async () => { db.exec('BEGIN'); try { const v = await fn(x); db.exec('COMMIT'); return v; } catch (e) { db.exec('ROLLBACK'); throw e; } });
      chain = r.catch(() => {}); return r;
    }
  };
}

const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, email TEXT UNIQUE, salt TEXT, hash TEXT, google TEXT, sv INTEGER NOT NULL DEFAULT 0, created TEXT)',
  'CREATE TABLE IF NOT EXISTS chars(uid TEXT PRIMARY KEY, state TEXT NOT NULL, version INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS ledger(id TEXT PRIMARY KEY, uid TEXT NOT NULL, ts TEXT NOT NULL, type TEXT, xp INTEGER, gold INTEGER, ref TEXT, note TEXT)',
  'CREATE INDEX IF NOT EXISTS ledger_uid ON ledger(uid, ts)',
  'CREATE TABLE IF NOT EXISTS blobs(uid TEXT NOT NULL, k TEXT NOT NULL, v TEXT NOT NULL, PRIMARY KEY(uid, k))',
  'CREATE TABLE IF NOT EXISTS resets(h TEXT PRIMARY KEY, uid TEXT NOT NULL, exp TEXT NOT NULL)',
  // Chat (2026-12-06): canal 'global' ou 'guild:<id>'; só as últimas 100
  // mensagens por canal são guardadas (as mais antigas são apagadas ao
  // inserir). O nome exibido é o do personagem no servidor.
  'CREATE TABLE IF NOT EXISTS chat(id TEXT PRIMARY KEY, channel TEXT NOT NULL, uid TEXT NOT NULL, name TEXT NOT NULL, text TEXT NOT NULL, ts TEXT NOT NULL)',
  'CREATE INDEX IF NOT EXISTS chat_channel_ts ON chat(channel, ts)',
  // Nomes únicos (V2.1): norm = nome normalizado (minúsculas, sem espaços
  // nas pontas); kind = 'char' (personagem) ou 'guild' (guilda). A PRIMARY
  // KEY é a garantia atômica: 2 criações simultâneas com o mesmo nome só
  // deixam 1 passar — a outra viola a restrição e é recusada.
  'CREATE TABLE IF NOT EXISTS names(norm TEXT NOT NULL, kind TEXT NOT NULL, uid TEXT NOT NULL, PRIMARY KEY(norm, kind))'
];
const conflict = () => Object.assign(new Error('conflict'), { conflict: true });

async function open() {
  const A = adapter(), { exec, tx } = A;
  for (const s of SCHEMA) await exec(s);
  const one = async (sql, p) => (await exec(sql, p)).rows[0] || null;
  // chatLastTs: o ts é a ordem das mensagens; inserts no mesmo
  // milissegundo teriam ts igual e a poda dos 100 ficaria arbitrária.
  // Garante ts estritamente crescente dentro do processo.
  let chatLastTs = '';
  return {
    kind: A.kind,
    userByEmail: e => one('SELECT * FROM users WHERE email=?', [e]),
    userById: id => one('SELECT * FROM users WHERE id=?', [id]),
    userByGoogle: g => one('SELECT * FROM users WHERE google=?', [g]),
    async addUser(u) {
      try { await exec('INSERT INTO users(id,email,salt,hash,google,sv,created) VALUES(?,?,?,?,?,0,?)', [u.id, u.email, u.salt || null, u.hash || null, u.google || null, new Date().toISOString()]); }
      catch (e) { throw conflict(); }
    },
    async setGoogle(id, g) { await exec('UPDATE users SET google=? WHERE id=?', [g, id]); },
    async setPass(id, salt, hash) { await exec('UPDATE users SET salt=?, hash=?, sv=sv+1 WHERE id=?', [salt, hash, id]); },
    async bumpSv(id) { await exec('UPDATE users SET sv=sv+1 WHERE id=?', [id]); },
    async getChar(uid) { const r = await one('SELECT state, version FROM chars WHERE uid=?', [uid]); return r && { state: JSON.parse(r.state), version: Number(r.version) }; },
    async allChars() { // para o ranking: lê todos os personagens (≤50 jogadores, ordenação em memória)
      const rows = (await exec('SELECT uid, state, version FROM chars')).rows;
      return rows.map(r => { try { return { uid: r.uid, state: JSON.parse(r.state), version: Number(r.version) }; } catch (e) { return null; } }).filter(Boolean);
    },
    saveChar(uid, state, ver, lg = []) {
      return tx(async x => {
        const js = JSON.stringify(state);
        if (ver === 0) { try { await x('INSERT INTO chars(uid,state,version) VALUES(?,?,1)', [uid, js]); } catch (e) { throw conflict(); } }
        else if ((await x('UPDATE chars SET state=?, version=version+1 WHERE uid=? AND version=?', [js, uid, ver])).changes !== 1) throw conflict();
        for (const l of lg) await x('INSERT INTO ledger(id,uid,ts,type,xp,gold,ref,note) VALUES(?,?,?,?,?,?,?,?)',
          [crypto.randomUUID(), uid, new Date().toISOString(), l.type, l.xp || 0, l.gold || 0, l.ref || null, l.note || null]);
        return ver + 1;
      });
    },
    async ledger(uid, n = 50) { return (await exec('SELECT ts,type,xp,gold,ref,note FROM ledger WHERE uid=? ORDER BY ts DESC LIMIT ' + (Math.min(+n || 50, 200) | 0), [uid])).rows; },
    // --- chat ---
    async chatList(channel, n = 100) {
      const rows = (await exec('SELECT id,uid,name,text,ts FROM chat WHERE channel=? ORDER BY ts DESC, id DESC LIMIT ' + (Math.max(1, Math.min(+n || 100, 100)) | 0), [channel])).rows;
      return rows.reverse();
    },
    chatAdd(channel, uid, name, text) {
      return tx(async x => {
        const id = crypto.randomUUID();
        let ts = new Date().toISOString();
        if (ts <= chatLastTs) ts = new Date(Date.parse(chatLastTs) + 1).toISOString();
        chatLastTs = ts;
        await x('INSERT INTO chat(id,channel,uid,name,text,ts) VALUES(?,?,?,?,?,?)', [id, channel, uid, name, text, ts]);
        // Guarda só as últimas 100 do canal: apaga as mais antigas.
        const cnt = (await x('SELECT COUNT(*) AS c FROM chat WHERE channel=?', [channel])).rows[0].c;
        if (cnt > 100) await x('DELETE FROM chat WHERE channel=? AND id IN (SELECT id FROM chat WHERE channel=? ORDER BY ts ASC, id ASC LIMIT ' + ((cnt - 100) | 0) + ')', [channel, channel]);
        return { id, uid, name, text, ts };
      });
    },
    async getBlob(uid, k) { const r = await one('SELECT v FROM blobs WHERE uid=? AND k=?', [uid, k]); return r && r.v; },
    async setBlob(uid, k, v) { await exec('INSERT INTO blobs(uid,k,v) VALUES(?,?,?) ON CONFLICT(uid,k) DO UPDATE SET v=excluded.v', [uid, k, v]); },
    // --- nomes únicos (V2.1) ---
    // claimName: registra o nome para o uid; se outro uid já tem, lança
    // erro com nameTaken=true. Idempotente para o mesmo uid (retry seguro).
    async claimName(norm, uid, kind) {
      const owner = await one('SELECT uid FROM names WHERE norm=? AND kind=?', [norm, kind]);
      if (owner) {
        if (owner.uid === uid) return true;
        throw Object.assign(new Error('nameTaken'), { nameTaken: true });
      }
      try { await exec('INSERT INTO names(norm,kind,uid) VALUES(?,?,?)', [norm, kind, uid]); }
      catch (e) {
        if (/unique|23505/i.test(e.message || '') || e.code === '23505') throw Object.assign(new Error('nameTaken'), { nameTaken: true });
        throw e;
      }
      return true;
    },
    async releaseName(norm, kind) { await exec('DELETE FROM names WHERE norm=? AND kind=?', [norm, kind]); },
    // renameName: troca o nome do uid de forma atômica (transação).
    async renameName(oldNorm, newNorm, uid, kind) {
      return tx(async x => {
        const owner = (await x('SELECT uid FROM names WHERE norm=? AND kind=?', [newNorm, kind])).rows[0];
        if (owner && owner.uid !== uid) throw Object.assign(new Error('nameTaken'), { nameTaken: true });
        await x('DELETE FROM names WHERE norm=? AND kind=? AND uid=?', [oldNorm, kind, uid]);
        await x('INSERT INTO names(norm,kind,uid) VALUES(?,?,?)', [newNorm, kind, uid]);
      });
    },
    async listNames(kind) { return (await exec('SELECT norm, uid FROM names WHERE kind=?', [kind])).rows; },
    async delBlobs(uid, prefix) { await exec('DELETE FROM blobs WHERE uid=? AND k LIKE ?', [uid, prefix.replace(/[%_]/g, '') + '%']); },
    async addReset(h, uid, exp) { await exec('INSERT INTO resets(h,uid,exp) VALUES(?,?,?)', [h, uid, exp]); },
    async takeReset(h) {
      return tx(async x => {
        const r = (await x('SELECT uid, exp FROM resets WHERE h=?', [h])).rows[0];
        if (!r) return null;
        await x('DELETE FROM resets WHERE h=?', [h]);
        return r.exp > new Date().toISOString() ? r.uid : null;
      });
    },
    deleteAccount(uid) {
      return tx(async x => { for (const t of ['chars', 'ledger', 'blobs', 'resets']) await x(`DELETE FROM ${t} WHERE uid=?`, [uid]); await x('DELETE FROM names WHERE uid=?', [uid]); await x('DELETE FROM users WHERE id=?', [uid]); });
    }
  };
}
module.exports = { open };
