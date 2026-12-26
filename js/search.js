/* Lumen local search — reads Hexo's search.xml, ranks title + body matches,
   and highlights terms with DOM nodes (never with raw injected HTML). */
(function () {
  'use strict';

  var rootEl = document.querySelector('[data-search-root]');
  if (!rootEl) return;

  var input = document.getElementById('search-input');
  var form = document.getElementById('search-form');
  var resultsEl = document.getElementById('search-results');
  var statusEl = document.getElementById('search-status');
  var emptyEl = document.getElementById('search-empty');
  if (!input || !resultsEl || !statusEl) return;

  var root = document.body.getAttribute('data-root') || '/';
  var searchPath = document.body.getAttribute('data-search-path') || joinRoot('search.xml');
  var entries = null;
  var indexPromise = null;
  var indexError = false;
  var debounceTimer = 0;
  var searchSerial = 0;

  function joinRoot(url) {
    if (!url || /^(?:[a-z]+:|\/\/|#)/i.test(url)) return url;
    return root.replace(/\/+$/, '') + '/' + url.replace(/^\/+/, '');
  }

  function resolveUrl(url) {
    url = String(url || '').trim();
    if (/^https?:\/\//i.test(url)) return url;
    if (root !== '/' && url.indexOf(root) === 0) return url;
    return joinRoot(url);
  }

  function normalize(text) {
    var value = String(text || '');
    if (value.normalize) value = value.normalize('NFKC');
    return value.toLowerCase();
  }

  function cleanIndexText(text) {
    var value = String(text || '')
      .replace(/<figure[\s\S]*?<\/figure>/gi, ' ')
      .replace(/<pre[\s\S]*?<\/pre>/gi, ' ')
      .replace(/<div[^>]*class="[^"]*mermaid[^"]*"[^>]*>[\s\S]*?<\/div>/gi, ' ')
      .replace(/<[^>]*>/g, ' ')
      .replace(/&nbsp;|&#160;/gi, ' ')
      .replace(/&quot;|&#34;/gi, '"')
      .replace(/&apos;|&#39;/gi, "'")
      .replace(/&lt;|&#60;/gi, '<')
      .replace(/&gt;|&#62;/gi, '>')
      .replace(/&amp;/gi, '&');
    return value
      .replace(/\[toc\]/ig, ' ')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
      .replace(/https?:\/\/\S+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function escapeRegExp(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function countOccurrences(haystack, needle) {
    if (!needle) return 0;
    var count = 0;
    var from = 0;
    var index;
    while ((index = haystack.indexOf(needle, from)) !== -1 && count < 50) {
      count += 1;
      from = index + needle.length;
    }
    return count;
  }

  function tokenize(query) {
    return normalize(query).trim().split(/\s+/).filter(Boolean).slice(0, 8);
  }

  function loadIndex() {
    if (entries) return Promise.resolve(entries);
    if (indexPromise) return indexPromise;
    indexPromise = fetch(searchPath, { credentials: 'same-origin' })
      .then(function (response) {
        if (!response.ok) throw new Error('Search index returned ' + response.status);
        return response.text();
      })
      .then(function (xmlText) {
        var documentXml = new DOMParser().parseFromString(xmlText, 'application/xml');
        if (documentXml.querySelector('parsererror')) throw new Error('Search index is not valid XML');
        var nodes = Array.prototype.slice.call(documentXml.getElementsByTagName('entry'));
        entries = nodes.map(function (node) {
          function text(tag) {
            var found = node.getElementsByTagName(tag)[0];
            return found ? found.textContent : '';
          }
          var title = cleanIndexText(text('title'));
          var content = cleanIndexText(text('content'));
          var linkNode = node.getElementsByTagName('url')[0] || node.getElementsByTagName('link')[0];
          var url = linkNode ? (linkNode.textContent || linkNode.getAttribute('href') || '') : '';
          return {
            title: title || '未命名手记',
            content: content,
            url: resolveUrl(url),
            titleNorm: normalize(title),
            contentNorm: normalize(content)
          };
        });
        return entries;
      })
      .catch(function (error) {
        indexError = true;
        indexPromise = null;
        throw error;
      });
    return indexPromise;
  }

  function makeSnippet(content, contentNorm, terms) {
    if (!content) return '';
    var first = -1;
    terms.forEach(function (term) {
      var found = contentNorm.indexOf(term);
      if (found !== -1 && (first === -1 || found < first)) first = found;
    });
    var clean = content.replace(/\s+/g, ' ').trim();
    if (first === -1) return clean.length > 148 ? clean.slice(0, 148) + '…' : clean;
    // normalized and raw strings are identical in length for the content we index
    var safeFirst = Math.min(first, Math.max(0, clean.length - 1));
    var start = Math.max(0, safeFirst - 34);
    var end = Math.min(clean.length, safeFirst + 126);
    return (start > 0 ? '…' : '') + clean.slice(start, end) + (end < clean.length ? '…' : '');
  }

  function appendHighlighted(parent, text, terms) {
    if (!text) return;
    var ordered = terms.slice().sort(function (a, b) { return b.length - a.length; });
    var pattern;
    try {
      pattern = new RegExp('(' + ordered.map(escapeRegExp).join('|') + ')', 'gi');
    } catch (error) {
      parent.textContent = text;
      return;
    }
    var lastIndex = 0;
    var match;
    while ((match = pattern.exec(text))) {
      if (match[0] === '') { pattern.lastIndex += 1; continue; }
      if (match.index > lastIndex) parent.appendChild(document.createTextNode(text.slice(lastIndex, match.index)));
      var mark = document.createElement('mark');
      mark.textContent = match[0];
      parent.appendChild(mark);
      lastIndex = match.index + match[0].length;
    }
    if (lastIndex < text.length) parent.appendChild(document.createTextNode(text.slice(lastIndex)));
  }

  function search(query) {
    var terms = tokenize(query);
    if (!terms.length || !entries) return [];
    var queryNorm = normalize(query).trim();
    var results = [];

    entries.forEach(function (entry) {
      var titleHits = 0;
      var contentHits = 0;
      var allTermsFound = true;

      terms.forEach(function (term) {
        var inTitle = entry.titleNorm.indexOf(term) !== -1;
        var inContent = entry.contentNorm.indexOf(term) !== -1;
        if (!inTitle && !inContent) {
          allTermsFound = false;
          return;
        }
        if (inTitle) titleHits += countOccurrences(entry.titleNorm, term);
        if (inContent) contentHits += countOccurrences(entry.contentNorm, term);
      });

      if (!allTermsFound) return;

      var score = titleHits * 9 + Math.min(contentHits, 14);
      if (entry.titleNorm === queryNorm) score += 36;
      else if (entry.titleNorm.indexOf(queryNorm) !== -1) score += 14;
      else if (entry.contentNorm.indexOf(queryNorm) !== -1) score += 4;
      score += Math.min(entry.title.length, 60) * 0.01;

      results.push({ entry: entry, score: score, matchedTerms: terms });
    });

    results.sort(function (a, b) { return b.score - a.score || a.entry.title.localeCompare(b.entry.title, 'zh-Hans-CN'); });
    return results;
  }

  function arrowSvg() {
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 20 20');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.5');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    var path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', 'M5 15 15 5M7 5h8v8');
    svg.appendChild(path);
    return svg;
  }

  function clearResults() {
    while (resultsEl.firstChild) resultsEl.removeChild(resultsEl.firstChild);
  }

  function renderResults(results, terms, query) {
    clearResults();
    if (emptyEl) emptyEl.hidden = true;

    if (!results.length) {
      var empty = document.createElement('div');
      empty.className = 'search-no-results';
      var title = document.createElement('h2');
      title.className = 'search-no-results__title';
      title.textContent = '没有找到相关手记';
      var text = document.createElement('p');
      text.className = 'search-no-results__text';
      text.textContent = '试试更短的关键词、换一种说法，或者检查一下是否有错别字。';
      empty.appendChild(title);
      empty.appendChild(text);
      resultsEl.appendChild(empty);
      statusEl.textContent = '没有找到与“' + query + '”相关的手记 · 共检索 ' + entries.length + ' 篇';
      return;
    }

    var list = document.createElement('div');
    list.className = 'search-result-list';

    results.forEach(function (result) {
      var entry = result.entry;
      var article = document.createElement('article');
      article.className = 'search-result';

      var main = document.createElement('div');
      main.className = 'search-result__main';

      var meta = document.createElement('p');
      meta.className = 'search-result__meta';
      meta.appendChild(document.createTextNode('手记'));
      var dot = document.createElement('i');
      dot.textContent = '·';
      meta.appendChild(dot);
      meta.appendChild(document.createTextNode('标题与正文匹配'));
      main.appendChild(meta);

      var title = document.createElement('h2');
      title.className = 'search-result__title';
      var titleLink = document.createElement('a');
      titleLink.href = entry.url;
      appendHighlighted(titleLink, entry.title, terms);
      title.appendChild(titleLink);
      main.appendChild(title);

      var snippet = document.createElement('p');
      snippet.className = 'search-result__snippet';
      appendHighlighted(snippet, makeSnippet(entry.content, entry.contentNorm, terms), terms);
      main.appendChild(snippet);

      var arrow = document.createElement('a');
      arrow.className = 'search-result__arrow';
      arrow.href = entry.url;
      arrow.setAttribute('aria-label', '阅读《' + entry.title + '》');
      arrow.appendChild(arrowSvg());

      article.appendChild(main);
      article.appendChild(arrow);
      list.appendChild(article);
    });

    resultsEl.appendChild(list);
    statusEl.textContent = '找到 ' + results.length + ' 篇与“' + query + '”相关的手记 · 共检索 ' + entries.length + ' 篇';
  }

  function updateUrl(query) {
    if (!window.history || !window.history.replaceState) return;
    var url = new URL(window.location.href);
    if (query.trim()) url.searchParams.set('q', query.trim());
    else url.searchParams.delete('q');
    window.history.replaceState(null, '', url.href);
  }

  function run(rawQuery) {
    var query = String(rawQuery || '').trim();
    updateUrl(query);

    if (!query) {
      clearResults();
      statusEl.textContent = '';
      if (emptyEl) emptyEl.hidden = false;
      return;
    }

    if (!entries) {
      clearResults();
      if (emptyEl) emptyEl.hidden = true;
      statusEl.textContent = '正在打开本地索引…';
      loadIndex().then(function () {
        if (input.value.trim() === query) run(query);
      }).catch(function () {
        if (input.value.trim() === query) {
          statusEl.textContent = '搜索索引加载失败，请刷新页面后重试。';
          clearResults();
        }
      });
      return;
    }

    var serial = ++searchSerial;
    var terms = tokenize(query);
    var found = search(query);
    if (serial !== searchSerial) return;
    renderResults(found, terms, query);
  }

  var initial = new URLSearchParams(window.location.search).get('q') || '';
  if (initial) input.value = initial;

  if (form) {
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      window.clearTimeout(debounceTimer);
      run(input.value);
    });
  }

  input.addEventListener('input', function () {
    window.clearTimeout(debounceTimer);
    debounceTimer = window.setTimeout(function () { run(input.value); }, 110);
  });

  Array.prototype.forEach.call(document.querySelectorAll('[data-search-suggestion]'), function (button) {
    button.addEventListener('click', function () {
      input.value = button.getAttribute('data-search-suggestion') || '';
      input.focus();
      run(input.value);
    });
  });

  document.addEventListener('keydown', function (event) {
    if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
    var active = document.activeElement;
    if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable)) return;
    event.preventDefault();
    input.focus();
    input.select();
  });

  // Preload the small local index so the first keystroke feels immediate.
  if (initial) run(initial);
  else {
    if (emptyEl) emptyEl.hidden = false;
    loadIndex().catch(function () {});
  }
})();
