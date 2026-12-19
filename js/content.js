/* Content rendering for the student app: bilingual text, images, formulas, and video links.
   Text is inserted with textContent only. Image and video links must be https; videos are embedded only for YouTube and Vimeo,
   other links are shown as plain links. Works in the browser (window.OCContent) and in Node tests (module.exports). */
(function (root) {
  'use strict';

  var HTTPS_RE = /^https:\/\/[A-Za-z0-9._~:\/?#\[\]@!$&()*+,;=%-]{4,500}$/;

  function safeHttps(u) { return typeof u === 'string' && HTTPS_RE.test(u) ? u : ''; }

  function hostOf(u) {
    var m = /^https:\/\/([^\/?#]+)/.exec(u);
    return m ? m[1].toLowerCase() : '';
  }

  // Embed URL for YouTube and Vimeo links, or '' when the link should be shown as a plain link.
  function embedUrl(u) {
    u = safeHttps(u);
    if (!u) return '';
    var host = hostOf(u), m;
    if (host === 'youtu.be') {
      m = /^https:\/\/youtu\.be\/([A-Za-z0-9_-]{6,20})/.exec(u);
      return m ? 'https://www.youtube-nocookie.com/embed/' + m[1] : '';
    }
    if (host === 'www.youtube.com' || host === 'youtube.com' || host === 'm.youtube.com') {
      m = /[?&]v=([A-Za-z0-9_-]{6,20})/.exec(u) || /\/embed\/([A-Za-z0-9_-]{6,20})/.exec(u);
      return m ? 'https://www.youtube-nocookie.com/embed/' + m[1] : '';
    }
    if (host === 'vimeo.com' || host === 'player.vimeo.com') {
      m = /\/(\d{5,12})(?:[\/?#]|$)/.exec(u);
      return m ? 'https://player.vimeo.com/video/' + m[1] : '';
    }
    return '';
  }

  // The text in one language. Falls back to Arabic when the English is missing (older content).
  function pick(block, lang) {
    if (block === null || block === undefined) return '';
    if (typeof block === 'string') return block;
    if (typeof block !== 'object') return '';
    var v = lang === 'en' ? block.en : block.ar;
    return String(v || block.ar || block.en || '');
  }

  // Solution steps in one language, with the same fallback.
  function pickList(sol, lang) {
    if (Array.isArray(sol)) return sol.slice();
    if (!sol || typeof sol !== 'object') return [];
    var list = lang === 'en' ? sol.en : sol.ar;
    return Array.isArray(list) && list.length ? list.slice() : (Array.isArray(sol.ar) ? sol.ar.slice() : []);
  }

  // ---------- DOM builders (browser only) ----------
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      n.setAttribute(k, v);
    });
    (kids || []).forEach(function (c) {
      if (c === null || c === undefined || c === false) return;
      n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return n;
  }

  function imageNode(url, alt) {
    var src = safeHttps(url);
    if (!src) return null;
    return el('img', { src: src, alt: alt || '', loading: 'lazy', referrerpolicy: 'no-referrer', style: 'max-width:100%;height:auto;border-radius:8px' });
  }

  function textNode(text, lang, cls) {
    if (!text) return null;
    return el('p', { class: cls || '', lang: lang, dir: lang === 'en' ? 'ltr' : 'rtl' }, [text]);
  }

  // Bilingual block (stem or choice): text, image, formula. Returns an array of nodes.
  function blockNodes(block, lang, cls) {
    var out = [];
    var text = pick(block, lang);
    var t = textNode(text, lang, cls);
    if (t) out.push(t);
    if (block && typeof block === 'object') {
      var img = imageNode(block.img, text);
      if (img) out.push(img);
      if (block.formula) out.push(el('p', { dir: 'ltr', class: 'muted', style: 'font-family:monospace' }, [String(block.formula)]));
    }
    return out;
  }

  // One content section from content/sections.json.
  function sectionNode(sec, lang) {
    var kids = [el('h3', { style: 'margin:0 0 6px' }, [pick(sec.title, lang)])];
    if (sec.type === 'text') {
      kids.push(textNode(pick(sec.body, lang), lang));
    } else if (sec.type === 'image') {
      var img = imageNode(sec.img, pick(sec.caption, lang) || pick(sec.title, lang));
      if (img) kids.push(img);
      kids.push(textNode(pick(sec.caption, lang), lang, 'muted'));
    } else if (sec.type === 'video') {
      var embed = embedUrl(sec.url);
      if (embed) {
        kids.push(el('iframe', {
          src: embed, title: pick(sec.title, lang), loading: 'lazy', width: '100%', height: '315',
          style: 'border:0;max-width:100%', allowfullscreen: 'allowfullscreen',
          referrerpolicy: 'strict-origin-when-cross-origin'
        }));
      } else if (safeHttps(sec.url)) {
        kids.push(el('a', { href: safeHttps(sec.url), target: '_blank', rel: 'noopener noreferrer' }, [lang === 'en' ? 'Open video' : 'فتح الفيديو']));
      }
      kids.push(textNode(pick(sec.caption, lang), lang, 'muted'));
    } else if (sec.type === 'formula') {
      kids.push(el('p', { dir: 'ltr', style: 'font-family:monospace;font-size:1.1em' }, [String(sec.formula || '')]));
      var fi = imageNode(sec.img, pick(sec.note, lang));
      if (fi) kids.push(fi);
      kids.push(textNode(pick(sec.note, lang), lang, 'muted'));
    }
    return el('section', { class: 'card', 'aria-label': pick(sec.title, lang) }, kids.filter(Boolean));
  }

  var api = {
    safeHttps: safeHttps,
    embedUrl: embedUrl,
    pick: pick,
    pickList: pickList,
    blockNodes: blockNodes,
    sectionNode: sectionNode
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.OCContent = api;
})(typeof self !== 'undefined' ? self : this);
