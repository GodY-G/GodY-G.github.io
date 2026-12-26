/* Lumen theme — site interactions (navigation, reveals, post tools, mermaid). */
(function () {
  'use strict';

  var root = document.body.getAttribute('data-root') || '/';
  var reduceQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  var prefersReduced = reduceQuery.matches;
  var updateTocActive = function () {};

  function $(selector, context) { return (context || document).querySelector(selector); }
  function $$(selector, context) { return Array.prototype.slice.call((context || document).querySelectorAll(selector)); }
  function joinRoot(url) {
    if (!url || /^(?:[a-z]+:|\/\/|#)/i.test(url)) return url;
    return root.replace(/\/+$/, '') + '/' + url.replace(/^\/+/, '');
  }

  document.body.classList.add('is-loaded');
  if (reduceQuery.addEventListener) {
    reduceQuery.addEventListener('change', function (event) { prefersReduced = event.matches; });
  } else if (reduceQuery.addListener) {
    reduceQuery.addListener(function (event) { prefersReduced = event.matches; });
  }

  /* ---------------------------------------------------------------------
     Header + mobile menu
     --------------------------------------------------------------------- */
  var header = document.getElementById('site-header');
  var isHome = document.body.classList.contains('page-home');
  var menuToggle = $('.menu-toggle');
  var mobileMenu = document.getElementById('mobile-menu');
  var menuOpen = false;

  function setMenu(open, restoreFocus) {
    if (!mobileMenu || !menuToggle) return;
    menuOpen = open;
    document.body.classList.toggle('menu-open', open);
    mobileMenu.classList.toggle('is-open', open);
    mobileMenu.setAttribute('aria-hidden', open ? 'false' : 'true');
    mobileMenu.inert = !open;
    menuToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    menuToggle.setAttribute('aria-label', open ? '关闭菜单' : '打开菜单');
    document.documentElement.style.overflow = open ? 'hidden' : '';
    if (open) {
      var first = mobileMenu.querySelector('a');
      if (first) window.setTimeout(function () { first.focus(); }, 120);
    } else if (restoreFocus) {
      menuToggle.focus();
    }
  }

  if (menuToggle && mobileMenu) {
    menuToggle.addEventListener('click', function () { setMenu(!menuOpen, false); });
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && menuOpen) {
        setMenu(false, true);
      }
    });
    $$('.mobile-menu__link', mobileMenu).forEach(function (link) {
      link.addEventListener('click', function () { setMenu(false, false); });
    });
    window.addEventListener('resize', function () {
      if (window.innerWidth > 960 && menuOpen) setMenu(false, false);
    });
  }

  /* ---------------------------------------------------------------------
     Scroll progress, header state, back to top
     --------------------------------------------------------------------- */
  var backToTop = $('[data-back-to-top]');
  var scrollScheduled = false;

  function onScrollFrame() {
    scrollScheduled = false;
    var y = window.scrollY || window.pageYOffset || 0;
    var max = Math.max(document.documentElement.scrollHeight - window.innerHeight, 1);
    var progress = Math.min(1, Math.max(0, y / max));
    document.documentElement.style.setProperty('--scroll-progress', progress.toFixed(4));

    if (header) {
      header.classList.toggle('is-solid', !isHome || y > 24);
      header.classList.toggle('is-compact', y > 130);
    }
    if (backToTop) {
      backToTop.classList.toggle('is-visible', y > Math.max(700, window.innerHeight * 0.85));
    }
    updateTocActive();
  }

  function requestScrollUpdate() {
    if (scrollScheduled) return;
    scrollScheduled = true;
    window.requestAnimationFrame(onScrollFrame);
  }

  window.addEventListener('scroll', requestScrollUpdate, { passive: true });
  window.addEventListener('resize', requestScrollUpdate, { passive: true });
  onScrollFrame();

  if (backToTop) {
    backToTop.addEventListener('click', function () {
      window.scrollTo({ top: 0, behavior: prefersReduced ? 'auto' : 'smooth' });
    });
  }

  /* ---------------------------------------------------------------------
     Reveal on scroll
     --------------------------------------------------------------------- */
  (function initReveal() {
    var items = $$('.reveal');
    if (!items.length) return;

    $$('[data-stagger]').forEach(function (group) {
      Array.prototype.forEach.call(group.children, function (child, index) {
        if (child.classList && child.classList.contains('reveal')) {
          child.style.setProperty('--reveal-delay', (Math.min(index, 6) * 70) + 'ms');
        }
      });
    });

    if (prefersReduced || !('IntersectionObserver' in window)) {
      items.forEach(function (item) { item.classList.add('is-visible'); });
      return;
    }

    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-visible');
        observer.unobserve(entry.target);
      });
    }, { rootMargin: '0px 0px -2% 0px', threshold: 0.03 });

    items.forEach(function (item) { observer.observe(item); });
    // Safety pass for content that is already partially in the first viewport:
    // observers fire asynchronously, and we never want a visible card to linger hidden.
    window.requestAnimationFrame(function () {
      items.forEach(function (item) {
        var bounds = item.getBoundingClientRect();
        if (bounds.top < window.innerHeight * 0.94 && bounds.bottom > 0) {
          item.classList.add('is-visible');
          observer.unobserve(item);
        }
      });
    });
  })();

  /* ---------------------------------------------------------------------
     Soft page transition between internal pages
     --------------------------------------------------------------------- */
  (function initPageTransitions() {
    var transitioning = false;

    document.addEventListener('click', function (event) {
      var link = event.target && event.target.closest ? event.target.closest('a[href]') : null;
      if (!link || event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (link.target && link.target !== '_self') return;
      if (link.hasAttribute('download') || link.hasAttribute('data-no-transition')) return;

      var href = link.getAttribute('href');
      if (!href || href.charAt(0) === '#') return;

      var url;
      try { url = new URL(href, window.location.href); } catch (error) { return; }
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      if (prefersReduced) return;

      if (transitioning) {
        event.preventDefault();
        return;
      }
      event.preventDefault();
      transitioning = true;
      document.documentElement.classList.add('is-leaving');
      window.setTimeout(function () { window.location.href = url.href; }, 390);
    });

    window.addEventListener('pageshow', function () {
      transitioning = false;
      document.documentElement.classList.remove('is-leaving');
    });
  })();

  /* ---------------------------------------------------------------------
     Post page: images, tables, code, TOC, lightbox, mermaid
     --------------------------------------------------------------------- */
  var content = $('[data-post-content]');
  if (content) initPost(content);

  function initPost(post) {
    var dialog = document.getElementById('lightbox');
    var dialogImg = dialog ? dialog.querySelector('.lightbox__img') : null;
    var dialogCaption = dialog ? dialog.querySelector('.lightbox__caption') : null;

    function openLightbox(img) {
      if (!dialog || !dialogImg || typeof dialog.showModal !== 'function') {
        window.open(img.currentSrc || img.src, '_blank', 'noopener');
        return;
      }
      var src = img.currentSrc || img.src;
      if (!src) return;
      dialogImg.src = src;
      dialogImg.alt = img.alt || '';
      dialogCaption.textContent = img.alt || '';
      dialog.showModal();
      document.documentElement.style.overflow = 'hidden';
    }

    if (dialog && dialogImg) {
      dialog.addEventListener('close', function () {
        document.documentElement.style.overflow = '';
        dialogImg.removeAttribute('src');
      });
      dialog.addEventListener('click', function (event) {
        if (event.target === dialog) dialog.close();
      });
      var closeButton = dialog.querySelector('.lightbox__close');
      if (closeButton) closeButton.addEventListener('click', function () { dialog.close(); });
    }

    // Remove authoring placeholders that older Hexo themes used for a table of contents.
    // Lumen builds its own TOC from the rendered headings.
    $$('p', post).forEach(function (paragraph) {
      if (!paragraph.children.length && paragraph.textContent.trim().toLowerCase() === '[toc]') {
        paragraph.remove();
      }
    });

    // Authors often start an article with "# heading". Keep the visual hierarchy, but
    // demote in-body h1s to h2 so each page has one h1 and the outline stays valid.
    $$('h1', post).forEach(function (oldHeading) {
      var heading = document.createElement('h2');
      heading.className = 'content-h1';
      Array.prototype.forEach.call(oldHeading.attributes, function (attribute) {
        heading.setAttribute(attribute.name, attribute.value);
      });
      while (oldHeading.firstChild) heading.appendChild(oldHeading.firstChild);
      oldHeading.parentNode.replaceChild(heading, oldHeading);
    });

    // Some notes start their outline at h3 or h4. Promote the whole outline so it begins
    // at h2 after the page title, keeping a valid, accessible heading hierarchy.
    var outlineHeadings = $$('h2, h3, h4, h5, h6', post);
    if (outlineHeadings.length) {
      var minimumLevel = Math.min.apply(null, outlineHeadings.map(function (heading) {
        return parseInt(heading.tagName.slice(1), 10);
      }));
      var levelShift = Math.max(0, minimumLevel - 2);
      if (levelShift > 0) {
        outlineHeadings.forEach(function (oldHeading) {
          var oldLevel = parseInt(oldHeading.tagName.slice(1), 10);
          var newLevel = Math.max(2, oldLevel - levelShift);
          if (newLevel === oldLevel) return;
          var replacement = document.createElement('h' + newLevel);
          replacement.className = oldHeading.className;
          Array.prototype.forEach.call(oldHeading.attributes, function (attribute) {
            if (attribute.name !== 'class') replacement.setAttribute(attribute.name, attribute.value);
          });
          while (oldHeading.firstChild) replacement.appendChild(oldHeading.firstChild);
          oldHeading.parentNode.replaceChild(replacement, oldHeading);
        });
      }
    }

    // Images: lazy-load after the first one and open in a native dialog lightbox.
    $$('img', post).forEach(function (img, index) {
      img.loading = index === 0 ? 'eager' : 'lazy';
      img.decoding = 'async';
      img.addEventListener('click', function (event) {
        event.preventDefault();
        openLightbox(img);
      });
    });

    // Wide tables get a keyboard-focusable horizontal scroll area.
    var tableIndex = 0;
    Array.prototype.forEach.call(post.children, function (child) {
      if (child.tagName !== 'TABLE') return;
      tableIndex += 1;
      var wrap = document.createElement('div');
      wrap.className = 'table-wrap';
      wrap.setAttribute('tabindex', '0');
      wrap.setAttribute('role', 'region');
      wrap.setAttribute('aria-label', '可横向滚动的表格 ' + tableIndex);
      post.insertBefore(wrap, child);
      wrap.appendChild(child);
    });

    // Code frames: language label + working copy button.
    $$('figure.highlight', post).forEach(function (figure) {
      var lang = Array.prototype.slice.call(figure.classList).filter(function (name) {
        return name !== 'highlight' && name !== 'hljs';
      })[0] || 'code';
      var gutter = figure.querySelector('.gutter');
      if (gutter) gutter.setAttribute('aria-hidden', 'true');
      if (lang === 'plaintext') lang = 'text';
      var pre = figure.querySelector('.code pre') || figure.querySelector('pre');
      var text = (pre ? pre.innerText : figure.innerText).replace(/\n$/, '');
      decorateCode(figure, text, lang);
    });

    Array.prototype.forEach.call(post.children, function (child) {
      if (child.tagName !== 'PRE') return;
      if (child.closest('.highlight') || child.closest('.code-frame')) return;
      var frame = document.createElement('div');
      frame.className = 'code-frame';
      post.insertBefore(frame, child);
      frame.appendChild(child);
      decorateCode(frame, (child.innerText || '').replace(/\n$/, ''), 'code');
    });

    initToc(post);
    initMermaid(post);
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      var area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.top = '-1000px';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (error) { ok = false; }
      document.body.removeChild(area);
      if (ok) resolve(); else reject(new Error('copy failed'));
    });
  }

  function decorateCode(host, text, language) {
    var meta = document.createElement('div');
    meta.className = 'code-meta';

    var label = document.createElement('span');
    label.className = 'code-lang';
    label.textContent = String(language || 'code').toLowerCase();

    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'code-copy';
    button.setAttribute('aria-label', '复制这段代码');
    button.innerHTML = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" aria-hidden="true"><rect x="5.2" y="5.2" width="8.2" height="8.2" rx="1.5"/><path d="M10.8 5.2V3.8a1.3 1.3 0 0 0-1.3-1.3H3.8a1.3 1.3 0 0 0-1.3 1.3v5.7a1.3 1.3 0 0 0 1.3 1.3h1.4"/></svg><span>复制</span>';

    var timer = 0;
    button.addEventListener('click', function () {
      copyText(text).then(function () {
        button.classList.add('is-copied');
        button.querySelector('span').textContent = '已复制';
        button.setAttribute('aria-label', '代码已复制');
        window.clearTimeout(timer);
        timer = window.setTimeout(function () {
          button.classList.remove('is-copied');
          button.querySelector('span').textContent = '复制';
          button.setAttribute('aria-label', '复制这段代码');
        }, 1700);
      }).catch(function () {
        button.querySelector('span').textContent = '复制失败';
        window.clearTimeout(timer);
        timer = window.setTimeout(function () { button.querySelector('span').textContent = '复制'; }, 1700);
      });
    });

    meta.appendChild(label);
    meta.appendChild(button);
    host.appendChild(meta);
  }

  function initToc(post) {
    var headings = $$('h2, h3', post);
    var tocNav = $('[data-toc]');
    var tocBlock = $('[data-toc-block]');

    if (!headings.length) {
      if (tocBlock) tocBlock.hidden = true;
      return;
    }

    var links = [];
    headings.forEach(function (heading, index) {
      var label = heading.textContent.replace(/\s+/g, ' ').trim();
      if (!heading.id) heading.id = 'section-' + (index + 1);

      var anchor = document.createElement('a');
      anchor.className = 'heading-anchor';
      anchor.href = '#' + heading.id;
      anchor.setAttribute('aria-label', '链接到本节：' + label);
      anchor.textContent = '#';
      heading.appendChild(anchor);

      if (tocNav) {
        var link = document.createElement('a');
        link.className = 'toc__link toc__link--' + heading.tagName.toLowerCase();
        link.href = '#' + heading.id;
        link.textContent = label;
        link.title = label;
        tocNav.appendChild(link);
        links.push(link);
      }
    });

    if (!tocNav || !tocBlock) return;
    tocBlock.hidden = false;

    updateTocActive = function () {
      if (!links.length) return;
      var current = headings[0];
      for (var i = 0; i < headings.length; i++) {
        if (headings[i].getBoundingClientRect().top <= 150) current = headings[i];
        else break;
      }
      var target = '#' + current.id;
      links.forEach(function (link) {
        var active = link.getAttribute('href') === target;
        link.classList.toggle('is-active', active);
        if (active) link.setAttribute('aria-current', 'location');
        else link.removeAttribute('aria-current');
      });
    };
    updateTocActive();
  }

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = src;
      script.async = true;
      script.onload = function () { resolve(); };
      script.onerror = function () { script.remove(); reject(new Error('Unable to load ' + src)); };
      document.head.appendChild(script);
    });
  }

  function initMermaid(post) {
    var blocks = $$('.mermaid', post);
    if (!blocks.length) return;

    var primary = document.body.getAttribute('data-mermaid-cdn') || '/lib/mermaid.min.js';
    var fallback = 'https://unpkg.com/mermaid@10/dist/mermaid.min.js';

    loadScript(primary).catch(function () { return loadScript(fallback); }).then(function () {
      if (!window.mermaid) throw new Error('Mermaid unavailable');
      window.mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        theme: 'base',
        themeVariables: {
          fontFamily: 'Manrope, "Microsoft YaHei", sans-serif',
          fontSize: '14px',
          background: '#0d131d',
          primaryColor: '#17263d',
          primaryTextColor: '#e6eefb',
          primaryBorderColor: '#4c6b9e',
          lineColor: '#7b93ba',
          secondaryColor: '#22314b',
          tertiaryColor: '#0f1725',
          mainBkg: '#16243b',
          nodeBorder: '#4f6c9e',
          clusterBkg: '#111b2d',
          clusterBorder: '#31435f',
          titleColor: '#f1bd7d',
          edgeLabelBackground: '#0d131d',
          textColor: '#dce7f7',
          actorBkg: '#17263d',
          actorBorder: '#4f6c9e',
          actorTextColor: '#e6eefb',
          signalColor: '#9bb1d2',
          signalTextColor: '#dce7f7',
          labelBoxBkgColor: '#142137',
          labelBoxBorderColor: '#3b5276',
          labelTextColor: '#dce7f7',
          noteBkgColor: '#2c261e',
          noteTextColor: '#f4d5ad',
          noteBorderColor: '#6c533c'
        },
        flowchart: { curve: 'basis', htmlLabels: false, padding: 14, useMaxWidth: false },
        sequence: { useMaxWidth: false }
      });

      function formatDiagram(block) {
        var svg = block.querySelector('svg');
        if (!svg) return;
        var hasError = !!svg.querySelector('.error-icon') || /Syntax error in text/.test(svg.textContent || '');
        if (hasError) {
          block.setAttribute('data-mermaid-error', '此图解的语法暂时无法渲染，请检查源文件。');
        } else {
          var box = (svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
          var naturalWidth = box.length === 4 && isFinite(box[2]) ? box[2] : 0;
          svg.style.maxWidth = 'none';
          svg.style.height = 'auto';
          if (naturalWidth > 0) svg.style.width = Math.ceil(Math.max(naturalWidth, 320)) + 'px';
        }

        var frame = block.parentNode;
        if (!frame || !frame.classList || !frame.classList.contains('mermaid-frame')) {
          frame = document.createElement('div');
          frame.className = 'mermaid-frame';
          block.parentNode.insertBefore(frame, block);
          var hint = document.createElement('span');
          hint.className = 'mermaid-hint';
          hint.setAttribute('aria-hidden', 'true');
          hint.textContent = '← 左右滑动查看完整图解 →';
          frame.appendChild(hint);
          frame.appendChild(block);
        }
        var scrollable = !hasError && block.scrollWidth > block.clientWidth + 4;
        frame.setAttribute('data-scrollable', scrollable ? 'true' : 'false');
        if (scrollable) block.setAttribute('tabindex', '0');
      }

      // Render one diagram at a time. Mermaid 10's batch mode shares parser state and can
      // fail on one large flowchart; sequential rendering isolates any single bad block.
      var chain = Promise.resolve();
      blocks.forEach(function (block) {
        chain = chain.then(function () {
          return window.mermaid.run({ nodes: [block] }).catch(function (error) {
            var svg = block.querySelector('svg');
            if (!svg || svg.querySelector('.error-icon')) {
              block.setAttribute('data-mermaid-error', '此图解的语法暂时无法渲染，请检查源文件。');
            }
            if (window.console && console.warn) console.warn('Mermaid diagram skipped:', error);
          }).then(function () { formatDiagram(block); });
        });
      });
      return chain;
    }).catch(function () {
      blocks.forEach(function (block) {
        if (!block.querySelector('svg')) {
          block.setAttribute('data-mermaid-error', '图解资源未能加载，请检查网络后刷新。');
        }
      });
    });
  }

  // A tiny global hook for diagnostics without exposing internals.
  window.__LUMEN_READY__ = true;
  window.__LUMEN_JOIN_ROOT__ = joinRoot;
})();
