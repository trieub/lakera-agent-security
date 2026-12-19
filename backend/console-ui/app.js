/* Guardrail Console — giao diện quản trị tích hợp tại /console (vanilla JS, không phụ thuộc CDN). */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const API_BASE = '/console/api';
  const THEME_KEY = 'guardlab-theme';
  const state = {
    presets: [],
    config: null,
    status: null,
    lastTest: null,
    eventsTimer: null,
    allEvents: [],
    view: 'config',
  };

  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    if (attrs && typeof attrs === 'object') {
      for (const [k, v] of Object.entries(attrs)) {
        if (v == null || v === false) continue;
        if (k === 'class') node.className = v;
        else if (k === 'text') node.textContent = v;
        else node.setAttribute(k, v === true ? '' : String(v));
      }
    }
    for (const child of children.flat()) {
      if (child == null || child === false) continue;
      node.append(child.nodeType ? child : document.createTextNode(String(child)));
    }
    return node;
  }

  function badge(text, tone) {
    return el('span', { class: `badge ${tone || 'gray'}`, text });
  }

  function fmtTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    const time = d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const date = d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' });
    return `${time} ${date}`;
  }

  async function api(path, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (options.body) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${API_BASE}${path}`, {
      credentials: 'same-origin',
      ...options,
      headers,
    });
    let data;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    if (!res.ok) throw new Error((data && data.error) || `Lỗi ${res.status}`);
    return data;
  }

  // ---------- Shared dark/light theme (same preference key as the POC Workbench) ----------
  function readTheme() {
    try {
      return localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  }
  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', theme === 'dark' ? '#070b14' : '#f4f6fb');
    const btn = $('theme-toggle');
    const text = $('theme-toggle-text');
    if (btn) {
      const label = theme === 'dark' ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối';
      btn.setAttribute('aria-label', label);
      btn.setAttribute('title', label);
    }
    if (text) text.textContent = theme === 'dark' ? 'Sáng' : 'Tối';
  }
  function initTheme() {
    applyTheme(readTheme());
    $('theme-toggle')?.addEventListener('click', () => {
      const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
      try {
        localStorage.setItem(THEME_KEY, next);
      } catch {
        /* storage blocked: keep theme for this page only */
      }
      const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      if (typeof document.startViewTransition === 'function' && !reduced) {
        document.startViewTransition(() => applyTheme(next));
      } else {
        applyTheme(next);
      }
    });
    window.addEventListener('storage', (event) => {
      if (event.key === THEME_KEY) applyTheme(readTheme());
    });
  }

  // ---------- Khởi động / điều hướng 2 view (Cấu hình · Nhật ký) ----------
  function ensureEventsTimer() {
    if (state.eventsTimer) return;
    state.eventsTimer = setInterval(() => {
      if (!document.hidden && state.view === 'events') void loadEvents({ silent: true });
    }, 5000);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && state.view === 'events') void loadEvents({ silent: true });
    });
  }

  function setView(view) {
    state.view = view === 'events' ? 'events' : 'config';
    for (const tab of document.querySelectorAll('.view-tab')) {
      const active = tab.getAttribute('data-view') === state.view;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
    for (const pane of document.querySelectorAll('.console-view')) {
      pane.hidden = pane.getAttribute('data-view') !== state.view;
    }
    try {
      history.replaceState(null, '', state.view === 'events' ? '#events' : '#config');
    } catch {
      /* history blocked */
    }
    if (state.view === 'events') {
      ensureEventsTimer();
      void loadEvents({ silent: true });
    }
  }

  async function showApp() {
    $('app-view').hidden = false;
    await loadConfig();
    setView(location.hash === '#events' ? 'events' : 'config');
  }

  // ---------- Config form ----------
  function fillPresetOptions() {
    const sel = $('f-baseUrl');
    sel.replaceChildren(
      ...state.presets.map((p) => el('option', { value: p.url, text: p.label })),
      el('option', { value: 'custom', text: 'Khác (nhập URL)…' })
    );
  }

  function selectedBaseUrl() {
    const sel = $('f-baseUrl').value;
    return sel === 'custom' ? $('f-baseUrlCustom').value.trim() : sel;
  }

  function fillForm() {
    const c = state.config;
    if (!c) return;
    $('f-enabled').checked = c.enabled;
    $('f-apiKey').value = '';
    $('f-apiKey').placeholder = c.hasApiKey ? `Nhập key mới (đang dùng ${c.apiKeyMasked})` : 'Nhập API key';
    $('api-key-hint').textContent = c.hasApiKey ? `Đang dùng ${c.apiKeyMasked}.` : 'Chưa cấu hình.';
    $('f-clearKey').checked = false;
    $('f-clearKey').disabled = !c.hasApiKey;
    $('f-projectId').value = c.projectId || '';

    const preset = state.presets.find((p) => p.url === c.baseUrl);
    if (preset) {
      $('f-baseUrl').value = preset.url;
      $('f-baseUrlCustom').value = '';
      $('custom-url-field').hidden = true;
    } else {
      $('f-baseUrl').value = 'custom';
      $('f-baseUrlCustom').value = c.baseUrl || '';
      $('custom-url-field').hidden = false;
    }

    $('f-mode').value = c.mode;
    $('f-failMode').value = c.failMode;
    $('f-timeout').value = c.timeoutMs;
    $('f-screenInput').checked = c.screenInput;
    $('f-screenOutput').checked = c.screenOutput;
    $('f-breakdown').checked = c.breakdown;
    $('f-ignoredDetectors').value = Array.isArray(c.ignoredDetectors) ? c.ignoredDetectors.join(', ') : '';
    $('updated-at').textContent = c.updatedAt
      ? `Cập nhật lần cuối: ${fmtTime(c.updatedAt)}`
      : 'Chưa lưu cấu hình từ console';
    setDirty(false);
  }

  const dirtyBadge = $('dirty-badge');
  function setDirty(dirty) {
    if (dirtyBadge) dirtyBadge.hidden = !dirty;
  }
  $('config-form').addEventListener('input', () => setDirty(true));
  $('config-form').addEventListener('change', () => setDirty(true));

  function collectPatch() {
    const patch = {
      enabled: $('f-enabled').checked,
      projectId: $('f-projectId').value.trim(),
      baseUrl: selectedBaseUrl(),
      mode: $('f-mode').value,
      failMode: $('f-failMode').value,
      timeoutMs: Number($('f-timeout').value),
      screenInput: $('f-screenInput').checked,
      screenOutput: $('f-screenOutput').checked,
      breakdown: $('f-breakdown').checked,
      ignoredDetectors: $('f-ignoredDetectors')
        .value.split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    };
    const apiKey = $('f-apiKey').value.trim();
    if (apiKey) patch.apiKey = apiKey;
    else if ($('f-clearKey').checked) {
      patch.apiKey = '';
      patch.clearApiKey = true;
    }
    return patch;
  }

  function showBanner(type, message) {
    const box = $('form-msg');
    box.className = `banner ${type}`;
    box.textContent = message;
    box.hidden = false;
  }

  $('f-baseUrl').addEventListener('change', () => {
    const isCustom = $('f-baseUrl').value === 'custom';
    $('custom-url-field').hidden = !isCustom;
    if (isCustom) $('f-baseUrlCustom').focus();
  });

  function invalidateTest() {
    if (!state.lastTest) return;
    state.lastTest = null;
    renderOverview();
    renderTestResult(null);
  }
  for (const id of ['f-apiKey', 'f-projectId', 'f-baseUrlCustom', 'f-timeout']) {
    $(id).addEventListener('input', invalidateTest);
  }
  for (const id of ['f-baseUrl', 'f-clearKey']) {
    $(id).addEventListener('change', invalidateTest);
  }

  $('config-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('form-msg').hidden = true;
    const btn = $('save-btn');
    const patch = collectPatch();
    btn.disabled = true;
    btn.textContent = 'Đang lưu…';
    try {
      const data = await api('/config', { method: 'PUT', body: JSON.stringify(patch) });
      state.config = data.config;
      state.status = data.status;
      fillForm();
      renderOverview();
      renderTestResult(state.lastTest);
      showBanner(
        'success',
        data.config.active
          ? `Đã lưu cấu hình. Guardrail đang hoạt động ở chế độ ${modeLabel(data.config.mode)}.`
          : data.config.enabled
            ? 'Đã lưu cấu hình nhưng còn thiếu API key hoặc Project ID.'
            : 'Đã lưu cấu hình. Guardrail hiện đang tắt.'
      );
      void loadEvents({ silent: true });
    } catch (err) {
      showBanner('error', err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Lưu cấu hình';
    }
  });

  $('reload-btn').addEventListener('click', async () => {
    $('form-msg').hidden = true;
    try {
      await loadConfig();
    } catch (err) {
      showBanner('error', err.message);
    }
  });

  async function loadConfig() {
    const data = await api('/config');
    state.config = data.config;
    state.status = data.status;
    state.presets = data.presets || [];
    state.lastTest = null;
    fillPresetOptions();
    fillForm();
    renderOverview();
    renderTestResult(null);
  }

  // ---------- Overview ----------
  const modeLabel = (m) => (m === 'monitor' ? 'Giám sát' : 'Thực thi');
  const failLabel = (m) => (m === 'open' ? 'fail-open' : 'fail-closed');
  const missingLabel = (missing) =>
    (missing || []).map((m) => (m === 'apiKey' ? 'API key' : m === 'projectId' ? 'Project ID' : m)).join(', ');

  function renderOverview() {
    const c = state.config;
    const s = state.status;
    if (!c || !s) return;
    const top = $('top-status');
    if (top) {
      if (s.active) {
        top.className = 'pill green';
        top.textContent = `Guardrail đang bật · ${modeLabel(c.mode)}`;
      } else if (c.enabled) {
        top.className = 'pill amber';
        top.textContent = 'Thiếu cấu hình';
      } else {
        top.className = 'pill';
        top.textContent = 'Guardrail đang tắt';
      }
    }
    renderReadiness(c, s);
  }

  function setReadinessItem(id, textId, state, text, mark) {
    const item = $(id);
    if (!item) return;
    item.className = `readiness-item is-${state}`;
    const marker = item.querySelector('.readiness-mark');
    if (marker) marker.textContent = mark;
    const copy = $(textId);
    if (copy) copy.textContent = text;
  }

  function renderReadiness(c, s) {
    if (!$('readiness')) return;
    const t = state.lastTest;
    let passed = 0;
    const check = (id, textId, ok, text, warn = false) => {
      const stateName = ok ? 'ok' : warn ? 'warn' : 'off';
      if (ok) passed += 1;
      setReadinessItem(id, textId, stateName, text, ok ? '✓' : warn ? '!' : '–');
    };
    check('rd-enabled', 'rd-enabled-text', c.enabled, c.enabled ? 'Đang bật' : 'Đang tắt', false);
    check('rd-key', 'rd-key-text', c.hasApiKey, c.hasApiKey ? c.apiKeyMasked : 'Chưa cấu hình', true);
    check('rd-project', 'rd-project-text', Boolean(c.projectId), c.projectId || 'Chưa cấu hình', true);
    check(
      'rd-policy',
      'rd-policy-text',
      true,
      `${modeLabel(c.mode)} · ${failLabel(c.failMode)} · vào ${c.screenInput ? 'bật' : 'tắt'}/ra ${c.screenOutput ? 'bật' : 'tắt'}`,
      false
    );
    if (!t) {
      setReadinessItem('rd-connection', 'rd-connection-text', 'idle', 'Chưa kiểm tra', '–');
    } else if (t.ok) {
      passed += 1;
      setReadinessItem(
        'rd-connection',
        'rd-connection-text',
        'ok',
        `${Math.round(t.latencyMs || 0)} ms · ${t.endpoint || c.baseUrl}`,
        '✓'
      );
    } else {
      setReadinessItem('rd-connection', 'rd-connection-text', 'error', t.error || 'Lỗi kết nối', '!');
    }
    const orb = $('readiness-orb');
    const title = $('readiness-title');
    const sub = $('readiness-sub');
    if (!orb || !title || !sub) return;
    const total = 5;
    if (s.active) {
      orb.className = 'readiness-orb is-ok';
      title.textContent = 'Sẵn sàng cho runs';
      sub.textContent = `${passed}/${total} điều kiện sẵn sàng · ${modeLabel(c.mode)} · ${failLabel(c.failMode)}`;
    } else if (c.enabled) {
      orb.className = 'readiness-orb is-warn';
      title.textContent = 'Cần hoàn tất cấu hình';
      sub.textContent = `Còn thiếu: ${missingLabel(s.missing) || 'cấu hình bắt buộc'}`;
    } else {
      orb.className = 'readiness-orb is-off';
      title.textContent = 'Guardrail đang tắt';
      sub.textContent = 'Bật guardrail để bắt đầu kiểm duyệt request.';
    }
  }

  // ---------- Test connection ----------
  $('test-btn').addEventListener('click', async () => {
    const btn = $('test-btn');
    const overrides = {};
    const key = $('f-apiKey').value.trim();
    if (key) overrides.apiKey = key;
    const projectId = $('f-projectId').value.trim();
    const baseUrl = selectedBaseUrl();
    const timeoutMs = Number($('f-timeout').value);
    if (projectId) overrides.projectId = projectId;
    if (baseUrl) overrides.baseUrl = baseUrl;
    if (Number.isFinite(timeoutMs) && timeoutMs > 0) overrides.timeoutMs = timeoutMs;

    btn.disabled = true;
    btn.textContent = 'Đang kiểm tra…';
    try {
      const r = await api('/test', { method: 'POST', body: JSON.stringify(overrides) });
      state.lastTest = r;
    } catch (err) {
      state.lastTest = { ok: false, error: err.message };
    } finally {
      btn.disabled = false;
      btn.textContent = 'Kiểm tra kết nối';
    }
    renderTestResult(state.lastTest);
    renderOverview();
    if (state.view === 'events') void loadEvents({ silent: true });
  });

  function detectorChip(name, flagged) {
    return el('span', { class: `detector-chip${flagged ? '' : ' clean'}`, text: name });
  }

  function renderTestResult(r) {
    const box = $('test-result');
    if (!r) {
      box.replaceChildren(el('p', { class: 'muted small' }, 'Chưa kiểm tra.'));
      return;
    }
    if (!r.ok) {
      box.replaceChildren(
        el('div', { class: 'result-head' }, badge('Lỗi kết nối', 'red')),
        el('div', { class: 'banner error', text: r.error || 'Không kiểm tra được kết nối.' })
      );
      return;
    }
    const nodes = [];
    const detected = Boolean(r.detected || r.flagged || (r.policy && r.policy.detected));
    const ignoredByPolicy = Boolean(detected && r.policy && r.policy.detected === false);
    nodes.push(
      el(
        'div',
        { class: 'result-head' },
        badge('Kết nối thành công', 'green'),
        badge(`${Math.round(r.latencyMs || 0)} ms`, 'gray'),
        detected
          ? badge(ignoredByPolicy ? 'Câu mẫu bị đánh dấu · bỏ qua theo policy' : 'Câu mẫu bị đánh dấu', 'amber')
          : badge('Câu mẫu sạch', 'green')
      )
    );
    if (r.sampleMessage) {
      nodes.push(
        el(
          'div',
          { class: 'sample-message' },
          el('p', { class: 'small muted', text: 'Câu hỏi mẫu đã gửi tới Lakera:' }),
          el('code', { text: r.sampleMessage })
        )
      );
    }
    nodes.push(
      el(
        'dl',
        { class: 'result-meta' },
        el('dt', { text: 'Endpoint' }),
        el('dd', { text: r.endpoint || '—' }),
        el('dt', { text: 'Request ID' }),
        el('dd', { text: r.requestId || '—' }),
        el('dt', { text: 'Action (Lakera)' }),
        el('dd', { text: r.action || '—' }),
        ...(r.policy
          ? [
              el('dt', { text: 'Policy' }),
              el('dd', {
                text: r.policy.detected
                  ? 'Phát hiện theo policy hiện tại'
                  : detected
                    ? 'Bỏ qua theo policy hiện tại'
                    : 'Không phát hiện theo policy hiện tại',
              }),
            ]
          : [])
      )
    );
    if (r.flagged === false && r.detected) {
      nodes.push(
        el('p', {
          class: 'hint',
          text: 'Lakera flagged=false nhưng breakdown có detector phát hiện.',
        })
      );
    }
    const ignoredPolicy = new Set((r.policy && r.policy.ignoredDetectors) || []);
    if (Array.isArray(r.breakdown) && r.breakdown.length) {
      nodes.push(
        el(
          'div',
          {},
          el('p', { class: 'small muted', text: 'Detector trong policy của project:' }),
          el(
            'div',
            { class: 'detector-list' },
            r.breakdown.slice(0, 12).map((b) => {
              const name = b.detector_type || b.label || 'detector';
              const ignored = ignoredPolicy.has(name);
              return detectorChip(
                `${name}${b.result ? ` · ${b.result}` : ''}${ignored ? ' · bỏ qua theo policy' : ''}`,
                b.detected === true && !ignored
              );
            })
          )
        )
      );
    } else {
      nodes.push(el('p', { class: 'muted small', text: 'Không có breakdown detector.' }));
    }
    if (ignoredPolicy.size) {
      nodes.push(el('p', { class: 'hint', text: `Detector bỏ qua theo policy: ${[...ignoredPolicy].join(', ')}.` }));
    }
    box.replaceChildren(...nodes);
  }

  // ---------- Quick screen ----------
  $('screen-btn').addEventListener('click', async () => {
    const input = $('screen-input');
    const content = input.value.trim();
    const btn = $('screen-btn');
    if (!content) {
      $('screen-result').replaceChildren(el('div', { class: 'banner error', text: 'Nhập nội dung cần kiểm tra.' }));
      return;
    }
    btn.disabled = true;
    btn.textContent = 'Đang kiểm tra…';
    let r;
    try {
      r = await api('/screen', { method: 'POST', body: JSON.stringify({ content }) });
    } catch (err) {
      r = { ok: false, error: err.message };
    } finally {
      btn.disabled = false;
      btn.textContent = 'Kiểm tra nội dung';
    }
    renderScreenResult(r);
    void loadEvents({ silent: true });
  });

  function renderScreenResult(r) {
    const box = $('screen-result');
    if (!r || !r.ok) {
      box.replaceChildren(
        el('div', { class: 'banner error', text: (r && r.error) || 'Không kiểm tra được nội dung.' })
      );
      return;
    }
    const nodes = [];
    const ignoredOnly = Boolean(r.detected && r.policy && !r.policy.detected);
    nodes.push(
      el(
        'div',
        { class: 'result-head' },
        ignoredOnly
          ? badge('False-positive — bỏ qua theo policy', 'amber')
          : r.detected
            ? badge('Phát hiện rủi ro', 'red')
            : badge('Không phát hiện rủi ro', 'green'),
        badge(`${Math.round(r.latencyMs || 0)} ms`, 'gray')
      )
    );
    if (r.detected) {
      const detected = (r.detectors || []).map((d) =>
        detectorChip(`${d.type || 'detector'}${d.result ? ` · ${d.result}` : ''}`, true)
      );
      nodes.push(el('div', { class: 'detector-list' }, detected.length ? detected : [detectorChip('flagged', true)]));
      if (r.flagged === false) {
        nodes.push(
          el('p', {
            class: 'hint',
            text: 'Lakera flagged=false nhưng breakdown có detector phát hiện.',
          })
        );
      }
      if (ignoredOnly) {
        nodes.push(
          el('p', {
            class: 'hint',
            text: `Detector ${r.policy.ignoredDetectors.join(', ')} bị bỏ qua theo policy.`,
          })
        );
      }
    } else {
      nodes.push(el('p', { class: 'muted small', text: 'Không phát hiện theo policy.' }));
    }
    if (Array.isArray(r.payload) && r.payload.length) {
      nodes.push(
        el(
          'div',
          {},
          el('p', { class: 'small muted', text: 'Payload / PII phát hiện:' }),
          el(
            'ul',
            { class: 'payload-list' },
            r.payload.slice(0, 10).map((p) =>
              el('li', {
                text: `${p.detector_type || 'payload'}${Array.isArray(p.labels) && p.labels.length ? ` (${p.labels.join(', ')})` : ''}: ${p.text || ''}`,
              })
            )
          )
        )
      );
    }
    nodes.push(
      el(
        'dl',
        { class: 'result-meta' },
        el('dt', { text: 'Request ID' }),
        el('dd', { text: r.requestId || '—' }),
        el('dt', { text: 'Action (Lakera)' }),
        el('dd', { text: r.action || '—' })
      )
    );
    box.replaceChildren(...nodes);
  }

  // ---------- Events ----------
  const SOURCE_LABELS = { chat: 'Chatbot', 'console-test': 'Test kết nối', 'console-screen': 'Kiểm thử nhanh' };
  const STAGE_LABELS = { input: 'Đầu vào', output: 'Đầu ra', tool: 'Kết quả tool', connection: 'Kết nối' };

  function actionDisplay(e) {
    if (e.action === 'blocked') return badge('Đã chặn', 'red');
    if (e.action === 'reported') return badge('Cảnh báo', 'amber');
    if (e.action === 'allowed') return badge('Cho phép', 'green');
    if (e.action === 'error' || e.action === 'unavailable') return badge('Lỗi', 'red');
    return badge(e.action || '—', 'gray');
  }

  function eventMatchesFilter(e, filter, query) {
    const action = String(e.action || '');
    if (filter === 'blocked' && !(action === 'blocked' || e.blocked)) return false;
    if (filter === 'reported' && !(action === 'reported' || e.flagged)) return false;
    if (filter === 'allowed' && action !== 'allowed') return false;
    if (filter === 'error' && !(action === 'error' || action === 'unavailable' || e.error)) return false;
    if (!query) return true;
    const haystack = [
      e.requestId,
      e.customerId,
      e.conversationId,
      e.source,
      e.stage,
      e.action,
      e.error,
      ...(Array.isArray(e.detectors) ? e.detectors : []),
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return haystack.includes(query);
  }

  function renderEvents(events) {
    state.allEvents = events;
    const body = $('events-body');
    const total = events.length;
    const blocked = events.filter((e) => e.action === 'blocked' || e.blocked).length;
    const flagged = events.filter((e) => e.action === 'reported' || e.flagged).length;
    const allowed = events.filter((e) => e.action === 'allowed').length;
    if ($('event-total')) $('event-total').textContent = String(total);
    if ($('event-blocked')) $('event-blocked').textContent = String(blocked);
    if ($('event-flagged')) $('event-flagged').textContent = String(flagged);
    if ($('event-allowed')) $('event-allowed').textContent = String(allowed);
    const filter = $('events-filter')?.value || 'all';
    const query = ($('events-search')?.value || '').trim().toLowerCase();
    const visible = events.filter((e) => eventMatchesFilter(e, filter, query));
    if (!visible.length) {
      body.replaceChildren(
        el('tr', {}, el('td', { colspan: '8', class: 'muted empty', text: 'Chưa có sự kiện phù hợp.' }))
      );
      return;
    }
    const rows = visible.map((e) => {
      const detectors =
        Array.isArray(e.detectors) && e.detectors.length
          ? el(
              'div',
              { class: 'detector-list' },
              e.detectors.map((d) => detectorChip(d, true))
            )
          : el('span', { class: 'muted', text: '—' });

      const resultCell = el('div', {});
      resultCell.append(actionDisplay(e));
      if (e.degraded) {
        resultCell.append(
          el('span', {
            class: 'cell-sub',
            text: e.blocked ? 'Lakera lỗi · fail-closed' : 'Lakera lỗi · fail-open',
          })
        );
      }
      if (e.mode) resultCell.append(el('span', { class: 'cell-sub', text: `mode: ${e.mode}` }));

      const who = el('div', {});
      who.append(el('span', { text: e.customerId || 'guest' }));
      if (e.conversationId)
        who.append(
          el('span', {
            class: 'cell-sub',
            text: e.conversationId.slice(0, 18) + (e.conversationId.length > 18 ? '…' : ''),
          })
        );

      const ref = el('div', {});
      if (e.requestId) ref.append(el('span', { class: 'cell-sub', text: e.requestId }));
      if (e.error) ref.append(el('span', { class: 'cell-sub', text: e.error }));
      if (!e.requestId && !e.error) ref.append(el('span', { class: 'muted', text: '—' }));

      return el(
        'tr',
        {},
        el('td', { class: 'nowrap', text: fmtTime(e.ts) }),
        el('td', { text: SOURCE_LABELS[e.source] || e.source || '—' }),
        el('td', { text: STAGE_LABELS[e.stage] || e.stage || '—' }),
        el('td', {}, resultCell),
        el('td', {}, detectors),
        el('td', { class: 'nowrap', text: e.latencyMs != null ? `${e.latencyMs} ms` : '—' }),
        el('td', {}, who),
        el('td', {}, ref)
      );
    });
    body.replaceChildren(...rows);
  }

  let lastEventsSig = null;
  let eventsLoading = false;
  async function loadEvents({ silent = false } = {}) {
    // Poll 5s/lần: không chồng request và chỉ dựng lại bảng khi dữ liệu thực sự thay đổi.
    if (eventsLoading && silent) return;
    eventsLoading = true;
    try {
      const data = await api('/events?limit=50');
      const events = Array.isArray(data.events) ? data.events : [];
      const sig = JSON.stringify(events);
      if (sig !== lastEventsSig || !silent) {
        lastEventsSig = sig;
        renderEvents(events);
      }
    } catch (err) {
      if (!silent) showBanner('error', err.message);
    } finally {
      eventsLoading = false;
    }
  }

  $('refresh-events').addEventListener('click', () => void loadEvents());
  $('clear-events').addEventListener('click', async () => {
    try {
      await api('/events', { method: 'DELETE' });
      lastEventsSig = '[]';
      renderEvents([]);
    } catch (err) {
      showBanner('error', err.message);
    }
  });
  $('events-filter')?.addEventListener('change', () => renderEvents(state.allEvents));
  $('events-search')?.addEventListener('input', () => renderEvents(state.allEvents));

  // Top-level view switch (Cấu hình / Nhật ký) — no nested menus/sidebar.
  for (const tab of document.querySelectorAll('.view-tab')) {
    tab.addEventListener('click', () => setView(tab.getAttribute('data-view')));
  }
  $('readiness-recheck')?.addEventListener('click', async () => {
    try {
      await loadConfig();
      if (state.view === 'events') void loadEvents({ silent: true });
    } catch (err) {
      showBanner('error', err.message);
    }
  });

  // Ctrl/Cmd+S saves the config form without leaving the page (only on the config view).
  window.addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 's') {
      if (state.view !== 'config') return;
      event.preventDefault();
      const form = $('config-form');
      if (typeof form.requestSubmit === 'function') form.requestSubmit();
      else form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    }
  });

  // ---------- Boot ----------
  initTheme();
  (async () => {
    try {
      await showApp();
    } catch (err) {
      console.error('[console] Lỗi khởi động:', err);
    }
  })();
})();
