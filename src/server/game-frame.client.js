// 記事ページ(iframe)の中で動くスクリプト。親のゲーム画面とは postMessage だけでやり取りする。
// サーバーがこのファイルの中身をそのまま埋め込む（NAMESPACES はサーバーが先頭で定義する）。
(function () {
  var post = function (msg) { window.parent.postMessage(msg, '*'); };
  var blocked = {};
  NAMESPACES.forEach(function (n) { blocked[n.toLowerCase()] = true; });

  function clean(raw) {
    var t = raw;
    try { t = decodeURIComponent(raw); } catch (e) { /* 生の「%」を含む記事名 */ }
    t = t.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
    return t ? t.charAt(0).toUpperCase() + t.slice(1) : t;
  }

  // 日本語版Wikipediaの記事へのリンクなら記事名を返す。他言語版・姉妹サイト・特別ページは null
  function articleOf(a) {
    try {
      var url = new URL(a.href);
      if (url.hostname !== 'ja.wikipedia.org' && url.hostname !== 'ja.m.wikipedia.org') return null;
      if (url.pathname.indexOf('/wiki/') !== 0 || url.search) return null;
      var title = clean(url.pathname.slice(6));
      var colon = title.indexOf(':');
      if (!title || title === 'メインページ') return null;
      if (colon > 0 && blocked[title.slice(0, colon).trim().toLowerCase()]) return null;
      return title;
    } catch (e) {
      return null;
    }
  }

  var conf = window.RLCONF || {};
  var current = conf.wgTitle || (document.title || '').replace(/ - Wikipedia.*$/, '');
  post({ type: 'WIKI_PAGE_INFO', title: current });

  // ---- リンクの操作 ----
  function onActivate(e) {
    var a = e.target.closest && e.target.closest('a');
    if (!a) return;
    e.preventDefault();
    var href = a.getAttribute('href');
    if (!href) return;
    if (href.charAt(0) === '#') {
      var id = href.slice(1);
      try { id = decodeURIComponent(id); } catch (err) { /* そのまま探す */ }
      var el = document.getElementById(id);
      if (el) el.scrollIntoView();
      return;
    }
    var title = articleOf(a);
    if (title) post({ type: 'WIKI_LINK_CLICK', title: title });
    else post({ type: 'WIKI_LINK_BLOCKED' });
  }
  document.addEventListener('click', onActivate);
  // ホイールクリックで新しいタブに開く抜け道をふさぐ
  document.addEventListener('auxclick', function (e) { if (e.button === 1) onActivate(e); });
  document.addEventListener('contextmenu', function (e) {
    if (e.target.closest && e.target.closest('a')) e.preventDefault();
  });

  // ---- スクロールとカーソルの共有 ----
  function throttled(fn) {
    var waiting = false;
    return function (e) {
      if (waiting) return;
      waiting = true;
      window.requestAnimationFrame(function () { waiting = false; fn(e); });
    };
  }
  var syncing = false;
  var syncTimer;
  window.addEventListener('scroll', throttled(function () {
    if (!syncing) post({ type: 'WIKI_SCROLL', scrollY: window.scrollY });
  }));
  var sendCursor = throttled(function (p) {
    post({ type: 'WIKI_CURSOR', x: p.x / window.innerWidth, y: p.y / window.innerHeight });
  });
  window.addEventListener('mousemove', function (e) { sendCursor({ x: e.clientX, y: e.clientY }); });
  window.addEventListener('touchmove', function (e) {
    if (e.touches.length) sendCursor({ x: e.touches[0].clientX, y: e.touches[0].clientY });
  }, { passive: true });

  // ---- ヒント: リンクを探して光らせる ----
  function isShown(el) { return el.getClientRects().length > 0; }
  function reveal(el) {
    for (var p = el; p && p !== document.body; p = p.parentElement) {
      p.classList.remove('mw-collapsed');
      if (p.tagName === 'DETAILS') p.open = true;
      if (getComputedStyle(p).display === 'none') p.style.setProperty('display', p.tagName === 'TR' ? 'table-row' : 'block', 'important');
    }
  }
  function highlight(candidates) {
    document.querySelectorAll('a.ws-hint').forEach(function (a) { a.classList.remove('ws-hint'); });
    // 保護マークなども .mw-parser-output を持つため、本文の入れ物で探す
    var root = document.getElementById('mw-content-text') || document.body;
    var byTitle = {};
    root.querySelectorAll('a[href]').forEach(function (a) {
      var t = articleOf(a);
      if (t) (byTitle[t] = byTitle[t] || []).push(a);
    });
    // 本文 → 下部のナビ表 → 折りたたみの中、の順で見つけやすいものを選ぶ
    var ranks = [
      function (a) { return isShown(a) && !a.closest('.navbox, .reflist, .hatnote, .metadata'); },
      isShown,
      function () { return true; },
    ];
    for (var r = 0; r < ranks.length; r++) {
      for (var c = 0; c < candidates.length; c++) {
        for (var n = 0; n < candidates[c].names.length; n++) {
          var found = (byTitle[clean(candidates[c].names[n])] || []).filter(ranks[r])[0];
          if (!found) continue;
          reveal(found);
          found.classList.add('ws-hint');
          // 画像の読み込みで位置がずれても見失わないよう、少し待ってもう一度合わせる
          found.scrollIntoView({ block: 'center' });
          setTimeout(function () { found.scrollIntoView({ block: 'center' }); }, 500);
          post({ type: 'HINT_RESULT', title: candidates[c].title, label: (found.textContent || '').trim(), left: candidates[c].left });
          return;
        }
      }
    }
    post({ type: 'HINT_RESULT', title: null });
  }

  window.addEventListener('message', function (e) {
    var d = e.data || {};
    if (d.type === 'SYNC_SCROLL') {
      syncing = true;
      window.scrollTo({ top: d.scrollY, behavior: 'smooth' });
      clearTimeout(syncTimer);
      syncTimer = setTimeout(function () { syncing = false; }, 250);
    } else if (d.type === 'GET_RANDOM_LINK') {
      var titles = Array.prototype.map.call(document.links, articleOf).filter(function (t) {
        return t && t !== current && t !== clean(d.currentTitle || '');
      });
      post({ type: 'RANDOM_LINK_RESULT', title: titles.length ? titles[Math.floor(Math.random() * titles.length)] : null });
    } else if (d.type === 'HIGHLIGHT_LINKS') {
      highlight(d.candidates || []);
    }
  });

  // ---- 常駐タイトルバーと目次 ----
  var bar = document.createElement('div');
  bar.id = 'ws-bar';
  var btn = document.createElement('button');
  btn.id = 'ws-toc-btn';
  btn.type = 'button';
  btn.textContent = '目次';
  var ttl = document.createElement('span');
  ttl.className = 'ws-ttl';
  ttl.textContent = current;
  bar.appendChild(btn);
  bar.appendChild(ttl);

  var toc = document.createElement('nav');
  toc.id = 'ws-toc';
  toc.hidden = true;
  document.querySelectorAll('.mw-parser-output h2, .mw-parser-output h3').forEach(function (h) {
    var head = h.querySelector('.mw-headline') || h;
    var id = h.id || head.id;
    var text = (head.textContent || '').replace(/\[.*?\]/g, '').trim();
    if (!id || !text) return;
    var a = document.createElement('a');
    a.setAttribute('href', '#' + encodeURIComponent(id));
    a.textContent = text;
    if (h.tagName === 'H3') a.className = 'lv3';
    toc.appendChild(a);
  });
  if (!toc.children.length) {
    var empty = document.createElement('div');
    empty.className = 'ws-toc-empty';
    empty.textContent = 'このページに目次はありません';
    toc.appendChild(empty);
  }
  document.body.appendChild(bar);
  document.body.appendChild(toc);
  document.addEventListener('click', function (e) {
    if (e.target === btn) toc.hidden = !toc.hidden;
    else if (!toc.hidden && (e.target.tagName === 'A' || !toc.contains(e.target))) toc.hidden = true;
  });
})();
