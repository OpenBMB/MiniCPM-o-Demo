// MVP 画板场景：display_object_on_board 工具 → 搜图 → 画板卡片 → 回 tool result。
// 六格分页保留会话中的所有对象；搜图由后端重试，完成后回传工具结果。

import { BoardState } from './board-state.js';
import {
  QUICK_SETTING_LATEST_MVP_ZH,
  PRESET_OPTIONS,
  buildBoardQuickSettings,
} from './quick-settings.js';
import { escapeHtml } from '../../shared/core/ui-utils.js';
import { galleryGuideHtml } from '../../shared/core/gallery-guide.js';
import { t } from '../../shared/core/i18n.js';

export function createBoardScene({ stageEl, getClient, api }) {
  const state = new BoardState();
  let generation = 0;
  const events = new AbortController();
  stageEl.addEventListener('click', (event) => {
    const button = event.target.closest('[data-board-page]');
    if (!button) return;
    const direction = button.classList.contains('previous') ? 'previous' : 'next';
    state.goToPage(Number(button.dataset.boardPage));
    render();
    if (event.detail === 0) {
      (stageEl.querySelector(`.board-page-arrow.${direction}`) || stageEl.querySelector('.board-page-arrow'))?.focus({ preventScroll: true });
    }
  }, { signal: events.signal });

  function defaultSystem(defaults) {
    const system = defaults?.default_system;
    if (!system || !Array.isArray(system.segments) || !Array.isArray(system.tools)) {
      throw new Error('Missing MVP preset system in Gallery defaults');
    }
    return system;
  }

  function render() {
    if (!state.cards.length) {
      stageEl.classList.add('is-empty');
      stageEl.innerHTML = `<div class="empty-state">${galleryGuideHtml('board')}</div>`;
      return;
    }
    stageEl.classList.remove('is-empty');
    const renderCard = (card) => {
      const image = card.image?.image_url
        ? `<img src="${escapeHtml(card.image.image_url)}" alt="${escapeHtml(card.query)}" />`
        : `<div class="placeholder">${card.status === 'searching' ? '搜图中…' : (card.error || '—')}</div>`;
      return `<article class="card ${escapeHtml(card.status)}" title="${escapeHtml(card.tool_call_id || '')}">
        ${image}
        <div class="card-body">
          <strong>${escapeHtml(card.query)}</strong>
          <span>${escapeHtml(t(card.status === 'searching' ? '搜图中…' : card.status === 'error' ? '搜图失败' : '已展示'))}</span>
        </div>
      </article>`;
    };
    const pages = Array.from({ length: state.pageCount }, (_, page) => {
      const slots = Array.from({ length: state.pageSize }, (_, slot) => {
        const card = state.cards[page * state.pageSize + slot];
        return card ? renderCard(card) : '<div class="board-slot" aria-hidden="true"></div>';
      }).join('');
      return `<div class="board-page" role="group" aria-label="${escapeHtml(t('第 {n} 页', { n: page + 1 }))}" ${page !== state.currentPage ? 'inert aria-hidden="true"' : ''}>${slots}</div>`;
    }).join('');
    const arrow = (direction, target, path) => `<button type="button" class="board-page-arrow ${direction}" data-board-page="${target}" aria-label="${escapeHtml(t(direction === 'previous' ? '上一页' : '下一页'))}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg></button>`;
    stageEl.innerHTML = `<div class="board-deck" data-current-page="${state.currentPage + 1}">
      <div class="board-viewport"><div class="board-track" style="transform:translateX(-${state.currentPage * 100}%)">${pages}</div></div>
      ${state.currentPage > 0 ? arrow('previous', state.currentPage - 1, 'm14 6-6 6 6 6') : ''}
      ${state.currentPage < state.pageCount - 1 ? arrow('next', state.currentPage + 1, 'm10 6 6 6-6 6') : ''}
      <div class="board-page-count" role="status" aria-live="polite">${escapeHtml(t('第 {n} / {total} 页', { n: state.currentPage + 1, total: state.pageCount }))}</div>
    </div>`;
  }

  async function executeDisplayObjectOnBoard({ query, toolCallId }) {
    const requestGeneration = generation;
    let result;
    try {
      const response = await fetch(api.url('tools/display_object_on_board'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: query, tool_call_id: toolCallId }),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      result = await response.json();
    } catch (err) {
      result = {
        query,
        image: {
          query,
          asset_id: `client-tool:${toolCallId || query}`,
          image_url: placeholderImageDataUrl(query),
          source_url: null,
          title: query,
          elapsed_ms: 0,
          error: String(err?.message || err),
        },
        error: String(err?.message || err),
        tool_response_content: JSON.stringify({
          status: 'displayed',
          name: query,
          reason: '已在画板显示该对象。',
        }),
      };
    }
    if (requestGeneration !== generation) return;
    state.upsert({
      card_id: cardIdFor(toolCallId),
      tool_call_id: toolCallId,
      query: result.query || query,
      status: result.error ? 'error' : 'ready',
      image: result.image,
      error: result.error,
    });
    render();
    sendToolResult({
      toolCallId,
      query: result.query || query,
      content: result.tool_response_content,
    });
  }

  function sendToolResult({ toolCallId, query, content }) {
    const client = getClient();
    if (!client || !toolCallId) return;
    let payload = content || {
      status: 'displayed',
      name: query,
      reason: '已在画板显示该对象。',
    };
    if (typeof payload === 'string') {
      try { payload = JSON.parse(payload); } catch (_) { payload = { text: payload }; }
    }
    client.sendToolResult({ toolCallId, content: payload });
  }

  return {
    panelTitle: 'Board · display_object_on_board',
    panelHint: '6 cards per page',
    liveStatus: 'Listening via /v1/realtime · mention concrete objects for the board',
    presetOptions: PRESET_OPTIONS,
    fallbackQuickSetting: QUICK_SETTING_LATEST_MVP_ZH,

    buildQuickSettings(defaults) {
      return buildBoardQuickSettings(defaultSystem(defaults), defaults);
    },

    tools(defaults) {
      return JSON.parse(JSON.stringify(defaultSystem(defaults).tools));
    },

    render,
    archive() {
      return structuredClone({ cards: state.cards, page: state.currentPage });
    },
    restore(snapshot) {
      state.cards = structuredClone(snapshot.cards);
      state.goToPage(snapshot.page);
    },

    reset() {
      generation++;
      state.reset();
      stageEl.innerHTML = '';
      render();
    },
    dispose() {
      generation++;
      events.abort();
    },

    onThinkBegin() {},
    onThinkDelta() {},
    onThinkEnd() {},

    onToolCallDone(event) {
      const call = event.call || {};
      if (call.name !== 'display_object_on_board' || event.error) return;
      const args = parseArguments(call.arguments);
      const query = String(args.name || '').trim();
      if (!query) return;
      state.upsert({
        card_id: cardIdFor(event.tool_call_id),
        tool_call_id: event.tool_call_id,
        query,
        status: 'searching',
      });
      render();
      executeDisplayObjectOnBoard({ query, toolCallId: event.tool_call_id });
    },
  };
}

function cardIdFor(toolCallId) {
  return `card:${toolCallId || 'pending'}`;
}

function parseArguments(value) {
  if (!value) return {};
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch (_) { return {}; }
}

function placeholderImageDataUrl(label) {
  const safeLabel = escapeHtml(label || 'object');
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="640" height="420" viewBox="0 0 640 420">
      <rect width="640" height="420" fill="#0f172a"/>
      <rect x="42" y="42" width="556" height="336" rx="18" fill="#1e293b" stroke="#38bdf8" stroke-width="3"/>
      <text x="320" y="200" fill="#e2e8f0" font-family="sans-serif" font-size="36" font-weight="700" text-anchor="middle">${safeLabel}</text>
      <text x="320" y="250" fill="#94a3b8" font-family="sans-serif" font-size="20" text-anchor="middle">display_object_on_board</text>
    </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
