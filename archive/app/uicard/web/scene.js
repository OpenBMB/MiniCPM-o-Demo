// UI Card 场景：卡片区（最新一张 + 本会话展示过的卡片）。
//
//   模型 tool_call → POST tools/execute（后端真调高德 / Tavily）→ content 回灌给模型
//                                                                    → cards 登记进注册表（模型看不到）
//   show_card({card_id}) → 按编号从注册表取出工具拼好的卡片画出来；查不到就如实回错误
//   show_card({card})    → 画模型自己写的卡片
//
// 模型说的话、思考、工具调用由页面的文本区统一展示：onToolCallDone 执行完把结果（成败、卡片标题）交回给页面，
// 文本区里点某次展示卡片时页面调 focusCard 切过来。
// 工具设置（每个工具最短多久返回）在高级选项里改（tool-settings.js），改了下一次工具调用就生效，不用重连。
// 工具执行：get_client_location 用浏览器的真实位置（页面一打开就开始定位），天气走实时数据。

import { escapeHtml } from '../../shared/core/ui-utils.js';
import { fitCardText, isWideCard, renderCard, setMapDisplayConfig } from './card-view.js';
import { CardRegistry, unknownCardIdMessage } from './card-registry.js';
import { mobileCardLabel } from './card-label.js';
import { sharedClientLocation } from './client-location.js';
import {
  PRESET_OPTIONS,
  buildUiCardQuickSettings,
  defaultPresetId,
  presetTools,
  unavailablePresets,
} from './quick-settings.js';
import { restampSegments } from './session-time.js';
import { TIMED_TOOLS, loadToolSettings } from './tool-settings.js';
import { getLang, t } from '../../shared/core/i18n.js';

// 工具调用开始后先在卡片区放一张骨架屏占位，卡片画出来就换掉。
// 有的调用不出卡片（定位、搜索之后模型直接回答）：最后一次调用结束后这么久还没有新调用、也没出卡片，就撤掉骨架屏。
const SKELETON_GRACE_MS = 6000;

// 卡片固定按 480×480 的正方形排版（见 uicard.css 的 --uc-card），再整张等比缩放；最多放大到 1.6 倍，再大就发虚了。
const CARD_SIZE = 480;
/** 手机竖卡的基准宽度：按卡片区宽度等比缩放，高度随卡片区拉满。 */
const TALL_WIDTH = 340;
const MAX_FIT = 1.6;
// 电脑版左右排版的宽卡按原尺寸（760×440）显示，不再放大，四周留白和设计稿一致。
const MAX_FIT_WIDE = 1;

