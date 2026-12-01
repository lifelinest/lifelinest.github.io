/**
 * 控制台「文章」月度热力图
 * - 月度/年度口径切换
 * - 年份粒度（全部/单年）
 * - 分类筛选
 * - 标签联动（点击兴趣点标签云）
 * 四种筛选可叠加。点击格子后详情从该点晕染铺满整张卡片，再点或点 × 淡出关闭。
 * 数据由构建期内联在 #console-heatmap-data 中。
 */
(function () {
  'use strict';

  var ROOT = '#console-heatmap';
  var DATA = '#console-heatmap-data';
  var state = { scope: 'monthly', year: 'all', cat: '', tag: '' };
  var allPosts = [];
  var years = [];
  var cats = [];
  var tagCounts = {};
  var booted = false;
  var detailTimers = [];

  function fmt(n) { return n < 10 ? '0' + n : '' + n; }

  function keyOf(post) {
    return state.scope === 'yearly' ? String(post.ym).slice(0, 4) : post.ym;
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function filteredPosts() {
    return allPosts.filter(function (p) {
      if (state.year !== 'all' && String(p.ym).slice(0, 4) !== state.year) return false;
      if (state.cat && !p.cats.length) return false;
      if (state.cat && p.cats.indexOf(state.cat) === -1) return false;
      if (state.tag && p.tags.indexOf(state.tag) === -1) return false;
      return true;
    });
  }

  function buildAggregate(list) {
    var map = {}; // key -> {count, posts:[]}
    list.forEach(function (p) {
      var k = keyOf(p);
      if (!map[k]) map[k] = { count: 0, posts: [] };
      map[k].count++;
      map[k].posts.push(p);
    });
    return map;
  }

  function archiveUrl(key) {
    if (state.scope === 'yearly') return '/archives/' + key + '/';
    return '/archives/' + key.slice(0, 4) + '/' + key.slice(5, 7) + '/';
  }

  function level(count, max) {
    if (!count) return 0;
    if (max <= 0) return 1;
    var r = count / max;
    if (r <= 0.2) return 1;
    if (r <= 0.4) return 2;
    if (r <= 0.7) return 3;
    return 4;
  }

  function monthLabel(key) {
    var y = key.slice(0, 4), m = parseInt(key.slice(5, 7), 10);
    return y + '年' + m + '月';
  }

  function detailHtml(key, bucket) {
    var title = state.scope === 'yearly' ? key + '年' : monthLabel(key);
    var items = bucket.posts.map(function (p) {
      return '<li><a href="' + escapeHtml(p.url) + '">' + escapeHtml(p.title) + '</a></li>';
    }).join('');
    var scopeName = state.scope === 'yearly' ? '年' : '月';
    return '<div class="chm-detail-head">' +
        '<span class="chm-detail-title">' + title + ' · <b>' + bucket.count + '</b> 篇</span>' +
        '<button type="button" class="chm-detail-close" aria-label="关闭">×</button>' +
      '</div>' +
      '<ul class="chm-detail-list">' + items + '</ul>' +
      '<a class="chm-detail-all" href="' + archiveUrl(key) + '">查看该' + scopeName + '全部文章 →</a>';
  }

  function clearDetailTimers() {
    detailTimers.forEach(function (t) { clearTimeout(t); });
    detailTimers = [];
  }

  function closeDetail(immediate, except) {
    var root = document.querySelector(ROOT);
    if (!root) return;
    root.querySelectorAll('.chm-cell.selected').forEach(function (c) { c.classList.remove('selected'); });
    root.querySelectorAll('.chm-detail').forEach(function (detail) {
      if (except && detail === except) return;
      if (immediate || !detail.classList.contains('show')) {
        detail.classList.remove('show', 'closing');
        detail.innerHTML = '';
        return;
      }
      // 淡出：保持 display:block 播完 opacity 动画，再清空
      detail.classList.remove('show');
      detail.classList.add('closing');
      var t = setTimeout(function () {
        detail.classList.remove('closing');
        detail.innerHTML = '';
        detailTimers = detailTimers.filter(function (x) { return x !== t; });
      }, 450);
      detailTimers.push(t);
    });
  }

  function render() {
    var root = document.querySelector(ROOT);
    if (!root) return;
    closeDetail(true);
    var grid = root.querySelector('.chm-grid');
    var summary = root.querySelector('.chm-summary');
    if (!grid) return;

    var list = filteredPosts();
    var agg = buildAggregate(list);
    var keys = Object.keys(agg).sort().reverse();
    var max = 0;
    keys.forEach(function (k) { if (agg[k].count > max) max = agg[k].count; });

    // 汇总行
    var activeFilters = [];
    if (state.year !== 'all') activeFilters.push(state.year + '年');
    if (state.cat) activeFilters.push(state.cat);
    if (state.tag) activeFilters.push('#' + state.tag);
    summary.innerHTML = '<span class="chm-sum-count">共 <b>' + list.length + '</b> 篇</span>' +
      (activeFilters.length ? '<span class="chm-sum-filter">当前：' + escapeHtml(activeFilters.join(' / ')) +
        ' <button type="button" class="chm-clear">清除</button></span>' : '');

    if (!keys.length) {
      grid.innerHTML = '<div class="chm-empty">该筛选条件下暂无文章</div>';
      return;
    }

    var html = '';
    if (state.scope === 'monthly') {
      // 全部年份一览：按年份分组，每年一行；单年：只显示该年
      var showYears = state.year === 'all' ? years : [state.year];
      showYears.forEach(function (y) {
        var cells = '';
        for (var m = 1; m <= 12; m++) {
          var k = y + '-' + fmt(m);
          var b = agg[k];
          var count = b ? b.count : 0;
          var lv = level(count, max);
          cells += '<a class="chm-cell chm-lv' + lv + (count ? '' : ' chm-cell-empty') +
            '" href="' + (count ? archiveUrl(k) : 'javascript:void(0);') +
            '" data-key="' + k + '"' +
            ' aria-label="' + y + '年' + m + '月 ' + count + '篇">' +
            '<span class="chm-cell-num">' + m + '</span>' +
            (count ? '<span class="chm-cell-dot">' + count + '</span>' : '') +
            '</a>';
        }
        html += '<div class="chm-row"><span class="chm-year-label">' + y +
          '</span><div class="chm-cells">' + cells + '</div></div>';
      });
    } else {
      // 年度口径：每个年份一个格子
      html = '<div class="chm-row chm-year-row"><div class="chm-cells">';
      keys.forEach(function (k) {
        var b = agg[k];
        html += '<a class="chm-cell chm-cell-year chm-lv' + level(b.count, max) +
          '" href="' + archiveUrl(k) + '" data-key="' + k +
          '" aria-label="' + k + '年 ' + b.count + '篇">' +
          '<span class="chm-cell-num">' + k.slice(2) + '</span>' +
          '<span class="chm-cell-dot">' + b.count + '</span></a>';
      });
      html += '</div></div>';
    }
    grid.innerHTML = html;
    bindCells();
  }

  function bindCells() {
    var root = document.querySelector(ROOT);
    if (!root) return;
    var agg = buildAggregate(filteredPosts());

    root.querySelectorAll('.chm-cell').forEach(function (cell) {
      var key = cell.getAttribute('data-key');
      var bucket = agg[key];
      if (!bucket) return; // 空格子不可点

      cell.addEventListener('click', function (e) {
        e.preventDefault();
        if (cell.classList.contains('selected')) { closeDetail(); return; }
        var detail = root.querySelector('.chm-detail');
        if (!detail) return;
        closeDetail(true);
        cell.classList.add('selected');
        clearDetailTimers();
        detail.classList.remove('closing');
        detail.innerHTML = detailHtml(key, bucket);

        // 覆盖层铺满卡片，先显示以测量实际尺寸（display:none 时 rect 为 0）
        detail.classList.add('show');
        var cr = cell.getBoundingClientRect();
        var dr = detail.getBoundingClientRect();
        var boxW = dr.width, boxH = dr.height;
        if (!boxW || !boxH) {
          boxW = detail.offsetWidth || root.clientWidth || 360;
          boxH = detail.offsetHeight || root.clientHeight || 240;
        }
        // 晕染起点 = 被点击格子中心，换算到覆盖层坐标系；覆盖层铺满卡片，格子落在其中
        var ox, oy;
        if (cr.width && cr.height && dr.width && dr.height) {
          ox = Math.round(cr.left + cr.width / 2 - dr.left);
          oy = Math.round(cr.top + cr.height / 2 - dr.top);
        } else {
          var col = cell.cellIndex || 0;
          ox = Math.round(boxW * (col + 0.5) / 12);
          oy = Math.round(boxH / 3);
        }
        ox = Math.max(0, Math.min(boxW, ox));
        oy = Math.max(0, Math.min(boxH, oy));
        var radius = Math.max(
          Math.sqrt(ox * ox + oy * oy),
          Math.sqrt((boxW - ox) * (boxW - ox) + oy * oy),
          Math.sqrt(ox * ox + (boxH - oy) * (boxH - oy)),
          Math.sqrt((boxW - ox) * (boxW - ox) + (boxH - oy) * (boxH - oy))
        ) + 16;
        detail.style.setProperty('--chm-ox', ox + 'px');
        detail.style.setProperty('--chm-oy', oy + 'px');
        detail.style.setProperty('--chm-r', radius + 'px');
        // 重置并重放动画（remove + reflow + add）
        detail.classList.remove('show');
        void detail.offsetWidth;
        detail.classList.add('show');
        // 关键：不调用 scrollIntoView——平滑滚动正是顿挫感的来源，覆盖层不占文档流也不会推动卡片
      });
    });
  }

  function syncControls() {
    var root = document.querySelector(ROOT);
    if (!root) return;
    root.querySelectorAll('[data-scope]').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-scope') === state.scope);
    });
    root.querySelectorAll('[data-year]').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-year') === state.year);
    });
    root.querySelectorAll('[data-cat]').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-cat') === state.cat);
    });
    // 标签云高亮同步
    document.querySelectorAll('.card-tag-cloud a').forEach(function (a) {
      a.classList.toggle('chm-tag-active', a.getAttribute('data-chm-tag') === state.tag);
    });
  }

  function bindControls() {
    var root = document.querySelector(ROOT);
    if (!root || booted) return;
    booted = true;

    root.addEventListener('click', function (e) {
      if (e.target.closest('.chm-detail-close')) { closeDetail(); return; }
      var scopeBtn = e.target.closest('[data-scope]');
      if (scopeBtn) {
        state.scope = scopeBtn.getAttribute('data-scope');
        syncControls(); render(); return;
      }
      var yearBtn = e.target.closest('[data-year]');
      if (yearBtn) {
        state.year = yearBtn.getAttribute('data-year');
        syncControls(); render(); return;
      }
      var catBtn = e.target.closest('[data-cat]');
      if (catBtn) {
        var c = catBtn.getAttribute('data-cat');
        state.cat = state.cat === c ? '' : c;
        syncControls(); render(); return;
      }
      var clear = e.target.closest('.chm-clear');
      if (clear) {
        state = { scope: 'monthly', year: 'all', cat: '', tag: '' };
        syncControls(); render(); return;
      }
    });

    // 标签联动：点击兴趣点标签云的标签
    document.addEventListener('click', function (e) {
      var a = e.target.closest('.card-tag-cloud a[data-chm-tag]');
      if (!a) return;
      var tag = a.getAttribute('data-chm-tag');
      // 让标签页正常跳转？这里拦截以做联动；按住 Ctrl 保留原跳转
      if (e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      state.tag = state.tag === tag ? '' : tag;
      syncControls(); render();
    });
  }

  function init() {
    var dataEl = document.querySelector(DATA);
    var root = document.querySelector(ROOT);
    if (!dataEl || !root) return;
    if (root.getAttribute('data-inited') === '1') return;

    try { allPosts = JSON.parse(dataEl.textContent || '[]'); }
    catch (err) { allPosts = []; }
    if (!allPosts.length) return;

    var yset = {}, cset = {};
    allPosts.forEach(function (p) {
      yset[String(p.ym).slice(0, 4)] = 1;
      p.cats.forEach(function (c) { cset[c] = 1; });
      p.tags.forEach(function (t) { tagCounts[t] = (tagCounts[t] || 0) + 1; });
    });
    years = Object.keys(yset).sort().reverse();
    cats = Object.keys(cset).sort();

    // 注入年份胶囊
    var yearBox = root.querySelector('.chm-years');
    if (yearBox) {
      yearBox.innerHTML = '<button type="button" class="chm-pill active" data-year="all">全部</button>' +
        years.map(function (y) {
          return '<button type="button" class="chm-pill" data-year="' + y + '">' + y + '</button>';
        }).join('');
    }
    // 注入分类胶囊
    var catBox = root.querySelector('.chm-cats');
    if (catBox) {
      catBox.innerHTML = cats.map(function (c) {
        return '<button type="button" class="chm-pill chm-cat-pill" data-cat="' + escapeHtml(c) + '">' +
          escapeHtml(c) + '</button>';
      }).join('');
    }

    // 给标签云补 data-chm-tag（若无模板标记也能联动）
    document.querySelectorAll('.card-tag-cloud a').forEach(function (a) {
      if (!a.getAttribute('data-chm-tag')) {
        var clone = a.cloneNode(true);
        var sups = clone.querySelectorAll('sup');
        for (var si = 0; si < sups.length; si++) sups[si].parentNode.removeChild(sups[si]);
        a.setAttribute('data-chm-tag', (clone.textContent || '').trim());
      }
    });

    root.setAttribute('data-inited', '1');
    syncControls();
    bindControls();
    render();
  }

  function boot() {
    init();
    document.addEventListener('pjax:complete', function () {
      booted = false;
      setTimeout(init, 120);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
