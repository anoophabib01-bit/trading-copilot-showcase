// Where the trader was (Anoop, 2026-11-19): "every time a user faces a power cut or restarts the desk they should
// land at the same page where they left off ... for the whole website and web app, and in future."
//
// A desk is a tool someone works in for hours. A power cut, a Windows restart, a cloud desk going to sleep and
// waking, or just closing the window should not cost them their place: they come back to the screen they were on.
//
// WHERE IT IS KEPT: the browser's own localStorage, per desk. Two desks (futures on one port, forex on another)
// are different origins, so each remembers its own place with no extra work. It is a per-viewer convenience, never
// state anything else reads, so every call is wrapped: a private window, cleared site data or a blocked store
// throws on access, and a desk must still open.
//
// THE ORDER THAT DECIDES THE SCREEN, and why:
//   1. an explicit ?tab= in the address  — someone asked for THAT screen (the "New window" button, a link Jessi
//      sent, a bookmark). An explicit request must always beat a remembered one.
//   2. the remembered screen             — they were working here.
//   3. the home screen                   — a first visit.
//
// A screen name is only accepted if the app still has a screen by that name, so a remembered tab from an older
// build (or anything a person typed into the address bar) cannot leave someone on a blank page.
(function (root) {
  'use strict';
  var KEY = 'pp.lastPlace';

  function read(key) { try { return root.localStorage.getItem(key || KEY); } catch (e) { return null; } }
  function write(key, value) { try { root.localStorage.setItem(key || KEY, value); } catch (e) { /* per-viewer only */ } }

  // The screen to open. `isKnown` is asked about the remembered and requested names alike; without it, any name
  // passes, which is why every caller here supplies one.
  function openAt(opts) {
    var o = opts || {};
    var known = typeof o.isKnown === 'function' ? o.isKnown : function () { return true; };
    var asked = o.asked ? String(o.asked) : '';
    if (asked && known(asked)) return asked;
    var last = read(o.key);
    if (last && known(last)) return last;
    return o.home;
  }

  // Called whenever the trader changes screen. Writing the home screen matters as much as any other: someone who
  // deliberately went back to chat should land in chat, not on whatever they looked at before it.
  function remember(screen, key) {
    if (screen) write(key, String(screen));
  }

  var api = { openAt: openAt, remember: remember, KEY: KEY };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PPLastPlace = api;
}(typeof window !== 'undefined' ? window : globalThis));