function parseArguments(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

export function createScene({ stageEl, getClient, api, shell }) {
  const registry = new CardRegistry();
  const clientLocation = sharedClientLocation;
  clientLocation.onChange = () => el.notice && renderNotice();
  const state = {
    defaults: null,
    presetId: defaultPresetId(),
    shown: [],               // 本会话展示过的卡片 [{card, label, meta, toolCallId}]
    current: null,           // 当前大图显示的那一项
    loading: false,          // 正在等工具结果：卡片区显示骨架屏
    loadingTool: '',         // 正在跑的工具名，决定骨架屏下面那行字
    running: 0,              // 还没执行完的工具调用数
    graceTimer: 0,
  };
  const el = {};

  // ------------------------------------------------------------------ 骨架

  function build() {
    stageEl.innerHTML = `<div class="uc-root">
      <section class="uc-cards">
        <div class="uc-card-slot" data-ref="cardSlot"></div>
        <div class="uc-strip" data-ref="strip"></div>
      </section>
      <footer class="uc-foot">
        <div class="uc-notice" data-ref="notice"></div>
      </footer>
    </div>`;
    for (const node of stageEl.querySelectorAll('[data-ref]')) el[node.dataset.ref] = node;
    el.root = stageEl.querySelector('.uc-root');
    stageEl.addEventListener('click', onClick);
    // 区域大小变化（窗口缩放、开关摄像头）后重新贴合。
    if (!state.fitObserver)
      state.fitObserver = new ResizeObserver(() => {
        if (el.cardBox) fitCard();
      });
    state.fitObserver.disconnect();
    state.fitObserver.observe(el.cardSlot);
  }

  function ensureBuilt() {
    if (!el.cardSlot || !stageEl.contains(el.cardSlot)) build();
  }

  /**
   * 卡片是正方形：按卡片区的短边铺满，整体等比缩放，所以不同卡片的字号始终一致，也不会出现滚动条。
   */
  function fitCard() {
    const box = el.cardBox;
    if (!box || !box.firstElementChild || !el.cardSlot) return;
    const rect = el.cardSlot.getBoundingClientRect();
    // 卡片槽自己画了边框（手机版）时，四周留出 --uc-slot-inset 的空白，卡片不贴边；电脑版为 0。
    const inset = parseFloat(getComputedStyle(el.cardSlot).getPropertyValue('--uc-slot-inset')) || 0;
    const slot = { width: rect.width - inset * 2, height: rect.height - inset * 2 };
    if (slot.width <= 0 || slot.height <= 0) return;
    if (box.classList.contains('tall')) {
      // 手机竖卡：按宽度缩放（基准宽 340），高度跟着卡片区拉满，不留上下空白。
      const scale = Math.min(slot.width / TALL_WIDTH, MAX_FIT);
      box.style.setProperty('--fit', String(scale));
      box.style.height = `${slot.height / scale}px`;
      fitCardText(box.firstElementChild);
      return;
    }
    // 方卡 480×480；电脑版的左右排版宽卡 760×440。按卡片自己的尺寸量（缩放不影响 offsetWidth）。
    const width = box.offsetWidth || CARD_SIZE;
    const height = box.offsetHeight || CARD_SIZE;
    const scale = Math.min(slot.height / height, slot.width / width, box.classList.contains('wide') ? MAX_FIT_WIDE : MAX_FIT);
    box.style.setProperty('--fit', String(scale));
    fitCardText(box.firstElementChild);
  }

  // ------------------------------------------------------------------ 渲染

  function render() {
    ensureBuilt();
    renderNotice();
    renderCards();
  }

  function renderNotice() {
    const notes = [];
    if (state.defaults) {
      for (const { id, error } of unavailablePresets(state.defaults)) notes.push(t('preset {id} 不可用：{error}', { id, error }));
    }
    el.notice.innerHTML = notes
      .map((note) => `<div class="uc-warn">${escapeHtml(note)}</div>`)
      .join('');
  }

  function renderCards() {
    const current = state.current;
    const mobile = Boolean(stageEl.closest('.mobile-playground'));
    if (state.loading) {
      // 骨架屏：居中一张浅色占位卡（标题条 + 四行），下面一行字说明正在做什么，带流光动画
      el.cardSlot.innerHTML = `<div class="uc-loading" role="status">
          <div class="uc-skeleton" aria-hidden="true">
            <i class="uc-sk-line title"></i>
            <i class="uc-sk-line w90"></i><i class="uc-sk-line w65"></i><i class="uc-sk-line w80"></i><i class="uc-sk-line w50"></i>
          </div>
          <p class="uc-loading-text">${escapeHtml(loadingLabel(state.loadingTool))}</p>
          ${mobile ? `<p class="uc-loading-sub">${escapeHtml(t('正在生成卡片'))}</p>` : ''}
        </div>`;
      el.cardBox = null;
    } else if (!current) {
      el.cardSlot.innerHTML = `<div class="uc-empty">
          ${t('问问天气、找个地方，信息会变成卡片出现在这里。')}<br/>
          ${t('试着说：<em>「今天北京天气怎么样」</em>、<em>「附近有什么好吃的」</em>、<em>「从这儿去机场怎么走」</em>。')}
        </div>`;
    } else {
      // 电脑版：清单、选项、数据、地图、天气等画成左右排版的宽卡；手机版画成上下排版的竖卡，其余类型仍是方卡。
      const wide = !mobile && isWideCard(current.card);
      const tall = mobile && isWideCard(current.card);
      el.cardSlot.innerHTML = `<div class="uc-card-box${wide ? ' wide' : ''}${tall ? ' tall' : ''}" data-ref="cardBox">${renderCard(current.card, { wide, tall })}</div>`;
      el.cardBox = el.cardSlot.firstElementChild;
      fitCard();
    }
    shell?.setCardVisible?.(Boolean(current) || state.loading);
    const options = state.shown.map((item, index) => `<button type="button"
            class="uc-chip ${item === current ? 'active' : ''}" data-action="show" data-index="${index}" title="${escapeHtml(item.label)}">${escapeHtml(mobile ? mobileCardLabel(item.label) : item.label)}</button>`).join('');
    el.strip.innerHTML = state.shown.length
      ? `<span class="uc-strip-title">${t('卡片切换')}</span>${mobile ? `<div class="uc-strip-options">${options}</div>` : options}`
      : '';
  }

  // ------------------------------------------------------------------ 卡片

  function showCard(card, { name, toolCallId, cardId }) {
    const time = new Date().toLocaleTimeString();
    const subject = card?.title || card?.city || card?.prompt || card?.caption || '';
    const label = subject || card?.type || t('卡片');
    const item = {
      card,
      toolCallId,
      label: label.length > 24 ? `${label.slice(0, 24)}…` : label,
      meta: [name || 'show_card', card?.type || '?', cardId || t('自写卡片'), time, toolCallId].filter(Boolean).join(' · '),
    };
    state.shown.push(item);
    state.current = item;
    stopLoading(false);
    renderCards();
    return subject || card?.type || '';
  }

  // ------------------------------------------------------------------ 工具执行

  function toolOptions(name) {
    const s = loadToolSettings();
    // 只设最短返回时间，不再额外加随机延迟（服务端配置里的延迟也关掉）。
    const options = {
      lang: getLang(),
      weather_live: true,
      get_client_location_delay_enabled: false,
      amap_weather_delay_enabled: false,
    };
    for (const { tool } of TIMED_TOOLS) options[`${tool}_min_response_ms`] = Number(s[tool]) || 0;
    const base = registry.indexBaseFor(name);
    if (base) options.card_index_base = base;
    return options;
  }

  function sendToolResult(toolCallId, content) {
    const client = getClient();
    if (!client || !toolCallId) return;
    client.sendToolResult({ toolCallId, content: String(content ?? '') });
  }

  function executeTool(name, args, toolCallId) {
    return registry.runExclusive(async () => {
      const options = toolOptions(name);
      if (name === 'get_client_location') {
        // 拿不到位置时不带，服务端会退回配置里的固定位置。
        const position = await clientLocation.snapshot();
        if (position) options.client_location = position;
      }
      const response = await fetch(api.url('tools/execute'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, arguments: args, tool_call_id: toolCallId, options }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.detail || `HTTP ${response.status}`);
      registry.register(name, body.cards);
      return body;
    });
  }

  // ------------------------------------------------------------------ 骨架屏

  function startLoading() {
    clearTimeout(state.graceTimer);
    if (state.loading) return;
    state.loading = true;
    ensureBuilt();
    renderCards();
  }

  function stopLoading(redraw = true) {
    clearTimeout(state.graceTimer);
    state.graceTimer = 0;
    if (!state.loading) return;
    state.loading = false;
    if (redraw) renderCards();
  }

  /** 一次调用结束且没出卡片：没有别的调用在跑时，等一会儿再撤骨架屏（模型可能接着调 show_card）。 */
  function settleLoading() {
    if (!state.loading || state.running > 0) return;
    clearTimeout(state.graceTimer);
    state.graceTimer = setTimeout(() => stopLoading(), SKELETON_GRACE_MS);
  }

  /** 骨架屏下面那行字：工具调用期间统一显示「查询中」（和底部状态一致）。 */
  function loadingLabel() {
    return t('查询中');
  }

  /** 换了工具：骨架屏还在时只更新下面那行字。 */
  function setLoadingTool(name) {
    if (!name || name === state.loadingTool) return;
    state.loadingTool = name;
    const text = el.cardSlot?.querySelector('.uc-loading-text');
    if (text) text.textContent = loadingLabel(name);
  }

  function onToolCallBegin(event) {
    state.running += 1;
    state.loadingTool = event?.call?.name || '';
    startLoading();
  }

  function finishLoadingTool() {
    state.running = Math.max(0, state.running - 1);
    settleLoading();
  }

  /** 执行一次工具调用并把结果回给模型；返回 {error, cardTitle} 给页面的文本区。 */
  async function onToolCallDone(event) {
    if (state.loading) setLoadingTool(event?.call?.name);
    try {
      return await runToolCall(event);
    } finally {
      finishLoadingTool();
    }
  }

  async function runToolCall(event) {
    const call = event.call || {};
    const name = call.name || 'unknown';
    const toolCallId = event.tool_call_id;
    const args = parseArguments(call.arguments);

    if (event.error) {
      // 解析失败的调用也带着 tool_call_id，Unit 会一直等结果；如实回一个错误。
      sendToolResult(toolCallId, JSON.stringify({ status: 'error', message: event.error }));
      return { error: event.error };
    }
    let result;
    try {
      result = await executeTool(name, args, toolCallId);
    } catch (error) {
      const message = String(error?.message || error);
      result = { content: JSON.stringify({ status: 'error', message }), error: message, elapsed_ms: 0, cards: [] };
    }
    let cardTitle = '';
    if (result.card_id) {
      const card = registry.get(result.card_id);
      if (card) {
        cardTitle = showCard(card, { name, toolCallId, cardId: result.card_id });
      } else {
        const message = unknownCardIdMessage(result.card_id);
        result = { ...result, error: message, content: JSON.stringify({ status: 'error', message }) };
      }
    } else if (result.card) {
      cardTitle = showCard(result.card, { name, toolCallId });
    }
    sendToolResult(toolCallId, result.content);
    return { error: result.error ? String(result.error) : undefined, cardTitle };
  }

  // ------------------------------------------------------------------ 交互

  function onClick(event) {
    const target = event.target.closest('[data-action]');
    if (!target || !stageEl.contains(target)) return;
    const action = target.dataset.action;
    if (action === 'show') {
      const item = state.shown[Number(target.dataset.index)];
      if (item) {
        state.current = item;
        stopLoading(false);
        renderCards();
      }
    }
  }

  return {
    pageTitle: 'MiniCPM-o · UI Card',
    panelTitle: 'UI Card',
    panelHint: 'tool result → show_card',
    liveStatus: t('对它说「帮我看下北京的天气」试试'),
    presetOptions: PRESET_OPTIONS,
    // 场景随每次新会话重新挂载，这里按挂载时的页面语言选中文或英文 preset。
    fallbackQuickSetting: defaultPresetId(),
    buildQuickSettings(defaults) {
      state.defaults = defaults;
      setMapDisplayConfig(defaults?.uicard_map_display || null);
      if (el.notice) renderNotice();
      return buildUiCardQuickSettings(defaults);
    },
    tools(defaults, presetId) {
      state.presetId = presetId || defaultPresetId();
      if (el.notice) renderNotice();
      return presetTools(defaults, state.presetId);
    },
    /** 点「开始」时马上定位：授权弹窗和连接模型同时进行，不等模型调工具时才卡在弹窗上。 */
    requestPermissions(defaults) {
      const config = defaults?.uicard_map_display || state.defaults?.uicard_map_display;
      if (!clientLocation.precise) clientLocation.start(config);
    },
    prepareSystem(segments) {
      return restampSegments(segments);
    },
    render,
    reset() {
      if (!clientLocation.precise && state.defaults) clientLocation.start(state.defaults.uicard_map_display);
      registry.reset();
      state.shown = [];
      state.current = null;
      state.running = 0;
      stopLoading(false);
      render();
    },
    /** 本会话展示过的卡片（纯数据），页面存进会话记录，回看时重画。 */
    cards() {
      return {
        items: state.shown.map(({ card, label, toolCallId }) => ({ card, label, toolCallId })),
        current: state.shown.indexOf(state.current),
      };
    },
    focusCard(toolCallId) {
      const item = state.shown.find((entry) => entry.toolCallId === toolCallId);
      if (!item) return;
      state.current = item;
      renderCards();
    },
    onToolCallBegin,
    onToolCallDone,
    onMcpToolSettled: finishLoadingTool,
  };
}
