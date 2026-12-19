/* Offline outbox: actions made without a connection are stored here and sent in order when the network returns.
   send(item) must resolve when the server has accepted or finally refused the item (for example "already submitted"),
   and must throw { network: true } when there is no connection (the flush then stops and keeps the rest).
   Any other error counts as a failed try; after MAX_ATTEMPTS the item is dropped and reported. */
(function (root) {
  'use strict';
  var MAX_ATTEMPTS = 5;

  function createQueue(store, name) {
    function load() {
      try {
        var v = JSON.parse(store.getItem(name) || '[]');
        return Array.isArray(v) ? v : [];
      } catch (e) { return []; }
    }
    function save(list) { store.setItem(name, JSON.stringify(list)); }

    return {
      list: load,
      add: function (item) {
        // one entry per key: a newer submission for the same attempt replaces the older one
        var list = load().filter(function (x) { return x.key !== item.key; });
        list.push(Object.assign({ attempts: 0 }, item));
        save(list);
      },
      remove: function (key) {
        save(load().filter(function (x) { return x.key !== key; }));
      },
      flush: function (send) {
        var list = load(), keep = [], dropped = [], processed = [], sent = 0, stop = false;
        var chain = Promise.resolve();
        list.forEach(function (item) {
          processed.push(item.key);
          chain = chain.then(function () {
            if (stop) { keep.push(item); return; }
            return Promise.resolve().then(function () { return send(item); }).then(
              function () { sent++; },
              function (e) {
                if (e && e.network) { stop = true; keep.push(item); return; }
                var attempts = (item.attempts || 0) + 1;
                if (attempts >= MAX_ATTEMPTS) dropped.push(item);
                else keep.push(Object.assign({}, item, { attempts: attempts, lastError: String((e && e.code) || 'error') }));
              });
          });
        });
        return chain.then(function () {
          // keep anything added while the flush was running
          var current = load().filter(function (x) { return processed.indexOf(x.key) < 0; });
          save(keep.concat(current));
          return { sent: sent, remaining: keep.length, dropped: dropped };
        });
      }
    };
  }

  var api = { createQueue: createQueue, MAX_ATTEMPTS: MAX_ATTEMPTS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.OCOffline = api;
})(typeof self !== 'undefined' ? self : this);
