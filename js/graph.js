/* Lumen knowledge graph — force-directed notes map with zoom, filters and search. */
(function () {
  'use strict';

  var stage = document.getElementById('graph-stage');
  if (!stage) return;

  var loading = document.getElementById('graph-loading');
  var legendEl = document.getElementById('graph-legend');
  var svgEl = document.getElementById('graph-svg');
  var tooltip = document.getElementById('graph-tooltip');
  var searchInput = document.getElementById('graph-search');
  var root = document.body.getAttribute('data-root') || '/';
  var reduceQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  var reduced = reduceQuery.matches;
  var palette = ['#7ca5ff', '#f1b07a', '#b7a2ff', '#8ed4bd', '#f1ca70', '#e497a0', '#80c6df', '#a8cd8d'];

  function joinRoot(url) {
    if (!url || /^(?:[a-z]+:|\/\/|#)/i.test(url)) return url;
    return root.replace(/\/+$/, '') + '/' + url.replace(/^\/+/, '');
  }
  function normalize(value) {
    var text = String(value || '');
    if (text.normalize) text = text.normalize('NFKC');
    return text.toLowerCase();
  }
  function showError(message) {
    if (loading) {
      loading.classList.remove('is-hidden');
      loading.textContent = message;
    }
  }

  if (typeof d3 === 'undefined') {
    showError('图谱组件未能加载，请刷新页面重试。');
    return;
  }

  fetch(joinRoot('graph.json'), { credentials: 'same-origin' })
    .then(function (response) {
      if (!response.ok) throw new Error('graph.json returned ' + response.status);
      return response.json();
    })
    .then(initGraph)
    .catch(function () {
      showError('知识网络暂时没有加载出来，请稍后刷新重试。');
    });

  function initGraph(data) {
    var nodes = (data.nodes || []).map(function (node) {
      return Object.assign({}, node, {
        name: String(node.name || '未命名手记'),
        tags: Array.isArray(node.tags) ? node.tags : [],
        url: joinRoot(node.url || '#')
      });
    });
    var links = (data.links || []).map(function (link) { return Object.assign({}, link); });

    var categoryNames = Object.keys(data.colors || {});
    nodes.forEach(function (node) {
      if (categoryNames.indexOf(node.category) === -1) categoryNames.push(node.category);
    });
    var categoryIndex = {};
    categoryNames.forEach(function (name, index) { categoryIndex[name] = index; });
    var categoryColor = {};
    nodes.forEach(function (node) {
      categoryColor[node.category] = palette[categoryIndex[node.category] % palette.length];
    });

    var width = stage.clientWidth || 800;
    var height = stage.clientHeight || 600;
    var compact = width < 600;
    stage.classList.toggle('is-compact', compact);

    var svg = d3.select(svgEl).attr('viewBox', '0 0 ' + width + ' ' + height).attr('width', width).attr('height', height);
    svg.selectAll('*').remove();
    var defs = svg.append('defs');

    categoryNames.forEach(function (name, index) {
      var color = d3.color(palette[index % palette.length]);
      var gradient = defs.append('radialGradient')
        .attr('id', 'graphGrad' + index)
        .attr('cx', '34%').attr('cy', '30%').attr('r', '76%');
      gradient.append('stop').attr('offset', '0%').attr('stop-color', color.brighter(0.85).formatHex());
      gradient.append('stop').attr('offset', '46%').attr('stop-color', palette[index % palette.length]);
      gradient.append('stop').attr('offset', '100%').attr('stop-color', color.darker(0.55).formatHex());
    });

    var viewport = svg.append('g').attr('class', 'graph-viewport');
    var linkLayer = viewport.append('g').attr('class', 'graph-links');
    var nodeLayer = viewport.append('g').attr('class', 'graph-nodes');

    var activeCategories = new Set(categoryNames);
    var searchText = '';
    var hoveredId = null;
    var dragMoved = false;
    var currentTransform = d3.zoomIdentity;

    function shortLabel(name) {
      var value = String(name).replace(/^\[[^\]]+\]\s*/, '').replace(/_+/g, ' ').replace(/\s+/g, ' ').trim();
      var limit = compact ? 8 : 12;
      return value.length > limit ? value.slice(0, limit) + '…' : value;
    }
    function radius(node) { return 5.5 + Math.min(Number(node.count) || 0, 7) * 1.25; }
    function idOf(value) { return value && typeof value === 'object' ? value.id : value; }

    nodes.forEach(function (node) {
      node.color = categoryColor[node.category];
      node.categoryIndex = categoryIndex[node.category];
      node.shortName = shortLabel(node.name);
    });

    // A golden-angle spiral is a calmer starting layout than pure random positions.
    nodes.forEach(function (node, index) {
      var angle = index * 2.399963229728653;
      var spread = Math.min(width, height) * (compact ? 0.37 : 0.41) * Math.sqrt((index + 1) / Math.max(nodes.length, 1));
      node.x = width / 2 + Math.cos(angle) * spread;
      node.y = height / 2 + Math.sin(angle) * spread;
    });

    var link = linkLayer.selectAll('line')
      .data(links)
      .join('line')
      .attr('class', 'graph-link')
      .attr('stroke-width', function (d) { return 0.75 + Math.min(Number(d.weight) || 1, 3) * 0.42; });

    var node = nodeLayer.selectAll('g')
      .data(nodes, function (d) { return d.id; })
      .join('g')
      .attr('class', 'graph-node')
      .attr('tabindex', 0)
      .attr('role', 'link')
      .attr('aria-label', function (d) { return d.shortName + '，' + d.name + '，' + d.category + '，按 Enter 打开手记'; })
      .style('--tone-bright', function (d) { return d.color; });

    node.append('circle')
      .attr('class', 'graph-node__halo')
      .attr('r', function (d) { return radius(d) + 6.5; });

    node.append('circle')
      .attr('class', 'graph-node__circle')
      .attr('r', radius)
      .attr('fill', function (d) { return 'url(#graphGrad' + d.categoryIndex + ')'; });

    node.append('text')
      .attr('class', 'graph-node__label')
      .attr('aria-hidden', 'true')
      .attr('text-anchor', 'middle')
      .attr('dy', function (d) { return radius(d) + 15.5; })
      .text(function (d) { return d.shortName; });

    var neighbors = new Map();
    nodes.forEach(function (d) { neighbors.set(d.id, new Set([d.id])); });
    links.forEach(function (d) {
      var source = idOf(d.source);
      var target = idOf(d.target);
      if (neighbors.has(source) && neighbors.has(target)) {
        neighbors.get(source).add(target);
        neighbors.get(target).add(source);
      }
    });

    // Legend buttons double as category filters.
    if (legendEl) {
      while (legendEl.firstChild) legendEl.removeChild(legendEl.firstChild);
      categoryNames.forEach(function (name) {
        var count = nodes.filter(function (n) { return n.category === name; }).length;
        var button = document.createElement('button');
        button.type = 'button';
        button.className = 'legend-chip';
        button.style.setProperty('--legend-color', categoryColor[name] || palette[0]);
        button.setAttribute('aria-pressed', 'true');
        button.title = '显示 / 隐藏「' + name + '」';
        button.textContent = name + ' ' + count;
        button.addEventListener('click', function () {
          if (activeCategories.has(name)) {
            if (activeCategories.size === 1) return;
            activeCategories.delete(name);
          } else {
            activeCategories.add(name);
          }
          button.setAttribute('aria-pressed', activeCategories.has(name) ? 'true' : 'false');
          refreshVisualState();
        });
        legendEl.appendChild(button);
      });
    }

    function matchesSearch(nodeData) {
      var terms = normalize(searchText).trim().split(/\s+/).filter(Boolean);
      if (!terms.length) return true;
      var haystack = normalize([nodeData.name, nodeData.category, nodeData.tags.join(' '), nodeData.date].join(' '));
      return terms.every(function (term) { return haystack.indexOf(term) !== -1; });
    }

    function refreshVisualState() {
      var searching = normalize(searchText).trim().length > 0;
      var visibility = new Map();
      var visibleCount = 0;
      nodes.forEach(function (d) {
        var visible = activeCategories.has(d.category) && matchesSearch(d);
        visibility.set(d.id, visible);
        if (visible) visibleCount += 1;
      });
      stage.dataset.visibleNodes = String(visibleCount);

      function dimmed(id) {
        if (!visibility.get(id)) return true;
        if (hoveredId === null) return false;
        return id !== hoveredId && !(neighbors.get(hoveredId) && neighbors.get(hoveredId).has(id));
      }

      node
        .classed('is-dim', function (d) { return dimmed(d.id); })
        .classed('is-match', function (d) { return searching && visibility.get(d.id); })
        .attr('tabindex', function (d) { return visibility.get(d.id) ? 0 : -1; })
        .attr('aria-hidden', function (d) { return visibility.get(d.id) ? null : 'true'; });

      link
        .classed('is-dim', function (d) { return dimmed(idOf(d.source)) || dimmed(idOf(d.target)); })
        .classed('is-match', function (d) { return searching && visibility.get(idOf(d.source)) && visibility.get(idOf(d.target)); });
    }

    /* Tooltip */
    function buildTooltip(d) {
      if (!tooltip) return;
      while (tooltip.firstChild) tooltip.removeChild(tooltip.firstChild);
      var meta = document.createElement('p');
      meta.className = 'graph-tooltip__meta';
      var dot = document.createElement('i');
      dot.style.setProperty('--tip-color', d.color);
      meta.appendChild(dot);
      meta.appendChild(document.createTextNode(d.category + ' · ' + (d.date || '')));
      var title = document.createElement('p');
      title.className = 'graph-tooltip__title';
      title.textContent = d.name;
      var tags = document.createElement('p');
      tags.className = 'graph-tooltip__tags';
      tags.textContent = (d.tags || []).slice(0, 4).map(function (tag) { return '#' + tag; }).join('  ');
      var hint = document.createElement('p');
      hint.className = 'graph-tooltip__hint';
      hint.textContent = '点击或按 Enter 打开手记 →';
      tooltip.appendChild(meta);
      tooltip.appendChild(title);
      if (d.tags && d.tags.length) tooltip.appendChild(tags);
      tooltip.appendChild(hint);
    }

    function positionTooltip(clientX, clientY) {
      if (!tooltip) return;
      var bounds = stage.getBoundingClientRect();
      var tipWidth = tooltip.offsetWidth || 280;
      var tipHeight = tooltip.offsetHeight || 120;
      var x = clientX - bounds.left + 14;
      var y = clientY - bounds.top + 14;
      if (x + tipWidth > bounds.width - 10) x = clientX - bounds.left - tipWidth - 14;
      if (y + tipHeight > bounds.height - 10) y = clientY - bounds.top - tipHeight - 14;
      tooltip.style.left = Math.max(10, Math.min(x, bounds.width - tipWidth - 10)) + 'px';
      tooltip.style.top = Math.max(10, Math.min(y, bounds.height - tipHeight - 10)) + 'px';
    }

    function showTooltip(event, d) {
      if (!tooltip) return;
      buildTooltip(d);
      tooltip.hidden = false;
      var clientX = event && typeof event.clientX === 'number' ? event.clientX : 0;
      var clientY = event && typeof event.clientY === 'number' ? event.clientY : 0;
      if (event && event.type === 'focus' && event.target && event.target.getBoundingClientRect) {
        var rect = event.target.getBoundingClientRect();
        clientX = rect.left + rect.width / 2;
        clientY = rect.top + rect.height / 2;
      }
      positionTooltip(clientX, clientY);
    }
    function hideTooltip() {
      if (tooltip) tooltip.hidden = true;
    }

    /* Force layout */
    var collide = function (d) {
      if (compact) return radius(d) + 7;
      return Math.max(radius(d) + 11, Math.min(d.shortName.length * 5.5 + 8, 68));
    };
    var linkDistance = function (d) {
      if (compact) return 68 + Math.min(Number(d.weight) || 1, 3) * 8;
      return 92 + Math.min(Number(d.weight) || 1, 3) * 17;
    };

    var simulation = d3.forceSimulation(nodes)
      .force('link', d3.forceLink(links).id(function (d) { return d.id; }).distance(linkDistance).strength(function (d) { return 0.28 + Math.min(Number(d.weight) || 1, 3) * 0.075; }))
      .force('charge', d3.forceManyBody().strength(compact ? -135 : -330).distanceMax(compact ? 420 : 760))
      .force('center', d3.forceCenter(width / 2, height / 2))
      .force('x', d3.forceX(width / 2).strength(0.055))
      .force('y', d3.forceY(height / 2).strength(0.075))
      .force('collide', d3.forceCollide(collide).iterations(1.4))
      .alphaDecay(compact ? 0.068 : 0.052)
      .velocityDecay(compact ? 0.42 : 0.36);

    function ticked() {
      link
        .attr('x1', function (d) { return d.source.x; })
        .attr('y1', function (d) { return d.source.y; })
        .attr('x2', function (d) { return d.target.x; })
        .attr('y2', function (d) { return d.target.y; });
      node.attr('transform', function (d) { return 'translate(' + d.x + ',' + d.y + ')'; });
    }

    var zoom = d3.zoom()
      .scaleExtent([0.45, 3.5])
      .on('zoom', function (event) {
        currentTransform = event.transform;
        viewport.attr('transform', event.transform);
      });

    svg.call(zoom).on('dblclick.zoom', null);

    function fitView(animate) {
      var candidates = nodes.filter(function (d) { return activeCategories.has(d.category) && matchesSearch(d); });
      if (!candidates.length) candidates = nodes;
      if (!candidates.length) return;
      var xs = candidates.map(function (d) { return d.x; });
      var ys = candidates.map(function (d) { return d.y; });
      var minX = Math.min.apply(null, xs), maxX = Math.max.apply(null, xs);
      var minY = Math.min.apply(null, ys), maxY = Math.max.apply(null, ys);
      var sidePadding = compact ? 26 : 62;
      var verticalPadding = compact ? 44 : 64;
      var scale = Math.min(
        1.55,
        (width - sidePadding * 2) / Math.max(maxX - minX, 80),
        (height - verticalPadding * 2) / Math.max(maxY - minY, 80)
      );
      scale = Math.max(0.45, Math.min(3.5, scale));
      var tx = width / 2 - scale * (minX + maxX) / 2;
      var ty = height / 2 + (compact ? -6 : 6) - scale * (minY + maxY) / 2;
      var transform = d3.zoomIdentity.translate(tx, ty).scale(scale);
      if (animate && !reduced) {
        svg.transition().duration(560).ease(d3.easeCubicOut).call(zoom.transform, transform);
      } else {
        svg.call(zoom.transform, transform);
      }
    }

    function dragBehavior() {
      return d3.drag()
        .on('start', function (event, d) {
          dragMoved = false;
          hideTooltip();
          if (!event.active) simulation.alphaTarget(0.18).restart();
          d.fx = d.x;
          d.fy = d.y;
        })
        .on('drag', function (event, d) {
          dragMoved = true;
          d.fx = event.x;
          d.fy = event.y;
        })
        .on('end', function (event, d) {
          if (!event.active) simulation.alphaTarget(0);
          d.fx = null;
          d.fy = null;
        });
    }
    node.call(dragBehavior());

    function openNode(d) {
      if (dragMoved) return;
      window.location.href = d.url;
    }

    node
      .on('click', function (event, d) {
        event.preventDefault();
        openNode(d);
      })
      .on('keydown', function (event, d) {
        if (event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar') {
          event.preventDefault();
          window.location.href = d.url;
        }
      })
      .on('mouseenter', function (event, d) {
        hoveredId = d.id;
        nodeLayer.selectAll('.graph-node').filter(function (n) { return n.id === d.id; }).raise();
        refreshVisualState();
        showTooltip(event, d);
      })
      .on('mousemove', function (event, d) {
        positionTooltip(event.clientX, event.clientY);
      })
      .on('mouseleave', function () {
        hoveredId = null;
        refreshVisualState();
        hideTooltip();
      })
      .on('focus', function (event, d) {
        hoveredId = d.id;
        refreshVisualState();
        showTooltip(event, d);
      })
      .on('blur', function () {
        hoveredId = null;
        refreshVisualState();
        hideTooltip();
      });

    simulation.on('tick', ticked).on('end', function () {
      if (!reduced) fitView(true);
    });

    if (reduced) {
      simulation.stop();
      for (var step = 0; step < 280; step++) simulation.tick();
      ticked();
      fitView(false);
    }

    // Hide the loading veil as soon as the scene is real.
    window.requestAnimationFrame(function () {
      if (loading) loading.classList.add('is-hidden');
    });
    refreshVisualState();
    if (searchInput) {
      searchInput.addEventListener('input', function () {
        searchText = searchInput.value;
        refreshVisualState();
      });
      searchInput.addEventListener('keydown', function (event) {
        if (event.key === 'Escape' && searchInput.value) {
          searchInput.value = '';
          searchText = '';
          refreshVisualState();
          event.stopPropagation();
        }
      });
    }

    Array.prototype.forEach.call(document.querySelectorAll('[data-graph-action]'), function (button) {
      button.addEventListener('click', function () {
        var action = button.getAttribute('data-graph-action');
        var transition = svg.transition().duration(reduced ? 0 : 250).ease(d3.easeCubicOut);
        if (action === 'zoom-in') transition.call(zoom.scaleBy, 1.28);
        else if (action === 'zoom-out') transition.call(zoom.scaleBy, 1 / 1.28);
        else fitView(!reduced);
      });
    });

    var resizeTimer = 0;
    window.addEventListener('resize', function () {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(function () {
        var nextWidth = stage.clientWidth || width;
        var nextHeight = stage.clientHeight || height;
        if (nextWidth === width && nextHeight === height) return;
        width = nextWidth;
        height = nextHeight;
        compact = width < 600;
        stage.classList.toggle('is-compact', compact);
        svg.attr('viewBox', '0 0 ' + width + ' ' + height).attr('width', width).attr('height', height);
        simulation.force('center', d3.forceCenter(width / 2, height / 2))
          .force('x', d3.forceX(width / 2).strength(0.055))
          .force('y', d3.forceY(height / 2).strength(0.075))
          .force('charge', d3.forceManyBody().strength(compact ? -135 : -330).distanceMax(compact ? 420 : 760))
          .force('collide', d3.forceCollide(collide).iterations(1.4))
          .alpha(0.4).restart();
        if (reduced) {
          simulation.stop();
          for (var i = 0; i < 100; i++) simulation.tick();
          ticked();
          fitView(false);
        } else {
          window.setTimeout(function () { fitView(false); }, 450);
        }
      }, 160);
    });
  }
})();
