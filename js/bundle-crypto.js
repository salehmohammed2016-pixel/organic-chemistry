/* Exam bundle encryption (AES-256-GCM, WebCrypto).
   The SAME file is used by the student site (GitHub Pages) and, copied inside BundleCrypto.html, by the teacher panel.
   tests/site.test.js fails if the two copies differ. */
(function (root) {
  'use strict';
  var enc = new TextEncoder();
  var dec = new TextDecoder();

  function toB64(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s);
  }

  function fromB64(b64) {
    var s = atob(b64);
    var out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }

  // Returns the bundle to upload to GitHub, plus the key that the server releases when a student starts.
  async function encryptBundle(obj) {
    var raw = crypto.getRandomValues(new Uint8Array(32));
    var key = await crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt']);
    var iv = crypto.getRandomValues(new Uint8Array(12));
    var ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, enc.encode(JSON.stringify(obj)));
    return { keyB64: toB64(raw), bundle: { v: 1, iv: toB64(iv), ct: toB64(new Uint8Array(ct)) } };
  }

  // Throws if the key is wrong or the ciphertext was changed (GCM authentication).
  async function decryptBundle(bundle, keyB64) {
    if (!bundle || bundle.v !== 1) throw new Error('bundle version');
    var raw = fromB64(keyB64);
    if (raw.length !== 32) throw new Error('bad key');
    var key = await crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['decrypt']);
    var pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(bundle.iv) }, key, fromB64(bundle.ct));
    return JSON.parse(dec.decode(pt));
  }

  var api = { encryptBundle: encryptBundle, decryptBundle: decryptBundle, toB64: toB64, fromB64: fromB64 };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.OCBundle = api;
})(typeof self !== 'undefined' ? self : this);
