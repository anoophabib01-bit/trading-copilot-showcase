'use strict';
// 2026-11-01: V3 compiled its screens inside the browser with a 3 MB Babel on every
// open, which froze the page for about 2 seconds. The server now compiles once and
// the page gets plain scripts. The .html and .jsx sources stay exactly as they are.
// If anything here fails the caller sends the original page, which still works.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { writeAtomic } = require('../atomic-write');

const DESIGN = path.join(__dirname, '..', 'renderer', 'design');
// PP_V3_CACHE (stage 3 E4a, 2026-11-29): the cloud desk image precompiles every screen at build time into
// /desk/v3-cache (scripts/v3-precompile.js) so the first open after a wake skips the 3 MB Babel. os.tmpdir() is
// empty after every wake. A key missing from the folder still compiles here exactly as before.
const CACHE_DIR = process.env.PP_V3_CACHE || path.join(os.tmpdir(), 'payoutpartner-v3-cache');
const memory = new Map();
let babel = null;

const hash = (text) => crypto.createHash('sha1').update(text).digest('hex').slice(0, 12);

function compileSource(source) {
  const key = hash(source);
  if (memory.has(key)) return { key, code: memory.get(key) };
  const file = path.join(CACHE_DIR, key + '.js');
  let code = null;
  try { code = fs.readFileSync(file, 'utf8'); } catch (e) { /* first run for this version */ }
  if (code === null) {
    if (!babel) babel = require(path.join(DESIGN, 'vendor', 'babel.min.js'));
    code = babel.transform(source, { presets: ['react'], sourceType: 'script' }).code;
    try { fs.mkdirSync(CACHE_DIR, { recursive: true }); writeAtomic(file, code); } catch (e) { /* memory still has it */ }
  }
  memory.set(key, code);
  return { key, code };
}

function compileFile(fp) { return compileSource(fs.readFileSync(fp, 'utf8')); }

// Rewrites one page: JSX tags become compiled scripts, Babel is dropped, React moves
// to its production build, and files that rarely change get a content version.
function optimizePage(html, pageDir) {
  let out = html.replace(/<script type="text\/babel" src="([^"]+)"><\/script>/g, (all, src) => {
    return '<script src="' + src + '?c=' + compileFile(path.join(pageDir, src)).key + '"></script>';
  });
  out = out.replace(/<script type="text\/babel">([\s\S]*?)<\/script>/g, (all, body) => {
    return '<script>' + compileSource(body).code.replace(/<\/script/gi, '<\\/script') + '</script>';
  });
  if (out.includes('text/babel')) throw new Error('a Babel script was left in the page');
  out = out.replace(/<script src="[^"]*vendor\/babel\.min\.js"><\/script>\s*/, '');
  out = out.replace(/vendor\/(react(?:-dom)?)\.development\.js/g, (all, name) => 'vendor/' + name + '.production.min.js');
  return out.replace(/(?:src|href)="(\.\.\/\.\.\/[^"?]+\.(?:js|css))"/g, (all, rel) => {
    const version = hash(fs.readFileSync(path.join(pageDir, rel)));
    return all.slice(0, -1) + '?v=' + version + '"';
  });
}

module.exports = { compileFile, compileSource, optimizePage, hash, CACHE_DIR };
