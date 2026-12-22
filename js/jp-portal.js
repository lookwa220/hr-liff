// ============================================================================
// MINAMIDA FACTORY HUB — JAPANESE EXECUTIVE PORTAL (Standalone LIFF v3.10.16)
// 4 Tabs: 承認 (Approvals) / 通訳 (Live Interpreter) / 会議室 (Rooms) / 設定 (Settings)
// Zero shared DOM/state with Thai mobile/index.html
// ============================================================================
(function () {
  'use strict';

  // Dedicated Japanese Executive LINE LIFF ID (same LINE Login Channel 2011799105 -> .../jp.html)
  // Can also be overridden via URL query parameter ?liffId=... for testing.
  const JP_LIFF_ID = '2011799105-SxwvZvWY';
  const API_URL = 'https://script.google.com/macros/s/AKfycby6LmtU-GITlnyN4W-P8CR8qqUL9UFiWprbrVkQsgVfGunD64pF5hK4q9BrdYuKLWfz7Q/exec';

  const LIVE_MODEL_ONE_ON_ONE = 'models/gemini-3.8-live';
  const LIVE_MODEL_MEETING = 'models/gemini-3.5-live-translate-preview';

  const LEAVE_REJECT_REASONS_JA = [
    '業務多忙・人員不足のため',
    '事前申請期限を満たしていないため',
    '添付書類・詳細が不足しているため'
  ];

  const VEHICLE_REJECT_REASONS_JA = [
    '役員・社用予定があるため使用不可',
    '他の社用車をご利用ください',
    '行き先・時間等の詳細が不明確なため'
  ];

  const state = {
    lineUserId: '',
    sessionToken: '',
    authMode: '',
    currentUser: null,
    activeTab: 'approvals',
    activeSubTab: 'leaves',
    approvals: { leaves: [], ringis: [], vehicles: [] },
    approvalsLoaded: false,
    rooms: [],
    upcomingBookings: [],
    roomsLoaded: false,
    ringiDetailCache: null,
    ringiShowOrig: false,
    rejectTarget: null,
    tgPairingToken: '',
    tgDeepLink: '',
    submitting: false,
    live: {
      apiKey: '',
      glossary: [],
      bootstrapped: false,
      mode: 'one_on_one', // 'one_on_one' | 'meeting_listen'
      voiceOutput: true,
      isRunning: false,
      ws: null,
      wsSetupDone: false,
      fallbackUsed: false,
      stream: null,
      inputCtx: null,
      processor: null,
      outputCtx: null,
      nextPlayTime: 0,
      activeSources: [],
      lastSpeakerEndedAt: 0,
      recTimer: null,
      recSeconds: 0,
      wsRenewTimer: null,
      wakeLockSentinel: null,
      pendingInput: '',
      pendingOutput: '',
      history: []
    },
    bc: {
      cards: [],
      topTags: [],
      canDelete: false,
      loaded: false,
      query: '',
      activeTag: '',
      detailCard: null,
      detailSide: 'front',
      detailShowJa: false,
      detailTranslatedCache: {},
      editingCardId: '',
      frontBase64: '',
      backBase64: '',
      frontExistingUrl: '',
      backExistingUrl: '',
      formTags: [],
      detectedDup: null,
      pendingDupPayload: null,
      pendingDupCard: null,
      pendingCompressCount: 0
    }
  };
  window.jpPortalState = state;

  // ==========================================================================
  // 1. UTILITIES (Escaping, Toast, Auth Params, JSONP & CORS-safe POST)
  // ==========================================================================
  function $(id) {
    return document.getElementById(id);
  }

  function escapeHtml_(str) {
    return String(str === undefined || str === null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function sanitizeHttpUrl_(raw) {
    const s = String(raw || '').trim();
    return /^https?:\/\//i.test(s) ? s : '';
  }

  let toastTimer = null;
  function showToast(message, type) {
    const el = $('jpToast');
    if (!el) return;
    const tone = type === 'error'
      ? 'bg-rose-600 text-white'
      : (type === 'info' ? 'bg-slate-800 text-white' : 'bg-emerald-600 text-white');
    el.textContent = String(message || '');
    el.className = 'fixed top-4 left-1/2 -translate-x-1/2 z-50 px-4 py-3 rounded-2xl shadow-xl text-sm font-semibold max-w-[92vw] text-center transition-all ' + tone;
    el.classList.remove('hidden');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.add('hidden');
    }, 3600);
  }

  function getAuthParams_() {
    if (state.sessionToken) return { jpSessionToken: state.sessionToken };
    if (state.lineUserId) return { lineUserId: state.lineUserId };
    return {};
  }

  function jsonpRequest(params, timeoutMs) {
    return new Promise((resolve, reject) => {
      const cbName = 'jp_cb_' + Date.now() + '_' + Math.floor(Math.random() * 100000);
      const queryObj = Object.assign({}, params || {}, { callback: cbName, _t: Date.now() });
      const qs = Object.keys(queryObj)
        .filter(k => queryObj[k] !== undefined && queryObj[k] !== null)
        .map(k => encodeURIComponent(k) + '=' + encodeURIComponent(String(queryObj[k])))
        .join('&');

      const script = document.createElement('script');
      script.src = API_URL + '?' + qs;
      script.async = true;

      const timer = setTimeout(() => {
        cleanup();
        reject(new Error('サーバー応答がタイムアウトしました'));
      }, timeoutMs || 35000);

      function cleanup() {
        clearTimeout(timer);
        try { delete window[cbName]; } catch (e) { window[cbName] = undefined; }
        if (script.parentNode) script.parentNode.removeChild(script);
      }

      window[cbName] = function (data) {
        cleanup();
        resolve(data);
      };
      script.onerror = function () {
        cleanup();
        reject(new Error('サーバーへの接続に失敗しました'));
      };
      document.body.appendChild(script);
    });
  }

  async function postApiRequest(payload) {
    const body = Object.assign({}, getAuthParams_(), payload || {});
    const resp = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body)
    });
    if (!resp.ok) {
      throw new Error('HTTP ' + resp.status);
    }
    return await resp.json();
  }

  function openExternalUrl_(url) {
    const safe = sanitizeHttpUrl_(url);
    if (!safe) return;
    if (typeof liff !== 'undefined' && typeof liff.isInClient === 'function' && liff.isInClient() && typeof liff.openWindow === 'function') {
      liff.openWindow({ url: safe, external: true });
    } else {
      window.open(safe, '_blank', 'noopener,noreferrer');
    }
  }

  function formatMoney_(amount, currency) {
    const cur = String(currency || 'THB').toUpperCase();
    const num = Number(amount || 0);
    return cur + ' ' + (isNaN(num) ? '0' : num.toLocaleString('en-US'));
  }

  function formatDateTimeRange_(startStr, endStr) {
    const s = String(startStr || '').replace('T', ' ').slice(0, 16);
    const e = String(endStr || '').replace('T', ' ').slice(0, 16);
    if (!s && !e) return '-';
    if (s.slice(0, 10) === e.slice(0, 10) && e.length >= 16) {
      return s + ' ～ ' + e.slice(11, 16);
    }
    return s + (e ? ' ～ ' + e : '');
  }

  function todayBangkokIso_() {
    const now = new Date(Date.now() + 7 * 3600 * 1000);
    return now.toISOString().slice(0, 10);
  }

  // ==========================================================================
  // 2. NATIVE <dialog closedby="any"> SETUP & SAFARI LIGHT-DISMISS FALLBACK
  // ==========================================================================
  function setupNativeDialogs_() {
    const dialogs = document.querySelectorAll('dialog[closedby="any"]');
    dialogs.forEach(dialog => {
      dialog.addEventListener('close', () => {
        dialog.returnValue = '';
      });
    });

    // Safari / limited-availability fallback for closedby="any"
    if (typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
      const isOutside = (e, dialog) => {
        const rect = dialog.getBoundingClientRect();
        return (
          e.clientX < rect.left ||
          e.clientX > rect.right ||
          e.clientY < rect.top ||
          e.clientY > rect.bottom
        );
      };

      for (const dialog of dialogs) {
        let pointerDownOutside = false;
        dialog.addEventListener('pointerdown', (e) => {
          pointerDownOutside = e.target === dialog && isOutside(e, dialog);
        });
        dialog.addEventListener('pointerup', (e) => {
          if (pointerDownOutside && e.target === dialog && isOutside(e, dialog)) {
            dialog.close();
          }
          pointerDownOutside = false;
        });
      }
    }
  }

  // ==========================================================================
  // 3. ACCESSIBLE TABS (MAIN 5 TABS + 3 APPROVAL SUB-TABS)
  // ==========================================================================
  const MAIN_TABS = [
    { key: 'approvals', btnId: 'tabBtnApprovals', panelId: 'panelApprovals' },
    { key: 'translate', btnId: 'tabBtnTranslate', panelId: 'panelTranslate' },
    { key: 'rooms', btnId: 'tabBtnRooms', panelId: 'panelRooms' },
    { key: 'cards', btnId: 'tabBtnCards', panelId: 'panelCards' },
    { key: 'settings', btnId: 'tabBtnSettings', panelId: 'panelSettings' }
  ];

  const SUB_TABS = [
    { key: 'leaves', btnId: 'subTabLeaves', panelId: 'subPanelLeaves' },
    { key: 'ringis', btnId: 'subTabRingis', panelId: 'subPanelRingis' },
    { key: 'vehicles', btnId: 'subTabVehicles', panelId: 'subPanelVehicles' }
  ];

  function activateMainTab(tabKey, focusTab) {
    const valid = MAIN_TABS.some(t => t.key === tabKey) ? tabKey : 'approvals';
    state.activeTab = valid;
    MAIN_TABS.forEach(t => {
      const btn = $(t.btnId);
      const panel = $(t.panelId);
      const selected = t.key === valid;
      if (btn) {
        btn.setAttribute('aria-selected', selected ? 'true' : 'false');
        btn.tabIndex = selected ? 0 : -1;
        if (selected && focusTab) btn.focus();
      }
      if (panel) panel.hidden = !selected;
    });

    if (valid === 'approvals' && !state.approvalsLoaded) {
      loadJpApprovals();
    } else if (valid === 'translate') {
      ensureLiveInterpreterBootstrap_();
    } else if (valid === 'rooms' && !state.roomsLoaded) {
      loadJpRoomData();
    } else if (valid === 'cards' && !state.bc.loaded) {
      loadJpBusinessCards(false);
    } else if (valid === 'settings') {
      loadJpTelegramStatus();
      syncLangButtons_();
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function activateSubTab(subKey, focusTab) {
    const valid = SUB_TABS.some(t => t.key === subKey) ? subKey : 'leaves';
    state.activeSubTab = valid;
    SUB_TABS.forEach(t => {
      const btn = $(t.btnId);
      const panel = $(t.panelId);
      const selected = t.key === valid;
      if (btn) {
        btn.setAttribute('aria-selected', selected ? 'true' : 'false');
        btn.tabIndex = selected ? 0 : -1;
        if (selected && focusTab) btn.focus();
      }
      if (panel) panel.hidden = !selected;
    });
  }

  function bindTablistKeyboard_(tabsConfig, activator) {
    tabsConfig.forEach((t, idx) => {
      const btn = $(t.btnId);
      if (!btn) return;
      btn.addEventListener('click', () => activator(t.key, false));
      btn.addEventListener('keydown', (e) => {
        if (e.isComposing) return;
        let nextIdx = -1;
        if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabsConfig.length;
        else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabsConfig.length) % tabsConfig.length;
        else if (e.key === 'Home') nextIdx = 0;
        else if (e.key === 'End') nextIdx = tabsConfig.length - 1;
        if (nextIdx >= 0) {
          e.preventDefault();
          activator(tabsConfig[nextIdx].key, true);
        }
      });
    });
  }

  // ==========================================================================
  // 4. AUTH & APP BOOTSTRAP (LIFF OR 4H EXTERNAL HMAC SESSION)
  // ==========================================================================
  function showScreen_(screenId) {
    ['jpLoadingScreen', 'jpAuthErrorScreen', 'jpRegisterScreen', 'jpMainApp'].forEach(id => {
      const el = $(id);
      if (el) el.classList.toggle('hidden', id !== screenId);
    });
  }

  function showAuthError_(title, message) {
    if ($('jpAuthErrorTitle')) $('jpAuthErrorTitle').textContent = title || '認証エラー';
    if ($('jpAuthErrorMessage')) $('jpAuthErrorMessage').textContent = message || 'LINE から再度開いてください。';
    showScreen_('jpAuthErrorScreen');
  }

  function enterMainApp_(userData, initialTab) {
    state.currentUser = userData;
    const displayName = userData.fullName || userData.employeeCode || '-';
    const meta = (userData.employeeCode || '-') + (userData.department ? ' ・ ' + userData.department : '');
    if ($('jpHeaderUser')) $('jpHeaderUser').textContent = displayName + '（' + meta + '）';
    if ($('jpSetUserName')) $('jpSetUserName').textContent = displayName;
    if ($('jpSetUserMeta')) $('jpSetUserMeta').textContent = meta + (userData.position ? ' ・ ' + userData.position : '');

    const isExternal = state.authMode === 'session_token';
    if ($('jpExternalBadge')) $('jpExternalBadge').classList.toggle('hidden', !isExternal);
    if ($('jpExternalBrowserCard')) $('jpExternalBrowserCard').classList.toggle('hidden', isExternal);

    showScreen_('jpMainApp');
    syncLangButtons_();
    activateMainTab(initialTab || 'approvals', false);
    if (initialTab !== 'approvals') {
      // Load approval counts quietly in background so badge is accurate
      loadJpApprovals(true);
    }
  }

  async function initJpApp() {
    showScreen_('jpLoadingScreen');
    const urlParams = new URLSearchParams(window.location.search);
    const sessionTok = (urlParams.get('s') || '').trim();
    const requestedTab = (urlParams.get('tab') || '').trim().toLowerCase();
    const overrideLiffId = (urlParams.get('liffId') || '').trim();

    // Path A: External Safari / Chrome session via 4-hour HMAC token (?s=...)
    if (sessionTok) {
      state.sessionToken = sessionTok;
      state.authMode = 'session_token';
      if ($('jpLoadingTitle')) $('jpLoadingTitle').textContent = '外部ブラウザ認証を確認中...';
      try {
        const res = await jsonpRequest({ action: 'verifyJpSession', jpSessionToken: sessionTok });
        if (res && res.success && res.found && res.data) {
          enterMainApp_(res.data, requestedTab || 'translate');
          return;
        }
        showAuthError_(
          'セッションの有効期限が切れました',
          (res && res.error) || 'セキュリティ保護のため、LINE アプリ内のメニューから再度開いてください。'
        );
      } catch (err) {
        showAuthError_('接続エラー', err.message || 'サーバーに接続できませんでした。');
      }
      return;
    }

    // Path B: LINE LIFF Auth
    const effectiveLiffId = overrideLiffId || JP_LIFF_ID;
    if (!effectiveLiffId || effectiveLiffId === 'REPLACE_WITH_JP_LIFF_ID') {
      showAuthError_(
        'LIFF ID 未設定',
        '日本語ポータル用の LINE LIFF ID がまだ設定されていません。管理者へご連絡ください。'
      );
      return;
    }

    if (typeof liff === 'undefined') {
      showAuthError_('LINE SDK 読込エラー', 'LINE LIFF SDK を読み込めませんでした。通信環境をご確認のうえ再読み込みしてください。');
      return;
    }

    try {
      if ($('jpLoadingTitle')) $('jpLoadingTitle').textContent = 'LINE アカウントを確認中...';
      await liff.init({ liffId: effectiveLiffId });

      if (!liff.isLoggedIn()) {
        liff.login();
        return;
      }

      const profile = await liff.getProfile();
      state.lineUserId = profile.userId;
      state.authMode = 'line_user_id';

      if ($('jpLoadingTitle')) $('jpLoadingTitle').textContent = '社内データベースへ接続中...';
      const checkRes = await jsonpRequest({ action: 'checkEmployee', lineUserId: state.lineUserId });
      if (checkRes && checkRes.success && checkRes.found && checkRes.data) {
        enterMainApp_(checkRes.data, requestedTab || 'approvals');
      } else {
        showScreen_('jpRegisterScreen');
      }
    } catch (err) {
      showAuthError_('起動エラー', err.message || 'LINE 認証に失敗しました。');
    }
  }

  async function handleJpRegisterSubmit_(e) {
    e.preventDefault();
    const empCode = ($('jpRegEmpCode') ? $('jpRegEmpCode').value : '').trim().toUpperCase();
    const birthdate = ($('jpRegBirthdate') ? $('jpRegBirthdate').value : '').replace(/[^0-9]/g, '');
    if (!empCode) {
      showToast('従業員コードを入力してください', 'error');
      return;
    }
    if (birthdate.length !== 8) {
      showToast('生年月日は8桁の数字で入力してください', 'error');
      return;
    }

    const btn = $('btnJpRegisterSubmit');
    if (btn) {
      btn.disabled = true;
      btn.textContent = '確認中...';
    }
    try {
      const res = await jsonpRequest({
        action: 'registerEmployee',
        empId: empCode,
        birthdate: birthdate,
        lineUserId: state.lineUserId
      });
      if (res && res.success && res.found && res.data) {
        showToast('アカウント連携が完了しました', 'success');
        enterMainApp_(res.data, 'approvals');
      } else {
        showToast((res && res.error) || 'アカウント連携に失敗しました', 'error');
      }
    } catch (err) {
      showToast('通信エラー: ' + err.message, 'error');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '連携を完了して開始する';
      }
    }
  }

  // ==========================================================================
  // 5. TAB 1: 承認 (APPROVALS — LEAVES, RINGI, EXECUTIVE VEHICLES)
  // ==========================================================================
  function updateApprovalBadges_() {
    const lc = state.approvals.leaves.length;
    const rc = state.approvals.ringis.length;
    const vc = state.approvals.vehicles.length;
    const total = lc + rc + vc;

    if ($('badgeSubLeaves')) $('badgeSubLeaves').textContent = String(lc);
    if ($('badgeSubRingis')) $('badgeSubRingis').textContent = String(rc);
    if ($('badgeSubVehicles')) $('badgeSubVehicles').textContent = String(vc);

    const mainBadge = $('badgeTabApprovals');
    if (mainBadge) {
      mainBadge.textContent = total > 99 ? '99+' : String(total);
      mainBadge.classList.toggle('hidden', total === 0);
    }
  }

  async function loadJpApprovals(silent) {
    const loader = $('jpApprovalsLoading');
    if (!silent && loader) loader.classList.remove('hidden');
    try {
      const res = await jsonpRequest(Object.assign({ action: 'getJpPendingApprovals' }, getAuthParams_()), 40000);
      if (!res || !res.success) {
        if (!silent) showToast((res && res.error) || '承認一覧の取得に失敗しました', 'error');
        return;
      }
      state.approvals = {
        leaves: Array.isArray(res.leaves) ? res.leaves : [],
        ringis: Array.isArray(res.ringis) ? res.ringis : [],
        vehicles: Array.isArray(res.vehicles) ? res.vehicles : []
      };
      state.approvalsLoaded = true;
      updateApprovalBadges_();
      renderAllApprovalPanels_();

      // Auto-select first non-empty subtab on initial load if current subtab is empty
      if (!silent) {
        if (state.activeSubTab === 'leaves' && state.approvals.leaves.length === 0) {
          if (state.approvals.ringis.length > 0) activateSubTab('ringis', false);
          else if (state.approvals.vehicles.length > 0) activateSubTab('vehicles', false);
        }
      }
    } catch (err) {
      if (!silent) showToast('読込エラー: ' + err.message, 'error');
    } finally {
      if (loader) loader.classList.add('hidden');
    }
  }

  function renderEmptyCard_(label) {
    return '<div class="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-2 shadow-sm">' +
      '<div class="text-3xl" aria-hidden="true">✨</div>' +
      '<p class="text-sm font-bold text-slate-700">' + escapeHtml_(label) + '</p>' +
      '<p class="text-xs text-slate-400">現在、承認待ちの申請はありません</p>' +
      '</div>';
  }

  function renderAllApprovalPanels_() {
    renderLeavesPanel_();
    renderRingisPanel_();
    renderVehiclesPanel_();
  }

  function renderLeavesPanel_() {
    const el = $('subPanelLeaves');
    if (!el) return;
    const list = state.approvals.leaves;
    if (!list.length) {
      el.innerHTML = renderEmptyCard_('未承認の休暇申請はありません');
      return;
    }

    el.innerHTML = list.map(lv => {
      const hasAtt = Boolean(sanitizeHttpUrl_(lv.attachmentUrl));
      const period = escapeHtml_(lv.startDate) + ' ' + escapeHtml_(lv.startTime) + ' ～ ' +
        escapeHtml_(lv.endDate) + ' ' + escapeHtml_(lv.endTime);
      const durationTxt = (lv.totalDays ? lv.totalDays + '日 / ' : '') + escapeHtml_(lv.totalHours || '0') + '時間';
      return '<article class="jp-card bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3" data-doc-no="' + escapeHtml_(lv.docNo) + '">' +
        '<div class="flex items-start justify-between gap-2">' +
          '<div class="min-w-0">' +
            '<div class="flex items-center gap-1.5 flex-wrap">' +
              '<span class="text-[11px] font-mono font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md">' + escapeHtml_(lv.docNo) + '</span>' +
              '<span class="text-[11px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-md">' + escapeHtml_(lv.stageJa || '承認待ち') + '</span>' +
            '</div>' +
            '<h3 class="text-sm font-bold text-slate-900 mt-1.5">' + escapeHtml_(lv.fullName) + ' <span class="text-xs font-normal text-slate-500">(' + escapeHtml_(lv.employeeCode) + '・' + escapeHtml_(lv.department) + ')</span></h3>' +
          '</div>' +
          '<button type="button" class="jp-orig-btn shrink-0" data-action="toggle-orig" aria-pressed="false">原文</button>' +
        '</div>' +
        '<div class="bg-slate-50 rounded-xl border border-slate-200/80 p-3 space-y-1.5 text-xs">' +
          '<div class="flex justify-between gap-2"><span class="text-slate-500 shrink-0">休暇区分</span><span class="font-bold text-slate-900 text-right">' + escapeHtml_(lv.leaveTypeJa) + '</span></div>' +
          '<div class="flex justify-between gap-2"><span class="text-slate-500 shrink-0">期間</span><span class="font-semibold text-slate-800 text-right">' + period + '</span></div>' +
          '<div class="flex justify-between gap-2"><span class="text-slate-500 shrink-0">日数・時間</span><span class="font-bold text-blue-900 text-right">' + durationTxt + '</span></div>' +
          (lv.reasonJa ? '<div class="pt-1.5 border-t border-slate-200"><span class="block text-[11px] text-slate-500 mb-0.5">理由</span><p class="text-slate-800 leading-relaxed whitespace-pre-wrap">' + escapeHtml_(lv.reasonJa) + '</p></div>' : '') +
          '<div class="jp-orig-block hidden pt-2 mt-1.5 border-t border-dashed border-slate-300 text-[11px] text-slate-600 space-y-0.5">' +
            '<div class="font-bold text-slate-500">🇹🇭 原文（タイ語）</div>' +
            '<div>区分：' + escapeHtml_(lv.origLeaveType || '-') + '</div>' +
            '<div>理由：' + escapeHtml_(lv.origReason || '-') + '</div>' +
          '</div>' +
        '</div>' +
        (hasAtt
          ? '<button type="button" class="min-h-[40px] w-full rounded-xl border border-blue-200 bg-blue-50/70 text-blue-800 text-xs font-bold" data-action="preview-attach" data-url="' + escapeHtml_(lv.attachmentUrl) + '" data-preview="' + escapeHtml_(lv.attachmentPreviewUrl || lv.attachmentUrl) + '">📎 添付書類（診断書等）を確認</button>'
          : '') +
        '<div class="grid grid-cols-2 gap-2 pt-0.5">' +
          '<button type="button" class="jp-tap rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-sm active:scale-[0.98] transition" data-action="approve-lv" data-doc-no="' + escapeHtml_(lv.docNo) + '">✅ 承認</button>' +
          '<button type="button" class="jp-tap rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-xs active:scale-[0.98] transition" data-action="reject-lv" data-doc-no="' + escapeHtml_(lv.docNo) + '">❌ 却下</button>' +
        '</div>' +
      '</article>';
    }).join('');
  }

  function renderRingisPanel_() {
    const el = $('subPanelRingis');
    if (!el) return;
    const list = state.approvals.ringis;
    if (!list.length) {
      el.innerHTML = renderEmptyCard_('未決裁の稟議書はありません');
      return;
    }

    el.innerHTML = list.map(rg => {
      const amountTxt = formatMoney_(rg.amount, rg.currency);
      const isHigh = rg.amount > 25000;
      return '<article class="jp-card bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3" data-ringi-id="' + escapeHtml_(rg.ringiId) + '">' +
        '<div class="flex items-start justify-between gap-2">' +
          '<div class="min-w-0">' +
            '<div class="flex items-center gap-1.5 flex-wrap">' +
              '<span class="text-[11px] font-mono font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-md">' + escapeHtml_(rg.ringiId) + '</span>' +
              '<span class="text-[11px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-md">' + escapeHtml_(rg.statusJa) + '</span>' +
              (rg.isConfidential ? '<span class="text-[11px] font-bold text-rose-700 bg-rose-100 px-2 py-0.5 rounded-md">🔒 極秘</span>' : '') +
            '</div>' +
            '<h3 class="text-sm font-bold text-slate-900 mt-1.5 leading-snug">' + escapeHtml_(rg.projectNameJa) + '</h3>' +
          '</div>' +
          '<button type="button" class="jp-orig-btn shrink-0" data-action="toggle-orig" aria-pressed="false">原文</button>' +
        '</div>' +
        '<div class="bg-slate-50 rounded-xl border border-slate-200/80 p-3 space-y-1.5 text-xs">' +
          '<div class="flex justify-between items-baseline gap-2">' +
            '<span class="text-slate-500">申請金額</span>' +
            '<span class="text-base font-bold text-slate-900 font-mono">' + escapeHtml_(amountTxt) + (isHigh ? ' <span class="text-[10px] font-sans font-bold text-amber-700">（社長/FM基準）</span>' : '') + '</span>' +
          '</div>' +
          '<div class="flex justify-between gap-2"><span class="text-slate-500">申請者</span><span class="font-semibold text-slate-800">' + escapeHtml_(rg.requesterName) + '（' + escapeHtml_(rg.department) + '）</span></div>' +
          (rg.attachmentCount > 0 ? '<div class="flex justify-between gap-2"><span class="text-slate-500">添付書類</span><span class="font-bold text-blue-700">📎 ' + rg.attachmentCount + ' 件</span></div>' : '') +
          (rg.purposeSummaryJa ? '<div class="pt-1.5 border-t border-slate-200 text-slate-700 leading-relaxed">' + escapeHtml_(rg.purposeSummaryJa) + '</div>' : '') +
          '<div class="jp-orig-block hidden pt-2 mt-1.5 border-t border-dashed border-slate-300 text-[11px] text-slate-600 space-y-0.5">' +
            '<div class="font-bold text-slate-500">🇹🇭 原文（タイ語）</div>' +
            '<div>件名：' + escapeHtml_(rg.origProjectName || '-') + '</div>' +
            '<div>目的：' + escapeHtml_(rg.origPurposeReason || '-') + '</div>' +
          '</div>' +
        '</div>' +
        '<button type="button" class="jp-tap w-full rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white font-bold text-xs shadow-sm active:scale-[0.98] transition" data-action="open-ringi" data-ringi-id="' + escapeHtml_(rg.ringiId) + '">🔍 詳細・添付書類を確認して決裁する</button>' +
      '</article>';
    }).join('');
  }

  function renderVehiclesPanel_() {
    const el = $('subPanelVehicles');
    if (!el) return;
    const list = state.approvals.vehicles;
    if (!list.length) {
      el.innerHTML = renderEmptyCard_('未承認の役員車両申請はありません');
      return;
    }

    el.innerHTML = list.map(v => {
      const timeRange = formatDateTimeRange_(v.startDateTime, v.endDateTime);
      return '<article class="jp-card bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3" data-doc-no="' + escapeHtml_(v.bookingNo) + '">' +
        '<div class="flex items-start justify-between gap-2">' +
          '<div class="min-w-0">' +
            '<div class="flex items-center gap-1.5 flex-wrap">' +
              '<span class="text-[11px] font-mono font-bold text-teal-700 bg-teal-50 px-2 py-0.5 rounded-md">' + escapeHtml_(v.bookingNo) + '</span>' +
              '<span class="text-[11px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-md">' + escapeHtml_(v.statusJa || '承認待ち') + '</span>' +
            '</div>' +
            '<h3 class="text-sm font-bold text-slate-900 mt-1.5">🚘 ' + escapeHtml_(v.vehicleName) + '</h3>' +
          '</div>' +
          '<button type="button" class="jp-orig-btn shrink-0" data-action="toggle-orig" aria-pressed="false">原文</button>' +
        '</div>' +
        '<div class="bg-slate-50 rounded-xl border border-slate-200/80 p-3 space-y-1.5 text-xs">' +
          '<div class="flex justify-between gap-2"><span class="text-slate-500 shrink-0">申請者</span><span class="font-semibold text-slate-900 text-right">' + escapeHtml_(v.fullName) + '（' + escapeHtml_(v.department) + '）</span></div>' +
          '<div class="flex justify-between gap-2"><span class="text-slate-500 shrink-0">利用日時</span><span class="font-semibold text-slate-800 text-right">' + escapeHtml_(timeRange) + '</span></div>' +
          '<div class="flex justify-between gap-2"><span class="text-slate-500 shrink-0">行き先</span><span class="font-bold text-slate-900 text-right">' + escapeHtml_(v.destinationJa || '-') + '</span></div>' +
          '<div class="flex justify-between gap-2"><span class="text-slate-500 shrink-0">乗車・運転</span><span class="font-semibold text-slate-800 text-right">' + escapeHtml_(v.passengerCount) + '名 ／ ' + escapeHtml_(v.driverJa || '-') + '</span></div>' +
          (v.purposeJa ? '<div class="pt-1.5 border-t border-slate-200"><span class="block text-[11px] text-slate-500 mb-0.5">用件</span><p class="text-slate-800 leading-relaxed">' + escapeHtml_(v.purposeJa) + '</p></div>' : '') +
          '<div class="jp-orig-block hidden pt-2 mt-1.5 border-t border-dashed border-slate-300 text-[11px] text-slate-600 space-y-0.5">' +
            '<div class="font-bold text-slate-500">🇹🇭 原文（タイ語）</div>' +
            '<div>行き先：' + escapeHtml_(v.origDestination || '-') + '</div>' +
            '<div>用件：' + escapeHtml_(v.origPurpose || '-') + '</div>' +
            '<div>運転手：' + escapeHtml_(v.origDriver || '-') + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="grid grid-cols-2 gap-2 pt-0.5">' +
          '<button type="button" class="jp-tap rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-sm active:scale-[0.98] transition" data-action="approve-veh" data-doc-no="' + escapeHtml_(v.bookingNo) + '">✅ 承認</button>' +
          '<button type="button" class="jp-tap rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-xs active:scale-[0.98] transition" data-action="reject-veh" data-doc-no="' + escapeHtml_(v.bookingNo) + '">❌ 却下</button>' +
        '</div>' +
      '</article>';
    }).join('');
  }

  function removeApprovalItemInPlace_(category, idKey, targetId) {
    state.approvals[category] = state.approvals[category].filter(item => item[idKey] !== targetId);
    updateApprovalBadges_();
    renderAllApprovalPanels_();
  }

  async function executeQuickApproval_(docNo, category, triggerBtn) {
    if (state.submitting) return;
    state.submitting = true;
    const origText = triggerBtn ? triggerBtn.textContent : '';
    if (triggerBtn) {
      triggerBtn.disabled = true;
      triggerBtn.textContent = '処理中...';
    }
    try {
      const res = await postApiRequest({
        action: 'processJpApproval',
        docNo: docNo,
        decision: 'APPROVE'
      });
      if (res && res.success) {
        removeApprovalItemInPlace_(category, category === 'vehicles' ? 'bookingNo' : 'docNo', docNo);
        showToast(docNo + ' を承認しました', 'success');
      } else {
        showToast((res && res.error) || '承認処理に失敗しました', 'error');
        if (triggerBtn) {
          triggerBtn.disabled = false;
          triggerBtn.textContent = origText;
        }
      }
    } catch (err) {
      showToast('通信エラー: ' + err.message, 'error');
      if (triggerBtn) {
        triggerBtn.disabled = false;
        triggerBtn.textContent = origText;
      }
    } finally {
      state.submitting = false;
    }
  }

  function openRejectDialog_(docNo, category) {
    state.rejectTarget = { docNo: docNo, category: category };
    const isVeh = category === 'vehicles';
    const item = isVeh
      ? state.approvals.vehicles.find(v => v.bookingNo === docNo)
      : state.approvals.leaves.find(l => l.docNo === docNo);

    if ($('jpRejectDialogTitle')) {
      $('jpRejectDialogTitle').textContent = isVeh ? '🚗 役員車両申請の却下' : '🌴 休暇申請の却下';
    }
    if ($('jpRejectDocMeta')) {
      $('jpRejectDocMeta').textContent = item
        ? (docNo + ' ・ ' + (item.fullName || '') + (isVeh ? '（' + (item.vehicleName || '') + '）' : '（' + (item.leaveTypeJa || '') + '）'))
        : docNo;
    }
    if ($('jpRejectComment')) $('jpRejectComment').value = '';

    const reasons = isVeh ? VEHICLE_REJECT_REASONS_JA : LEAVE_REJECT_REASONS_JA;
    const quickWrap = $('jpRejectQuickBtns');
    if (quickWrap) {
      quickWrap.innerHTML = reasons.map(r =>
        '<button type="button" class="min-h-[44px] w-full text-left px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-rose-50 hover:border-rose-300 text-xs font-semibold text-slate-800 transition" data-quick-reason="' + escapeHtml_(r) + '">💬 ' + escapeHtml_(r) + '</button>'
      ).join('');
    }

    const dlg = $('jpRejectDialog');
    if (dlg && typeof dlg.showModal === 'function') dlg.showModal();
  }

  async function confirmRejectDialog_() {
    if (!state.rejectTarget || state.submitting) return;
    const comment = ($('jpRejectComment') ? $('jpRejectComment').value : '').trim();
    if (!comment) {
      showToast('却下理由を選択または入力してください', 'error');
      if ($('jpRejectComment')) $('jpRejectComment').focus();
      return;
    }
    const { docNo, category } = state.rejectTarget;
    const btn = $('btnJpRejectConfirm');
    state.submitting = true;
    if (btn) {
      btn.disabled = true;
      btn.textContent = '送信中...';
    }
    try {
      const res = await postApiRequest({
        action: 'processJpApproval',
        docNo: docNo,
        decision: 'REJECT',
        comment: comment
      });
      if (res && res.success) {
        const dlg = $('jpRejectDialog');
        if (dlg && dlg.open) dlg.close('rejected');
        removeApprovalItemInPlace_(category, category === 'vehicles' ? 'bookingNo' : 'docNo', docNo);
        showToast(docNo + ' を却下しました（タイ語翻訳済み）', 'success');
      } else {
        showToast((res && res.error) || '却下処理に失敗しました', 'error');
      }
    } catch (err) {
      showToast('通信エラー: ' + err.message, 'error');
    } finally {
      state.submitting = false;
      if (btn) {
        btn.disabled = false;
        btn.textContent = '❌ 却下を確定する';
      }
    }
  }

  // Ringi Detail Dialog
  async function openRingiDialog_(ringiId) {
    state.ringiDetailCache = null;
    state.ringiShowOrig = false;
    const origBtn = $('btnJpRingiOrigToggle');
    if (origBtn) origBtn.setAttribute('aria-pressed', 'false');
    if ($('jpRingiDialogSub')) $('jpRingiDialogSub').textContent = ringiId;
    if ($('jpRingiDialogTitle')) $('jpRingiDialogTitle').textContent = '稟議書を読み込み中...';
    if ($('jpRingiDialogBody')) {
      $('jpRingiDialogBody').innerHTML = '<div class="py-8 text-center space-y-2"><div class="w-7 h-7 mx-auto border-4 border-indigo-200 border-t-indigo-700 rounded-full animate-spin"></div><p class="text-xs text-slate-500">詳細と日本語訳を取得しています...</p></div>';
    }
    if ($('jpRingiDecisionArea')) $('jpRingiDecisionArea').classList.add('hidden');
    if ($('jpRingiComment')) $('jpRingiComment').value = '';

    const dlg = $('jpRingiDialog');
    if (dlg && typeof dlg.showModal === 'function') dlg.showModal();

    try {
      const res = await jsonpRequest(Object.assign({ action: 'getJpRingiDetail', ringiId: ringiId }, getAuthParams_()), 40000);
      if (!res || !res.success || !res.data) {
        if ($('jpRingiDialogBody')) {
          $('jpRingiDialogBody').innerHTML = '<div class="p-4 rounded-xl bg-rose-50 text-rose-700 text-xs font-semibold">' + escapeHtml_((res && res.error) || '稟議書の取得に失敗しました') + '</div>';
        }
        return;
      }
      state.ringiDetailCache = res;
      renderRingiDialogBody_();
    } catch (err) {
      if ($('jpRingiDialogBody')) {
        $('jpRingiDialogBody').innerHTML = '<div class="p-4 rounded-xl bg-rose-50 text-rose-700 text-xs font-semibold">読込エラー：' + escapeHtml_(err.message) + '</div>';
      }
    }
  }

  function renderRingiDialogBody_() {
    const res = state.ringiDetailCache;
    if (!res || !res.data) return;
    const d = res.data;
    const orig = res.orig || {};
    const useOrig = state.ringiShowOrig;

    if ($('jpRingiDialogSub')) {
      $('jpRingiDialogSub').textContent = d.ringiId + ' ・ ' + d.statusJa + (d.isConfidential ? ' 🔒 極秘' : '');
    }
    if ($('jpRingiDialogTitle')) {
      $('jpRingiDialogTitle').textContent = useOrig ? (orig.projectName || d.projectNameJa) : d.projectNameJa;
    }

    const pick = (jaVal, origVal) => escapeHtml_(useOrig ? (origVal || jaVal || '-') : (jaVal || '-'));

    const payTermsHtml = (Array.isArray(d.paymentTerms) && d.paymentTerms.length > 0)
      ? '<div class="bg-slate-50 rounded-xl border border-slate-200 p-3 space-y-1.5">' +
          '<h4 class="text-[11px] font-bold text-slate-500">支払条件</h4>' +
          d.paymentTerms.map((pt, i) =>
            '<div class="text-xs text-slate-800 flex justify-between gap-2">' +
              '<span>' + (i + 1) + '. ' + pick(pt.descriptionJa, pt.origDescription) + '</span>' +
              '<span class="font-mono font-bold shrink-0">' + escapeHtml_(pt.percent ? pt.percent + '%' : (pt.amount || '')) + '</span>' +
            '</div>'
          ).join('') +
        '</div>'
      : '';

    const attHtml = (Array.isArray(d.attachments) && d.attachments.length > 0)
      ? '<div class="bg-blue-50/70 rounded-xl border border-blue-200 p-3 space-y-1.5">' +
          '<h4 class="text-[11px] font-bold text-blue-900">📎 添付書類（' + d.attachments.length + '件）</h4>' +
          d.attachments.map(att =>
            '<a href="' + escapeHtml_(att.url) + '" target="_blank" rel="noopener noreferrer" class="min-h-[42px] flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white border border-blue-200 text-xs font-bold text-blue-800 hover:bg-blue-50">' +
              '<span class="truncate">📄 ' + escapeHtml_(att.name) + '</span>' +
              '<span class="shrink-0">開く ↗</span>' +
            '</a>'
          ).join('') +
        '</div>'
      : '';

    const wf = d.workflow || {};
    const chainRows = [];
    if (wf.confirmerId) {
      chainRows.push('確認者：' + escapeHtml_(wf.confirmerName) + ' [' + escapeHtml_(wf.confirmerStatus || '待機') + ']' +
        (wf.confirmerCommentJa ? ' — ' + pick(wf.confirmerCommentJa, orig.confirmerComment) : ''));
    }
    if (wf.managerId) {
      chainRows.push('部長：' + escapeHtml_(wf.managerName) + ' [' + escapeHtml_(wf.managerStatus || '待機') + ']' +
        (wf.managerCommentJa ? ' — ' + pick(wf.managerCommentJa, orig.managerComment) : ''));
    }
    if (wf.approverId) {
      chainRows.push('決裁者：' + escapeHtml_(wf.approverName) + ' [' + escapeHtml_(wf.approverStatus || '待機') + ']' +
        (wf.approverCommentJa ? ' — ' + pick(wf.approverCommentJa, orig.approverComment) : ''));
    }

    const bodyEl = $('jpRingiDialogBody');
    if (bodyEl) {
      bodyEl.innerHTML =
        (useOrig ? '<div class="text-[11px] font-bold text-blue-800 bg-blue-50 border border-blue-200 rounded-xl px-3 py-1.5">🇹🇭 原文（タイ語）を表示中です</div>' : '') +
        '<div class="rounded-2xl bg-indigo-50 border border-indigo-200 p-3.5 flex items-center justify-between gap-2">' +
          '<div>' +
            '<div class="text-[11px] font-bold text-indigo-700">申請金額</div>' +
            '<div class="text-xl font-bold font-mono text-indigo-950">' + escapeHtml_(formatMoney_(d.amount, d.currency)) + '</div>' +
          '</div>' +
          '<div class="text-right text-xs text-indigo-900">' +
            '<div class="font-bold">' + escapeHtml_(d.requesterName) + '</div>' +
            '<div class="text-[11px] text-indigo-700">' + escapeHtml_(d.department) + ' ・ ' + escapeHtml_(d.issuedDate) + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="space-y-2.5 text-xs">' +
          '<div class="bg-slate-50 rounded-xl border border-slate-200 p-3 space-y-1">' +
            '<h4 class="text-[11px] font-bold text-slate-500">目的・理由</h4>' +
            '<p class="text-slate-800 leading-relaxed whitespace-pre-wrap">' + pick(d.purposeReasonJa, orig.purposeReason) + '</p>' +
          '</div>' +
          '<div class="bg-slate-50 rounded-xl border border-slate-200 p-3 space-y-1">' +
            '<h4 class="text-[11px] font-bold text-slate-500">期待される効果・結果</h4>' +
            '<p class="text-slate-800 leading-relaxed whitespace-pre-wrap">' + pick(d.resultsEffectsJa, orig.resultsEffects) + '</p>' +
          '</div>' +
          '<div class="bg-slate-50 rounded-xl border border-slate-200 p-3 space-y-1.5">' +
            '<h4 class="text-[11px] font-bold text-slate-500">価格妥当性チェック</h4>' +
            '<div><strong>相見積比較：</strong>' + escapeHtml_(d.comparePriceDealJa) + (d.comparePriceReasonJa ? '（' + pick(d.comparePriceReasonJa, orig.comparePriceReason) + '）' : '') + '</div>' +
            '<div><strong>価格交渉：</strong>' + escapeHtml_(d.negotiateDealJa) + (d.negotiateReasonJa ? '（' + pick(d.negotiateReasonJa, orig.negotiateReason) + '）' : '') + '</div>' +
            '<div><strong>最安値選定：</strong>' + escapeHtml_(d.lowestPriceDealJa) + (d.lowestPriceReasonJa ? '（' + pick(d.lowestPriceReasonJa, orig.lowestPriceReason) + '）' : '') + '</div>' +
            (d.priceDetailsJa ? '<div class="pt-1 border-t border-slate-200 text-slate-700 whitespace-pre-wrap">' + pick(d.priceDetailsJa, orig.priceDetails) + '</div>' : '') +
          '</div>' +
          payTermsHtml +
          attHtml +
          (chainRows.length > 0
            ? '<div class="bg-slate-50 rounded-xl border border-slate-200 p-3 space-y-1"><h4 class="text-[11px] font-bold text-slate-500">承認ルート・履歴</h4>' +
                chainRows.map(r => '<div class="text-xs text-slate-700">' + r + '</div>').join('') +
              '</div>'
            : '') +
        '</div>';
    }

    // Decision buttons (Rule 39 compliant)
    const decArea = $('jpRingiDecisionArea');
    const btnsWrap = $('jpRingiActionBtns');
    if (decArea && btnsWrap) {
      const actions = Array.isArray(res.availableActions) ? res.availableActions : [];
      if (res.canDecide && actions.length > 0) {
        decArea.classList.remove('hidden');
        const ACTION_UI = {
          APPROVE: { label: '✅ 承認・確認する', cls: 'bg-emerald-600 hover:bg-emerald-700 text-white' },
          APPROVE_BY_FM: { label: '✅ 工場長（FM）代理決裁で承認', cls: 'bg-emerald-600 hover:bg-emerald-700 text-white' },
          WAIT_CEO_EMAIL: { label: '✉️ 社長へメール送付済み（承認待ち）', cls: 'bg-amber-500 hover:bg-amber-600 text-slate-950' },
          APPROVE_CEO_EMAIL: { label: '✅ 社長メール承認受領・最終承認', cls: 'bg-blue-700 hover:bg-blue-800 text-white' },
          HOLD: { label: '⏸️ 保留（Holding）にする', cls: 'bg-slate-200 hover:bg-slate-300 text-slate-900' },
          REJECT: { label: '❌ 却下（Disapproved）にする', cls: 'bg-rose-600 hover:bg-rose-700 text-white' }
        };
        btnsWrap.innerHTML = actions.map(act => {
          const ui = ACTION_UI[act] || { label: act, cls: 'bg-slate-800 text-white' };
          return '<button type="button" class="jp-tap w-full rounded-xl font-bold text-xs shadow-sm transition ' + ui.cls + '" data-ringi-action="' + escapeHtml_(act) + '">' + escapeHtml_(ui.label) + '</button>';
        }).join('');
      } else {
        decArea.classList.add('hidden');
        btnsWrap.innerHTML = '';
      }
    }
  }

  async function submitRingiDecision_(ringiAction, triggerBtn) {
    if (!state.ringiDetailCache || !state.ringiDetailCache.data || state.submitting) return;
    const d = state.ringiDetailCache.data;
    const comment = ($('jpRingiComment') ? $('jpRingiComment').value : '').trim();

    if ((ringiAction === 'REJECT' || ringiAction === 'HOLD') && !comment) {
      showToast('却下または保留の場合はコメントをご記入ください', 'error');
      if ($('jpRingiComment')) $('jpRingiComment').focus();
      return;
    }

    state.submitting = true;
    const origText = triggerBtn ? triggerBtn.textContent : '';
    if (triggerBtn) {
      triggerBtn.disabled = true;
      triggerBtn.textContent = '送信中...';
    }
    try {
      const res = await postApiRequest({
        action: 'submitJpRingiApproval',
        ringiId: d.ringiId,
        ringiAction: ringiAction,
        comment: comment,
        expectedStage: state.ringiDetailCache.stage || d.status
      });
      if (res && res.success) {
        const dlg = $('jpRingiDialog');
        if (dlg && dlg.open) dlg.close(ringiAction);

        if (ringiAction === 'HOLD' || ringiAction === 'WAIT_CEO_EMAIL') {
          showToast(d.ringiId + ' のステータスを更新しました（' + (res.newStatusJa || res.newStatus) + '）', 'success');
          loadJpApprovals(true);
        } else {
          removeApprovalItemInPlace_('ringis', 'ringiId', d.ringiId);
          showToast(d.ringiId + ' の決裁を保存しました', 'success');
        }
      } else {
        showToast((res && res.error) || '決裁の保存に失敗しました', 'error');
        if (res && res.alreadyHandled) {
          const dlg = $('jpRingiDialog');
          if (dlg && dlg.open) dlg.close();
          loadJpApprovals(true);
        }
      }
    } catch (err) {
      showToast('通信エラー: ' + err.message, 'error');
    } finally {
      state.submitting = false;
      if (triggerBtn) {
        triggerBtn.disabled = false;
        triggerBtn.textContent = origText;
      }
    }
  }

  // Event delegation on approvals panels
  function bindApprovalPanelEvents_() {
    const panel = $('panelApprovals');
    if (!panel) return;
    panel.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-action]');
      if (!btn) return;
      const act = btn.getAttribute('data-action');
      const docNo = btn.getAttribute('data-doc-no') || '';

      if (act === 'toggle-orig') {
        const card = btn.closest('.jp-card');
        const origBlock = card ? card.querySelector('.jp-orig-block') : null;
        if (origBlock) {
          const isPressed = btn.getAttribute('aria-pressed') === 'true';
          btn.setAttribute('aria-pressed', isPressed ? 'false' : 'true');
          origBlock.classList.toggle('hidden', isPressed);
        }
      } else if (act === 'approve-lv') {
        executeQuickApproval_(docNo, 'leaves', btn);
      } else if (act === 'reject-lv') {
        openRejectDialog_(docNo, 'leaves');
      } else if (act === 'approve-veh') {
        executeQuickApproval_(docNo, 'vehicles', btn);
      } else if (act === 'reject-veh') {
        openRejectDialog_(docNo, 'vehicles');
      } else if (act === 'open-ringi') {
        openRingiDialog_(btn.getAttribute('data-ringi-id') || '');
      } else if (act === 'preview-attach') {
        const rawUrl = sanitizeHttpUrl_(btn.getAttribute('data-url'));
        const prevUrl = sanitizeHttpUrl_(btn.getAttribute('data-preview')) || rawUrl;
        if ($('jpAttachImg')) $('jpAttachImg').src = prevUrl;
        if ($('jpAttachExternalLink')) $('jpAttachExternalLink').href = rawUrl;
        const dlg = $('jpAttachDialog');
        if (dlg && typeof dlg.showModal === 'function') dlg.showModal();
      }
    });
  }

  // ==========================================================================
  // 6. TAB 2: 通訳 (LIVE INTERPRETER: gemini-3.8-live & 3.5-live-translate-preview)
  // ==========================================================================
  async function ensureLiveInterpreterBootstrap_() {
    const lv = state.live;
    if (lv.bootstrapped && lv.apiKey) return lv.apiKey;
    try {
      const res = await jsonpRequest(Object.assign({ action: 'getJpLiveInterpreterBootstrap' }, getAuthParams_()));
      if (res && res.success) {
        lv.apiKey = res.apiKey || '';
        lv.glossary = Array.isArray(res.glossary) ? res.glossary : [];
        lv.bootstrapped = true;
        if ($('jpGlossaryBadge')) {
          $('jpGlossaryBadge').textContent = '工場専門用語 ' + lv.glossary.length + '件 読込済';
        }
        return lv.apiKey;
      }
      showToast((res && res.error) || '通訳キーの取得に失敗しました', 'error');
    } catch (err) {
      showToast('通訳設定の読込エラー: ' + err.message, 'error');
    }
    return '';
  }

  function formatGlossaryForPrompt_(glossary) {
    if (!Array.isArray(glossary) || glossary.length === 0) return '';
    const lines = [];
    for (let i = 0; i < glossary.length && lines.length < 50; i++) {
      const g = glossary[i];
      if (g && g.termTh && g.termJa) {
        lines.push('- ' + g.termTh + ' = ' + g.termJa + (g.termEn ? ' (' + g.termEn + ')' : ''));
      }
    }
    return lines.length > 0 ? '\n\nMINAMIDA FACTORY GLOSSARY (always prefer these exact terms):\n' + lines.join('\n') : '';
  }

  function buildJpOneOnOnePrompt_(glossary) {
    return 'You are a strict real-time two-way simultaneous interpreter for Minamida (Thailand) Co., Ltd. (cold forging & CNC precision parts factory). ' +
      'AUTOMATIC TWO-WAY RULE: When the speaker speaks THAI, translate directly into natural, polite business JAPANESE (日本語・丁寧語). ' +
      'When the speaker speaks JAPANESE, translate directly into natural, polite THAI (ภาษาไทยสุภาพ). ' +
      'If English is spoken, translate into polite Japanese. ' +
      'Output ONLY the translation in the target language. NEVER converse, NEVER answer questions, NEVER repeat the source language, and stay completely silent on noise or silence.' +
      formatGlossaryForPrompt_(glossary);
  }

  function buildJpMeetingListenPrompt_(glossary) {
    return 'You are a strict simultaneous interpreter listening to a Thai-Japanese factory meeting for a Japanese executive. ' +
      'Translate incoming Thai or English speech directly into clear, concise, polite business Japanese (日本語・丁寧語). ' +
      'Do NOT translate Japanese speech. Output ONLY the Japanese translation. Stay silent on noise or silence.' +
      formatGlossaryForPrompt_(glossary);
  }

  function setLiveMode_(mode) {
    const lv = state.live;
    const isOneOnOne = mode !== 'meeting_listen';
    lv.mode = isOneOnOne ? 'one_on_one' : 'meeting_listen';

    // Default output: Voice+Subtitle for 1-on-1; Subtitle-Only for Meeting Listen
    setLiveVoiceOutput_(isOneOnOne);

    const b1 = $('btnJpModeOneOnOne');
    const b2 = $('btnJpModeMeeting');
    if (b1 && b2) {
      b1.setAttribute('aria-pressed', isOneOnOne ? 'true' : 'false');
      b2.setAttribute('aria-pressed', isOneOnOne ? 'false' : 'true');
      b1.className = isOneOnOne
        ? 'jp-tap p-3 rounded-2xl border-2 border-blue-700 bg-blue-50 text-left transition'
        : 'jp-tap p-3 rounded-2xl border-2 border-slate-200 bg-white text-left transition';
      b2.className = !isOneOnOne
        ? 'jp-tap p-3 rounded-2xl border-2 border-blue-700 bg-blue-50 text-left transition'
        : 'jp-tap p-3 rounded-2xl border-2 border-slate-200 bg-white text-left transition';
    }
    if ($('jpCinemaModeTag')) {
      $('jpCinemaModeTag').textContent = isOneOnOne
        ? '🔄 1対1 対話（タイ語 ↔ 日本語）'
        : '🎧 会議聴講（タイ語 → 日本語・字幕優先）';
    }
    if ($('jpCinemaEngineTag')) {
      $('jpCinemaEngineTag').textContent = isOneOnOne ? 'gemini-3.8-live' : 'gemini-3.5-live-translate-preview';
    }

    // Reconnect immediately if live session is currently active
    if (lv.isRunning && lv.apiKey) {
      lv.fallbackUsed = false;
      connectJpLiveWs_(lv.apiKey);
    }
  }

  function setLiveVoiceOutput_(enableVoice) {
    const lv = state.live;
    lv.voiceOutput = Boolean(enableVoice);
    const bVoice = $('btnJpOutVoice');
    const bSub = $('btnJpOutSubOnly');
    if (bVoice && bSub) {
      bVoice.setAttribute('aria-pressed', lv.voiceOutput ? 'true' : 'false');
      bSub.setAttribute('aria-pressed', lv.voiceOutput ? 'false' : 'true');
      bVoice.className = lv.voiceOutput
        ? 'min-h-[44px] rounded-xl text-xs font-bold bg-indigo-600 text-white shadow-sm transition'
        : 'min-h-[44px] rounded-xl text-xs font-bold bg-slate-100 text-slate-700 border border-slate-200 transition';
      bSub.className = !lv.voiceOutput
        ? 'min-h-[44px] rounded-xl text-xs font-bold bg-amber-500 text-slate-950 shadow-sm transition'
        : 'min-h-[44px] rounded-xl text-xs font-bold bg-slate-100 text-slate-700 border border-slate-200 transition';
    }
    if (!lv.voiceOutput) clearLivePlaybackQueue_();
  }

  function clearLivePlaybackQueue_() {
    const lv = state.live;
    if (Array.isArray(lv.activeSources)) {
      lv.activeSources.forEach(src => {
        try { src.stop(); } catch (e) {}
      });
    }
    lv.activeSources = [];
    lv.nextPlayTime = 0;
  }

  function isLiveAiSpeaking_() {
    const lv = state.live;
    if (!lv.voiceOutput) return false;
    if (lv.activeSources.length > 0) return true;
    if (lv.outputCtx && lv.nextPlayTime > lv.outputCtx.currentTime) return true;
    if (lv.lastSpeakerEndedAt && (Date.now() - lv.lastSpeakerEndedAt) < 450) return true;
    return false;
  }

  function playPcm24kBase64_(base64Pcm) {
    const lv = state.live;
    if (!base64Pcm || !lv.voiceOutput) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    try {
      if (!lv.outputCtx) lv.outputCtx = new AudioCtx({ sampleRate: 24000 });
      if (lv.outputCtx.state === 'suspended') lv.outputCtx.resume();

      const binStr = atob(base64Pcm);
      const bytes = new Uint8Array(binStr.length);
      for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
      const sampleCount = Math.floor(bytes.byteLength / 2);
      if (sampleCount <= 0) return;

      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const floats = new Float32Array(sampleCount);
      for (let i = 0; i < sampleCount; i++) {
        floats[i] = view.getInt16(i * 2, true) / 32768.0;
      }

      const buf = lv.outputCtx.createBuffer(1, sampleCount, 24000);
      buf.getChannelData(0).set(floats);
      const src = lv.outputCtx.createBufferSource();
      src.buffer = buf;
      src.connect(lv.outputCtx.destination);
      const startAt = Math.max(lv.outputCtx.currentTime + 0.015, lv.nextPlayTime || 0);
      src.start(startAt);
      lv.nextPlayTime = startAt + buf.duration;
      lv.activeSources.push(src);
      src.onended = () => {
        const idx = lv.activeSources.indexOf(src);
        if (idx >= 0) lv.activeSources.splice(idx, 1);
        if (lv.activeSources.length === 0) lv.lastSpeakerEndedAt = Date.now();
      };
    } catch (e) {}
  }

  function calcAudioRms_(float32Arr) {
    let sumSq = 0;
    for (let i = 0; i < float32Arr.length; i++) sumSq += float32Arr[i] * float32Arr[i];
    return Math.sqrt(sumSq / Math.max(1, float32Arr.length));
  }

  function float32ToPcm16Base64_(inputFloats, inputSampleRate) {
    const targetRate = 16000;
    const ratio = (inputSampleRate || targetRate) / targetRate;
    const outLen = Math.max(1, Math.round(inputFloats.length / ratio));
    const buffer = new ArrayBuffer(outLen * 2);
    const view = new DataView(buffer);
    for (let i = 0; i < outLen; i++) {
      const idx = Math.min(inputFloats.length - 1, Math.floor(i * ratio));
      const sample = Math.max(-1, Math.min(1, inputFloats[idx]));
      view.setInt16(i * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
    }
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary);
  }

  function flushLiveTurn_() {
    const lv = state.live;
    const srcText = String(lv.pendingInput || '').trim();
    const outText = String(lv.pendingOutput || '').trim();
    lv.pendingInput = '';
    lv.pendingOutput = '';
    if (!srcText && !outText) return;

    let tag = '🇯🇵 日本語';
    if (lv.mode === 'one_on_one') {
      if (/[\u0E00-\u0E7F]/.test(outText)) tag = '🇯🇵 → 🇹🇭 タイ語';
      else if (/[\u3040-\u30FF\u4E00-\u9FAF]/.test(outText)) tag = '🇹🇭 → 🇯🇵 日本語';
      else tag = '🔄 通訳';
    } else {
      tag = '🎧 会議 → 🇯🇵 日本語';
    }

    if ($('jpCinemaSrc') && srcText) $('jpCinemaSrc').textContent = '🎙️ ' + srcText;
    if ($('jpCinemaOut')) $('jpCinemaOut').textContent = outText || srcText;

    const nowTime = new Date().toTimeString().slice(0, 5);
    lv.history.push({ time: nowTime, tag: tag, src: srcText, out: outText });

    const feed = $('jpTranslateFeed');
    if (feed) {
      if (lv.history.length === 1) feed.innerHTML = '';
      const row = document.createElement('div');
      row.className = 'p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1';
      row.innerHTML =
        '<div class="flex items-center justify-between text-[10px] text-slate-500">' +
          '<span class="font-bold text-indigo-700">' + escapeHtml_(tag) + '</span>' +
          '<span class="font-mono">' + escapeHtml_(nowTime) + '</span>' +
        '</div>' +
        (srcText ? '<div class="text-[11px] text-slate-500">👂 ' + escapeHtml_(srcText) + '</div>' : '') +
        (outText ? '<div class="text-sm font-bold text-slate-900 leading-snug">' + escapeHtml_(outText) + '</div>' : '');
      feed.appendChild(row);
      feed.scrollTop = feed.scrollHeight;
    }
  }

  function connectJpLiveWs_(apiKey, forceFallbackLive) {
    const lv = state.live;
    if (!apiKey || typeof WebSocket === 'undefined') return;

    if (lv.ws) {
      try {
        lv.ws._manualClose = true;
        lv.ws.close();
      } catch (e) {}
    }
    lv.wsSetupDone = false;

    const useMeetingModel = lv.mode === 'meeting_listen' && !forceFallbackLive;
    const modelName = useMeetingModel ? LIVE_MODEL_MEETING : LIVE_MODEL_ONE_ON_ONE;
    if ($('jpCinemaEngineTag')) {
      $('jpCinemaEngineTag').textContent = modelName.replace(/^models\//, '');
    }

    const ws = new WebSocket(
      'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=' +
      encodeURIComponent(apiKey)
    );
    lv.ws = ws;

    ws.onopen = function () {
      if (useMeetingModel) {
        ws.send(JSON.stringify({
          setup: {
            model: LIVE_MODEL_MEETING,
            generationConfig: {
              responseModalities: ['AUDIO'],
              translationConfig: {
                targetLanguageCode: 'ja',
                echoTargetLanguage: false
              }
            },
            systemInstruction: {
              parts: [{ text: buildJpMeetingListenPrompt_(lv.glossary) }]
            },
            inputAudioTranscription: {},
            outputAudioTranscription: {}
          }
        }));
      } else {
        const promptText = lv.mode === 'meeting_listen'
          ? buildJpMeetingListenPrompt_(lv.glossary)
          : buildJpOneOnOnePrompt_(lv.glossary);
        ws.send(JSON.stringify({
          setup: {
            model: LIVE_MODEL_ONE_ON_ONE,
            generationConfig: { responseModalities: ['AUDIO'] },
            systemInstruction: {
              parts: [{ text: promptText }]
            },
            inputAudioTranscription: {},
            outputAudioTranscription: {}
          }
        }));
      }
      if ($('jpLiveStatus')) $('jpLiveStatus').textContent = '🔄 通訳セッションを準備中...';
    };

    ws.onmessage = async function (ev) {
      try {
        const raw = typeof ev.data === 'string'
          ? ev.data
          : (ev.data && typeof ev.data.text === 'function' ? await ev.data.text() : '');
        if (!raw) return;
        const msg = JSON.parse(raw);

        if (msg.setupComplete !== undefined) {
          lv.wsSetupDone = true;
          if ($('jpLiveStatus')) {
            $('jpLiveStatus').textContent = lv.mode === 'one_on_one'
              ? '🟢 通訳中（1対1：タイ語 ↔ 日本語）'
              : '🟢 聴講通訳中（タイ語 → 日本語字幕）';
          }
        }

        const sc = msg.serverContent;
        if (!sc) return;

        if (sc.interrupted) clearLivePlaybackQueue_();

        // Process ALL parts in modelTurn.parts (audio + optional text)
        if (sc.modelTurn && Array.isArray(sc.modelTurn.parts)) {
          sc.modelTurn.parts.forEach(part => {
            if (part && part.inlineData && part.inlineData.data) {
              playPcm24kBase64_(part.inlineData.data);
            }
          });
        }

        const interimTxt = sc.interimInputTranscription && sc.interimInputTranscription.text;
        const inTxt = sc.inputTranscription && sc.inputTranscription.text;
        const outTxt = sc.outputTranscription && sc.outputTranscription.text;
        if (inTxt) lv.pendingInput += inTxt;
        if (outTxt) lv.pendingOutput += outTxt;

        const pIn = (lv.pendingInput || interimTxt || '').trim();
        const pOut = lv.pendingOutput.trim();
        if (pIn && $('jpCinemaSrc')) $('jpCinemaSrc').textContent = '🎙️ ' + pIn;
        if (pOut && $('jpCinemaOut')) $('jpCinemaOut').textContent = pOut;

        if (sc.turnComplete) flushLiveTurn_();
      } catch (e) {}
    };

    ws.onclose = function () {
      if (ws._manualClose || !lv.isRunning) return;
      if (!lv.wsSetupDone && lv.mode === 'meeting_listen' && !lv.fallbackUsed) {
        lv.fallbackUsed = true;
        connectJpLiveWs_(apiKey, true);
        return;
      }
      if ($('jpLiveStatus')) $('jpLiveStatus').textContent = '⚠️ 再接続しています...';
      setTimeout(() => {
        if (lv.isRunning && lv.apiKey) connectJpLiveWs_(lv.apiKey, lv.fallbackUsed);
      }, 1200);
    };

    ws.onerror = function () {
      if ($('jpLiveStatus')) $('jpLiveStatus').textContent = '⚠️ 音声回線を再調整中...';
    };
  }

  async function startJpLiveInterpreter_() {
    const lv = state.live;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showToast('このブラウザではマイク機能が利用できません', 'error');
      return;
    }

    // Synchronously unlock AudioContext on user gesture (required on iOS Safari / LINE WebView)
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    let unlockedInCtx = null;
    if (AudioCtx) {
      try {
        if (!lv.outputCtx) lv.outputCtx = new AudioCtx({ sampleRate: 24000 });
        if (lv.outputCtx.state === 'suspended') lv.outputCtx.resume().catch(() => {});
        unlockedInCtx = new AudioCtx();
        if (unlockedInCtx.state === 'suspended') unlockedInCtx.resume().catch(() => {});
      } catch (e) {}
    }

    const apiKey = await ensureLiveInterpreterBootstrap_();
    if (!apiKey) {
      showToast('Gemini API キーが未設定です。管理者へご連絡ください。', 'error');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      lv.isRunning = true;
      lv.stream = stream;
      lv.recSeconds = 0;
      lv.fallbackUsed = false;
      lv.pendingInput = '';
      lv.pendingOutput = '';

      if (navigator.wakeLock && typeof navigator.wakeLock.request === 'function') {
        try { lv.wakeLockSentinel = await navigator.wakeLock.request('screen'); } catch (e) {}
      }

      const btn = $('btnJpLiveToggle');
      if (btn) btn.className = 'w-full min-h-[56px] px-4 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-base shadow-md flex items-center justify-center gap-2.5 animate-pulse active:scale-[0.99] transition';
      if ($('jpLiveToggleIcon')) $('jpLiveToggleIcon').textContent = '⏹️';
      if ($('jpLiveToggleLabel')) $('jpLiveToggleLabel').textContent = 'ライブ通訳を停止';
      if ($('jpLiveTimer')) {
        $('jpLiveTimer').classList.remove('hidden');
        $('jpLiveTimer').textContent = '00:00';
      }
      if ($('jpLiveStatus')) $('jpLiveStatus').textContent = '🔴 接続中...';

      lv.recTimer = setInterval(() => {
        lv.recSeconds++;
        if ($('jpLiveTimer')) {
          const mm = String(Math.floor(lv.recSeconds / 60)).padStart(2, '0');
          const ss = String(lv.recSeconds % 60).padStart(2, '0');
          $('jpLiveTimer').textContent = mm + ':' + ss;
        }
      }, 1000);

      connectJpLiveWs_(apiKey, false);

      // Renew WebSocket cleanly before the 10-minute session ceiling (8m 45s)
      lv.wsRenewTimer = setInterval(() => {
        if (lv.isRunning && lv.apiKey) connectJpLiveWs_(lv.apiKey, lv.fallbackUsed);
      }, 525000);

      const ctx = unlockedInCtx || (AudioCtx ? new AudioCtx() : null);
      if (ctx) {
        const source = ctx.createMediaStreamSource(stream);
        const proc = ctx.createScriptProcessor(4096, 1, 1);
        const zeroGain = ctx.createGain();
        zeroGain.gain.value = 0;

        let preRoll = [];
        let isSpeaking = false;
        let lastVoiceAt = 0;

        proc.onaudioprocess = (ev) => {
          if (!lv.isRunning) return;
          // Half-duplex acoustic echo guard while AI speaks aloud in 1-on-1 mode
          if (isLiveAiSpeaking_()) {
            if (isSpeaking) {
              isSpeaking = false;
              preRoll = [];
              if (lv.ws && lv.ws.readyState === 1 && lv.wsSetupDone) {
                lv.ws.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }));
              }
            }
            return;
          }

          const rawCh = ev.inputBuffer.getChannelData(0);
          const rms = calcAudioRms_(rawCh);
          const pct = Math.min(100, Math.round(rms * 900));
          if ($('jpLiveVuFill')) $('jpLiveVuFill').style.width = pct + '%';
          if ($('jpLiveVuPct')) $('jpLiveVuPct').textContent = pct + '%';

          if (!lv.ws || lv.ws.readyState !== 1 || !lv.wsSetupDone) return;
          const b64 = float32ToPcm16Base64_(rawCh, ctx.sampleRate);
          const now = Date.now();

          if (rms >= 0.011) {
            lastVoiceAt = now;
            if (!isSpeaking) {
              isSpeaking = true;
              while (preRoll.length > 0) {
                lv.ws.send(JSON.stringify({
                  realtimeInput: { audio: { data: preRoll.shift(), mimeType: 'audio/pcm;rate=16000' } }
                }));
              }
            }
            lv.ws.send(JSON.stringify({
              realtimeInput: { audio: { data: b64, mimeType: 'audio/pcm;rate=16000' } }
            }));
          } else if (isSpeaking) {
            if ((now - lastVoiceAt) < 950) {
              lv.ws.send(JSON.stringify({
                realtimeInput: { audio: { data: b64, mimeType: 'audio/pcm;rate=16000' } }
              }));
            } else {
              isSpeaking = false;
              preRoll = [];
              lv.ws.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }));
            }
          } else {
            preRoll.push(b64);
            if (preRoll.length > 3) preRoll.shift();
          }
        };

        source.connect(proc);
        proc.connect(zeroGain);
        zeroGain.connect(ctx.destination);
        lv.inputCtx = ctx;
        lv.processor = proc;
      }
    } catch (err) {
      stopJpLiveInterpreter_();
      showToast('マイクの起動に失敗しました（許可設定をご確認ください）', 'error');
    }
  }

  function stopJpLiveInterpreter_() {
    const lv = state.live;
    lv.isRunning = false;
    lv.wsSetupDone = false;
    if (lv.recTimer) { clearInterval(lv.recTimer); lv.recTimer = null; }
    if (lv.wsRenewTimer) { clearInterval(lv.wsRenewTimer); lv.wsRenewTimer = null; }
    if (lv.processor) { try { lv.processor.disconnect(); } catch (e) {} lv.processor = null; }
    if (lv.inputCtx) { try { lv.inputCtx.close(); } catch (e) {} lv.inputCtx = null; }
    if (lv.ws) {
      try {
        lv.ws._manualClose = true;
        if (lv.ws.readyState === 1) lv.ws.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }));
        lv.ws.close();
      } catch (e) {}
      lv.ws = null;
    }
    if (lv.stream) {
      try { lv.stream.getTracks().forEach(t => t.stop()); } catch (e) {}
      lv.stream = null;
    }
    if (lv.wakeLockSentinel) {
      try { lv.wakeLockSentinel.release(); } catch (e) {}
      lv.wakeLockSentinel = null;
    }
    clearLivePlaybackQueue_();

    const btn = $('btnJpLiveToggle');
    if (btn) btn.className = 'w-full min-h-[56px] px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-base shadow-md flex items-center justify-center gap-2.5 active:scale-[0.99] transition';
    if ($('jpLiveToggleIcon')) $('jpLiveToggleIcon').textContent = '🎙️';
    if ($('jpLiveToggleLabel')) $('jpLiveToggleLabel').textContent = 'ライブ通訳を開始';
    if ($('jpLiveTimer')) $('jpLiveTimer').classList.add('hidden');
    if ($('jpLiveStatus')) $('jpLiveStatus').textContent = '停止しました・再開するには開始ボタンを押してください';
    if ($('jpLiveVuFill')) $('jpLiveVuFill').style.width = '0%';
    if ($('jpLiveVuPct')) $('jpLiveVuPct').textContent = '0%';
  }

  async function openExternalBrowserForTranslate_() {
    const btn = $('btnJpOpenExternal');
    const origTxt = btn ? btn.textContent : '';
    if (btn) {
      btn.disabled = true;
      btn.textContent = '準備中...';
    }
    try {
      const res = await jsonpRequest(Object.assign({ action: 'issueJpExternalSessionToken' }, getAuthParams_()));
      if (!res || !res.success || !res.token) {
        showToast((res && res.error) || '外部ブラウザ用リンクの発行に失敗しました', 'error');
        return;
      }
      const baseUrl = window.location.origin + window.location.pathname;
      const targetUrl = baseUrl + '?tab=translate&s=' + encodeURIComponent(res.token);
      stopJpLiveInterpreter_();
      openExternalUrl_(targetUrl);
      showToast('外部ブラウザで通訳画面を開きます', 'info');
    } catch (err) {
      showToast('通信エラー: ' + err.message, 'error');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = origTxt || '🌐 外部で開く';
      }
    }
  }

  // ==========================================================================
  // 7. TAB 3: 会議室 (CUSTOMER ROOM BOOKING + HR HOSPITALITY)
  // ==========================================================================
  function populateRoomTimeSelects_() {
    const sSel = $('jpRoomStartTime');
    const eSel = $('jpRoomEndTime');
    if (!sSel || !eSel) return;

    let opts = '';
    for (let h = 7; h <= 20; h++) {
      const hh = String(h).padStart(2, '0');
      ['00', '15', '30', '45'].forEach(mm => {
        if (h === 20 && mm !== '00') return;
        const val = hh + ':' + mm;
        opts += '<option value="' + val + '">' + val + '</option>';
      });
    }
    sSel.innerHTML = opts;
    eSel.innerHTML = opts;
    sSel.value = '10:00';
    eSel.value = '11:00';

    const dInput = $('jpRoomDate');
    if (dInput && !dInput.value) dInput.value = todayBangkokIso_();
  }

  async function loadJpRoomData() {
    try {
      const res = await jsonpRequest(Object.assign({ action: 'getJpRoomBookingData' }, getAuthParams_()), 40000);
      if (!res || !res.success) {
        showToast((res && res.error) || '会議室情報の取得に失敗しました', 'error');
        return;
      }
      state.rooms = Array.isArray(res.rooms) ? res.rooms : [];
      state.upcomingBookings = Array.isArray(res.upcomingBookings) ? res.upcomingBookings : [];
      state.roomsLoaded = true;
      renderRoomCards_();
      renderUpcomingBookings_();
      checkRoomConflictPreview_();
    } catch (err) {
      showToast('会議室読込エラー: ' + err.message, 'error');
    }
  }

  function renderRoomCards_() {
    const wrap = $('jpRoomCardsList');
    if (!wrap) return;
    if (!state.rooms.length) {
      wrap.innerHTML = '<div class="p-4 text-center text-xs text-slate-400 bg-slate-50 rounded-xl">会議室が登録されていません</div>';
      return;
    }

    const firstAvail = state.rooms.find(r => r.available) || state.rooms[0];
    wrap.innerHTML = state.rooms.map(rm => {
      const checked = firstAvail && rm.roomId === firstAvail.roomId ? 'checked' : '';
      const disabled = !rm.available ? 'disabled' : '';
      return '<label class="block ' + (rm.available ? 'cursor-pointer' : 'opacity-55 cursor-not-allowed') + '">' +
        '<input type="radio" name="jpRoomId" value="' + escapeHtml_(rm.roomId) + '" class="jp-room-radio sr-only" ' + checked + ' ' + disabled + '>' +
        '<span class="jp-room-card flex items-center justify-between gap-2 p-3 rounded-2xl border-2 border-slate-200 bg-white transition">' +
          '<span class="min-w-0">' +
            '<span class="block text-sm font-bold text-slate-900">' + escapeHtml_(rm.roomNameJa) + '</span>' +
            '<span class="block text-[11px] text-slate-500 mt-0.5">' +
              '定員 ' + escapeHtml_(rm.capacity) + '名' +
              (rm.floorJa ? ' ・ ' + escapeHtml_(rm.floorJa) : '') +
              (rm.facilitiesJa ? ' ・ ' + escapeHtml_(rm.facilitiesJa) : '') +
            '</span>' +
          '</span>' +
          '<span class="text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ' +
            (rm.available ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600') + '">' +
            escapeHtml_(rm.statusJa) +
          '</span>' +
        '</span>' +
      '</label>';
    }).join('');
  }

  function renderUpcomingBookings_() {
    const wrap = $('jpUpcomingRoomsList');
    if (!wrap) return;
    if (!state.upcomingBookings.length) {
      wrap.innerHTML = '<p class="text-xs text-slate-400 text-center py-4">現在、予定されている予約はありません</p>';
      return;
    }

    wrap.innerHTML = state.upcomingBookings.slice(0, 15).map(bk => {
      const range = formatDateTimeRange_(bk.startDateTime, bk.endDateTime);
      const hrSt = String(bk.hrStatus || '').trim().toUpperCase();
      const hrBadge = bk.requireHRService
        ? (hrSt === 'PREPARED'
            ? '<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold text-[10px]">✅ HR準備完了</span>'
            : '<span class="px-2 py-0.5 rounded-full bg-teal-100 text-teal-800 font-bold text-[10px]">🤝 HR手配あり</span>')
        : '';
      const drvBadge = bk.driverAckBy
        ? '<span class="px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 font-bold text-[10px]">🚐 運転手確認済</span>'
        : '';
      const cancelBtn = (bk.isMine && bk.canCancel !== false)
        ? '<button type="button" data-cancel-room="' + escapeHtml_(bk.bookingNo) + '" class="min-h-[32px] px-2.5 py-1 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 font-bold text-[11px] shrink-0 active:scale-95 transition">キャンセル</button>'
        : '';

      return '<div class="p-3 rounded-2xl border ' + (bk.isMine ? 'border-blue-200 bg-blue-50/50' : 'border-slate-200 bg-slate-50/70') + ' space-y-1.5">' +
        '<div class="flex items-center justify-between gap-2">' +
          '<span class="text-xs font-bold text-slate-900 truncate">' + escapeHtml_(bk.roomNameJa) + '</span>' +
          '<span class="text-[11px] font-mono font-semibold text-blue-800 shrink-0">' + escapeHtml_(range) + '</span>' +
        '</div>' +
        '<p class="text-xs font-semibold text-slate-800">' + escapeHtml_(bk.titleJa) + '</p>' +
        '<div class="flex items-center justify-between gap-2 text-[11px] text-slate-500 flex-wrap">' +
          '<span>予約者：' + escapeHtml_(bk.employeeName || bk.employeeId) + '（' + escapeHtml_(bk.department || '-') + '）</span>' +
          '<div class="flex items-center gap-1.5 flex-wrap">' + hrBadge + drvBadge + cancelBtn + '</div>' +
        '</div>' +
      '</div>';
    }).join('');

    wrap.querySelectorAll('[data-cancel-room]').forEach(btn => {
      btn.addEventListener('click', () => {
        const bNo = btn.getAttribute('data-cancel-room');
        if (bNo) handleCancelJpRoomBooking_(bNo, btn);
      });
    });
  }

  async function handleCancelJpRoomBooking_(bookingNo, btn) {
    if (!bookingNo || state.submitting) return;
    if (!confirm('会議室予約（' + bookingNo + '）をキャンセルしますか？\n※HR・運転手への手配も自動で取り消されます。')) return;
    state.submitting = true;
    const origText = btn ? btn.textContent : '';
    if (btn) {
      btn.disabled = true;
      btn.textContent = '処理中...';
    }
    try {
      const res = await postApiRequest({
        action: 'cancelJpRoomBooking',
        bookingNo: bookingNo
      });
      if (res && res.success) {
        showToast(res.message || '会議室予約をキャンセルしました', 'success');
        await loadJpRoomData();
      } else {
        showToast((res && res.error) || 'キャンセルに失敗しました', 'error');
        if (btn) { btn.disabled = false; btn.textContent = origText; }
      }
    } catch (err) {
      showToast('通信エラー: ' + err.message, 'error');
      if (btn) { btn.disabled = false; btn.textContent = origText; }
    } finally {
      state.submitting = false;
    }
  }

  function getSelectedRoomId_() {
    const checked = document.querySelector('input[name="jpRoomId"]:checked');
    return checked ? checked.value : '';
  }

  function parseJpLocalDateMs_(raw) {
    const s = String(raw || '').trim();
    const m = s.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(?::(\d{2}))?$/);
    if (m) return new Date(m[1] + 'T' + m[2] + ':' + (m[3] || '00') + '+07:00').getTime();
    return new Date(s).getTime();
  }

  function checkRoomConflictPreview_() {
    const banner = $('jpRoomConflictBanner');
    if (!banner) return false;
    const roomId = getSelectedRoomId_();
    const dateVal = $('jpRoomDate') ? $('jpRoomDate').value : '';
    const sTime = $('jpRoomStartTime') ? $('jpRoomStartTime').value : '';
    const eTime = $('jpRoomEndTime') ? $('jpRoomEndTime').value : '';
    if (!roomId || !dateVal || !sTime || !eTime) {
      banner.classList.add('hidden');
      return false;
    }

    const reqStart = parseJpLocalDateMs_(dateVal + ' ' + sTime);
    const reqEnd = parseJpLocalDateMs_(dateVal + ' ' + eTime);
    if (isNaN(reqStart) || isNaN(reqEnd) || reqEnd <= reqStart) {
      banner.textContent = '⚠️ 終了時刻は開始時刻より後に設定してください。';
      banner.classList.remove('hidden');
      return true;
    }
    if (reqStart < Date.now() - (15 * 60 * 1000)) {
      banner.textContent = '⚠️ 過去の日時は予約できません。未来の日時を選択してください。';
      banner.classList.remove('hidden');
      return true;
    }

    const conflict = state.upcomingBookings.find(b => {
      if (String(b.roomId).toUpperCase() !== String(roomId).toUpperCase()) return false;
      const bStart = parseJpLocalDateMs_(b.startDateTime);
      const bEnd = parseJpLocalDateMs_(b.endDateTime);
      return !isNaN(bStart) && !isNaN(bEnd) && (reqStart < bEnd && reqEnd > bStart);
    });

    if (conflict) {
      banner.textContent = '⚠️ 選択された時間帯はすでに予約が入っています（' +
        conflict.titleJa + ' / ' + formatDateTimeRange_(conflict.startDateTime, conflict.endDateTime) + '）。別の時間または会議室をお選びください。';
      banner.classList.remove('hidden');
      return true;
    }
    banner.classList.add('hidden');
    return false;
  }

  async function handleSubmitJpRoomBooking_(e) {
    e.preventDefault();
    if (state.submitting) return;

    const roomId = getSelectedRoomId_();
    const dateVal = ($('jpRoomDate') ? $('jpRoomDate').value : '').trim();
    const startTime = ($('jpRoomStartTime') ? $('jpRoomStartTime').value : '').trim();
    const endTime = ($('jpRoomEndTime') ? $('jpRoomEndTime').value : '').trim();
    const meetingTitle = ($('jpRoomTitle') ? $('jpRoomTitle').value : '').trim();
    const attendeeCount = parseInt(($('jpRoomAttendees') ? $('jpRoomAttendees').value : '4'), 10) || 2;
    const notes = ($('jpRoomNotes') ? $('jpRoomNotes').value : '').trim();
    const requireHR = Boolean($('jpRequireHr') && $('jpRequireHr').checked);

    if (!roomId || !dateVal || !startTime || !endTime || !meetingTitle) {
      showToast('会議室・日時・件名を入力してください', 'error');
      return;
    }
    if (checkRoomConflictPreview_()) {
      showToast('予約時間の重複または時刻指定エラーがあります', 'error');
      return;
    }

    const hrServices = [];
    if (requireHR) {
      document.querySelectorAll('input[name="jpHrService"]:checked').forEach(chk => {
        if (chk.value) hrServices.push(chk.value);
      });
      if (hrServices.length === 0) {
        showToast('HR手配内容を1つ以上選択してください', 'error');
        return;
      }
    }

    const guestCount = requireHR ? (parseInt(($('jpHrGuestCount') ? $('jpHrGuestCount').value : '2'), 10) || 1) : 0;
    const hrNotes = requireHR ? ($('jpHrNotes') ? $('jpHrNotes').value : '').trim() : '';

    const btn = $('btnJpSubmitRoom');
    state.submitting = true;
    if (btn) {
      btn.disabled = true;
      btn.textContent = '予約を登録中...';
    }

    try {
      const res = await postApiRequest({
        action: 'submitJpRoomBooking',
        roomId: roomId,
        startDateTime: dateVal + ' ' + startTime,
        endDateTime: dateVal + ' ' + endTime,
        meetingTitle: meetingTitle,
        attendeeCount: attendeeCount,
        notes: notes,
        requireHRService: requireHR,
        hrServices: hrServices,
        guestCount: guestCount,
        hrNotes: hrNotes
      });

      if (res && res.success) {
        showToast(
          requireHR
            ? '会議室を予約し、HRへタイ語翻訳付きで通知しました（' + res.bookingNo + '）'
            : '会議室を予約しました（' + res.bookingNo + '）',
          'success'
        );
        if ($('jpRoomTitle')) $('jpRoomTitle').value = '';
        if ($('jpRoomNotes')) $('jpRoomNotes').value = '';
        if ($('jpHrNotes')) $('jpHrNotes').value = '';
        if ($('jpRequireHr')) {
          $('jpRequireHr').checked = false;
          if ($('jpHrHospitalityBox')) $('jpHrHospitalityBox').hidden = true;
        }
        document.querySelectorAll('input[name="jpHrService"]').forEach(c => { c.checked = false; });
        await loadJpRoomData();
      } else {
        showToast((res && res.error) || '会議室予約に失敗しました', 'error');
      }
    } catch (err) {
      showToast('通信エラー: ' + err.message, 'error');
    } finally {
      state.submitting = false;
      if (btn) {
        btn.disabled = false;
        btn.textContent = '✅ この内容で会議室を予約する';
      }
    }
  }

  // ==========================================================================
  // 8. TAB 4: 設定 (TELEGRAM 1-TAP PAIRING & PREFERRED LANGUAGE)
  // ==========================================================================
  function getCurrentEmpCode_() {
    return (state.currentUser && state.currentUser.employeeCode) ? state.currentUser.employeeCode : '';
  }

  async function loadJpTelegramStatus() {
    const empCode = getCurrentEmpCode_();
    if (!empCode) return;
    try {
      const res = await jsonpRequest({ action: 'getTelegramPairingStatus', employeeCode: empCode });
      if (!res || res.status !== 'success' || !res.data) return;
      const d = res.data;
      const badge = $('jpTgStatusBadge');
      const mask = $('jpTgChatMask');
      const unlinkBtn = $('btnJpTgUnlink');
      const manualInp = $('jpTgManualChatId');

      if (badge) {
        badge.textContent = d.linked ? '連携済み' : '未連携';
        badge.className = d.linked
          ? 'text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 shrink-0'
          : 'text-[11px] font-bold px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 shrink-0';
      }
      if (mask) {
        mask.textContent = d.linked ? '連携済み Chat ID：' + d.chatIdMasked : '';
        mask.classList.toggle('hidden', !d.linked);
      }
      if (unlinkBtn) unlinkBtn.classList.toggle('hidden', !d.linked);
      if (manualInp && d.rawChatId) manualInp.value = d.rawChatId;
      if (d.linked && $('jpTgStep2Wrap')) $('jpTgStep2Wrap').classList.add('hidden');
    } catch (e) {}
  }

  async function handleInitJpTelegram_() {
    const empCode = getCurrentEmpCode_();
    if (!empCode) return;
    const btn = $('btnJpTgInit');
    if (btn) { btn.disabled = true; btn.textContent = 'リンク作成中...'; }
    try {
      const res = await jsonpRequest({ action: 'initTelegramPairing', employeeCode: empCode });
      if (res && res.status === 'success' && res.data) {
        state.tgPairingToken = res.data.token;
        state.tgDeepLink = res.data.deepLink;
        if ($('jpTgTokenCode')) $('jpTgTokenCode').textContent = res.data.token;
        if ($('jpTgStep2Wrap')) $('jpTgStep2Wrap').classList.remove('hidden');
        showToast('連携リンクを作成しました。「2. Telegram を開く」を押してください', 'success');
      } else {
        showToast((res && res.message) || 'リンク作成に失敗しました', 'error');
      }
    } catch (err) {
      showToast('通信エラー: ' + err.message, 'error');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '1. 🔗 連携リンクを作成'; }
    }
  }

  async function handleConfirmJpTelegram_() {
    const empCode = getCurrentEmpCode_();
    if (!empCode || !state.tgPairingToken) {
      showToast('先に「1. 連携リンクを作成」を押してください', 'error');
      return;
    }
    const btn = $('btnJpTgConfirm');
    if (btn) { btn.disabled = true; btn.textContent = '確認中...'; }
    try {
      const res = await jsonpRequest({
        action: 'confirmTelegramPairing',
        employeeCode: empCode,
        token: state.tgPairingToken
      });
      if (res && res.status === 'success') {
        showToast('Telegram の連携が完了しました！', 'success');
        if ($('jpTgStep2Wrap')) $('jpTgStep2Wrap').classList.add('hidden');
        await loadJpTelegramStatus();
      } else {
        showToast('まだ Start が検出されていません。Telegram で Start を押してから再度お試しください。', 'info');
      }
    } catch (err) {
      showToast('通信エラー: ' + err.message, 'error');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '3. ✅ 連携完了を確認'; }
    }
  }

  async function handleSaveManualTelegram_() {
    const empCode = getCurrentEmpCode_();
    const chatId = ($('jpTgManualChatId') ? $('jpTgManualChatId').value : '').trim();
    if (!empCode) return;
    try {
      const res = await jsonpRequest({
        action: 'saveEmployeeTelegramChatId',
        employeeCode: empCode,
        telegramChatId: chatId
      });
      if (res && res.status === 'success') {
        showToast('Chat ID を保存しました', 'success');
        loadJpTelegramStatus();
      } else {
        showToast((res && res.message) || '保存に失敗しました（数字のみ入力してください）', 'error');
      }
    } catch (err) {
      showToast('通信エラー: ' + err.message, 'error');
    }
  }

  async function handleUnlinkTelegram_() {
    const empCode = getCurrentEmpCode_();
    if (!empCode || !window.confirm('Telegram 連携を解除しますか？')) return;
    try {
      const res = await jsonpRequest({ action: 'unlinkTelegramAccount', employeeCode: empCode });
      if (res && res.status === 'success') {
        if ($('jpTgManualChatId')) $('jpTgManualChatId').value = '';
        showToast('Telegram 連携を解除しました', 'success');
        loadJpTelegramStatus();
      } else {
        showToast((res && res.message) || '解除に失敗しました', 'error');
      }
    } catch (err) {
      showToast('通信エラー: ' + err.message, 'error');
    }
  }

  function syncLangButtons_() {
    const lang = (state.currentUser && state.currentUser.preferredLang) || 'ja';
    const isJa = lang === 'ja';
    const bJa = $('btnJpLangJa');
    const bTh = $('btnJpLangTh');
    if (bJa && bTh) {
      bJa.setAttribute('aria-pressed', isJa ? 'true' : 'false');
      bTh.setAttribute('aria-pressed', isJa ? 'false' : 'true');
      bJa.className = isJa
        ? 'jp-tap rounded-xl border-2 border-blue-700 bg-blue-50 text-blue-950 font-bold text-xs transition'
        : 'jp-tap rounded-xl border-2 border-slate-200 bg-white text-slate-700 font-bold text-xs transition';
      bTh.className = !isJa
        ? 'jp-tap rounded-xl border-2 border-blue-700 bg-blue-50 text-blue-950 font-bold text-xs transition'
        : 'jp-tap rounded-xl border-2 border-slate-200 bg-white text-slate-700 font-bold text-xs transition';
    }
  }

  async function updatePreferredLang_(nextLang) {
    try {
      const res = await postApiRequest({
        action: 'setEmployeePreferredLang',
        preferredLang: nextLang
      });
      if (res && res.success) {
        if (state.currentUser) state.currentUser.preferredLang = res.preferredLang;
        syncLangButtons_();
        showToast(res.preferredLang === 'ja' ? '通知言語を日本語に設定しました' : '通知言語をタイ語に設定しました', 'success');
      } else {
        showToast((res && res.error) || '言語設定の更新に失敗しました', 'error');
      }
    } catch (err) {
      showToast('通信エラー: ' + err.message, 'error');
    }
  }

  // ==========================================================================
  // 8B. TAB 4: 名刺 (CENTRAL BUSINESS CARDS HUB — SEARCH, AI SCAN, CRUD)
  // ==========================================================================
  function hasThaiText_(str) {
    return /[\u0E00-\u0E7F]/.test(String(str || ''));
  }

  function cardHasThaiText_(card) {
    if (!card) return false;
    const joined = [
      card.companyName,
      card.contactName,
      card.position,
      card.department,
      card.address,
      card.notes,
      Array.isArray(card.tags) ? card.tags.join(' ') : ''
    ].join(' ');
    return hasThaiText_(joined);
  }

  function cleanDialPhone_(phone) {
    return String(phone || '').replace(/[^\d+]/g, '');
  }

  function prioritizePhones_(phones) {
    const arr = Array.isArray(phones) ? phones.filter(Boolean) : [];
    const isMob = (p) => {
      const d = String(p).replace(/\D/g, '');
      return d.length === 10 && (d.startsWith('06') || d.startsWith('08') || d.startsWith('09'));
    };
    return arr.slice().sort((a, b) => (isMob(b) ? 1 : 0) - (isMob(a) ? 1 : 0));
  }

  async function loadJpBusinessCards(silent) {
    const bc = state.bc;
    if (!bc.loaded && bc.cards.length === 0) {
      try {
        const cached = localStorage.getItem('MINAMIDA_JP_BC_CACHE');
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) {
            bc.cards = parsed;
            rebuildBcTopTags_();
            renderJpBcTagBar_();
            renderJpBcList_();
          }
        }
      } catch (e) {}
    }

    const loader = $('jpBcLoading');
    if (!silent && bc.cards.length === 0 && loader) loader.classList.remove('hidden');

    try {
      const res = await postApiRequest({ action: 'getJpBusinessCards', query: '', tags: [] });
      if (!res || !res.success) {
        if (!silent) showToast((res && res.error) || '名刺データの取得に失敗しました', 'error');
        return;
      }
      bc.cards = Array.isArray(res.cards) ? res.cards : [];
      bc.topTags = Array.isArray(res.topTags) ? res.topTags : [];
      bc.canDelete = Boolean(res.canDelete);
      bc.loaded = true;
      if (!bc.topTags.length) rebuildBcTopTags_();
      try {
        localStorage.setItem('MINAMIDA_JP_BC_CACHE', JSON.stringify(bc.cards.slice(0, 300)));
      } catch (e) {}
      renderJpBcTagBar_();
      renderJpBcList_();
    } catch (err) {
      if (!silent) showToast('名刺読込エラー: ' + err.message, 'error');
    } finally {
      if (loader) loader.classList.add('hidden');
    }
  }

  function rebuildBcTopTags_() {
    const counts = {};
    state.bc.cards.forEach(c => {
      (Array.isArray(c.tags) ? c.tags : []).forEach(t => {
        const clean = String(t || '').replace(/^#/, '').trim();
        if (clean) counts[clean] = (counts[clean] || 0) + 1;
      });
    });
    state.bc.topTags = Object.keys(counts)
      .map(t => ({ tag: t, count: counts[t] }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
      .slice(0, 20);
  }

  function renderJpBcTagBar_() {
    const bar = $('jpBcTagFilterBar');
    if (!bar) return;
    const active = state.bc.activeTag;
    const makeBtn = (tag, label) => {
      const selected = active === tag;
      return '<button type="button" data-bc-tag="' + escapeHtml_(tag) + '" aria-pressed="' + (selected ? 'true' : 'false') + '" ' +
        'class="min-h-[36px] px-3 rounded-xl text-xs font-bold shrink-0 transition ' +
        (selected ? 'bg-violet-700 text-white shadow-sm' : 'bg-slate-100 text-slate-700 hover:bg-violet-50 hover:text-violet-800') + '">' +
        escapeHtml_(label) + '</button>';
    };
    const chips = [makeBtn('', 'すべて')];
    state.bc.topTags.forEach(item => {
      chips.push(makeBtn(item.tag, '#' + item.tag + ' (' + item.count + ')'));
    });
    bar.innerHTML = chips.join('');
  }

  function getFilteredBcList_() {
    const bc = state.bc;
    let list = bc.cards || [];
    if (bc.query) {
      const tokens = bc.query.toLowerCase().split(/[\s#]+/).filter(Boolean);
      if (tokens.length > 0) {
        list = list.filter(c => {
          const full = [
            c.cardId, c.contactName, c.companyName, c.position, c.department,
            Array.isArray(c.phones) ? c.phones.join(' ') : '',
            Array.isArray(c.emails) ? c.emails.join(' ') : '',
            c.lineId, c.website, c.address,
            Array.isArray(c.tags) ? c.tags.join(' ') : '',
            c.notes
          ].join(' ').toLowerCase();
          return tokens.every(tok => full.includes(tok));
        });
      }
    }
    if (bc.activeTag) {
      const target = bc.activeTag.toLowerCase().replace(/^#/, '');
      list = list.filter(c => Array.isArray(c.tags) && c.tags.some(t => String(t || '').toLowerCase().replace(/^#/, '') === target));
    }
    return list;
  }

  function renderJpBcList_() {
    const wrap = $('jpBcListContainer');
    if (!wrap) return;
    const list = getFilteredBcList_();
    if ($('jpBcTotalCount')) $('jpBcTotalCount').textContent = String(list.length);
    if ($('jpBcActiveFilter')) {
      const parts = [];
      if (state.bc.activeTag) parts.push('#' + state.bc.activeTag);
      if (state.bc.query) parts.push('「' + state.bc.query + '」');
      $('jpBcActiveFilter').textContent = parts.length ? '・ 絞り込み：' + parts.join(' ') : '';
    }

    if (!list.length) {
      wrap.innerHTML = '<div class="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-2 shadow-sm">' +
        '<div class="text-3xl" aria-hidden="true">📇</div>' +
        '<p class="text-sm font-bold text-slate-700">該当する名刺がありません</p>' +
        '<p class="text-xs text-slate-400">検索条件を変更するか、右上の「名刺登録」から追加できます</p>' +
        '</div>';
      return;
    }

    wrap.innerHTML = list.slice(0, 100).map(c => {
      const id = c.cardId || '';
      const name = c.contactName || '氏名未登録';
      const comp = c.companyName || '-';
      const pos = c.position || c.department || '';
      const phones = prioritizePhones_(c.phones);
      const firstPhone = phones[0] || '';
      const dial = cleanDialPhone_(firstPhone);
      const frontImg = sanitizeHttpUrl_(c.imgFrontRef);
      const thumbUrl = frontImg ? frontImg.replace('sz=w1200', 'sz=w200') : '';
      const initials = (name !== '氏名未登録' ? name : comp).trim().slice(0, 2).toUpperCase() || 'BC';
      const tags = Array.isArray(c.tags) ? c.tags : [];

      return '<article class="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-sm space-y-2.5" data-bc-id="' + escapeHtml_(id) + '">' +
        '<div class="flex items-start gap-3">' +
          (thumbUrl
            ? '<button type="button" data-bc-action="detail" data-bc-id="' + escapeHtml_(id) + '" class="relative w-14 h-14 rounded-xl overflow-hidden bg-slate-100 border border-slate-200 shrink-0">' +
                '<img src="' + escapeHtml_(thumbUrl) + '" alt="' + escapeHtml_(name) + '" loading="lazy" class="w-full h-full object-cover">' +
                (c.hasBackImage ? '<span class="absolute bottom-0.5 right-0.5 px-1 bg-black/70 text-[9px] text-white rounded font-bold">2面</span>' : '') +
              '</button>'
            : '<button type="button" data-bc-action="detail" data-bc-id="' + escapeHtml_(id) + '" class="w-14 h-14 rounded-xl bg-gradient-to-br from-violet-600 to-indigo-700 text-white font-bold text-sm flex items-center justify-center shrink-0">' + escapeHtml_(initials) + '</button>') +
          '<div class="flex-1 min-w-0">' +
            '<div class="flex items-center justify-between gap-1.5">' +
              '<button type="button" data-bc-action="detail" data-bc-id="' + escapeHtml_(id) + '" class="text-left text-sm font-bold text-slate-900 truncate hover:text-violet-700">' + escapeHtml_(name) + '</button>' +
              '<span class="text-[10px] font-mono text-slate-400 shrink-0">' + escapeHtml_(id) + '</span>' +
            '</div>' +
            (pos ? '<p class="text-[11px] text-slate-500 truncate mt-0.5">' + escapeHtml_(pos) + '</p>' : '') +
            '<p class="text-xs font-bold text-violet-800 truncate mt-0.5">' + escapeHtml_(comp) + '</p>' +
          '</div>' +
        '</div>' +
        (tags.length > 0
          ? '<div class="flex flex-wrap gap-1">' +
              tags.slice(0, 6).map(t =>
                '<button type="button" data-bc-action="filter-tag" data-tag="' + escapeHtml_(String(t).replace(/^#/, '')) + '" class="px-2 py-0.5 rounded-md text-[10px] font-bold bg-violet-50 text-violet-700 border border-violet-200/70">#' + escapeHtml_(String(t).replace(/^#/, '')) + '</button>'
              ).join('') +
            '</div>'
          : '') +
        '<div class="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">' +
          (firstPhone
            ? '<a href="tel:' + escapeHtml_(dial) + '" class="min-h-[40px] inline-flex items-center gap-1.5 px-3 rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs font-bold">📞 ' + escapeHtml_(firstPhone) + '</a>'
            : '<span class="text-[11px] text-slate-400">電話番号なし</span>') +
          '<div class="flex items-center gap-1.5">' +
            '<button type="button" data-bc-action="edit" data-bc-id="' + escapeHtml_(id) + '" class="min-h-[40px] px-2.5 rounded-xl bg-slate-100 hover:bg-violet-100 text-slate-700 hover:text-violet-800 text-xs font-bold">✏️ 編集</button>' +
            '<button type="button" data-bc-action="detail" data-bc-id="' + escapeHtml_(id) + '" class="min-h-[40px] px-3 rounded-xl bg-violet-50 text-violet-800 border border-violet-200 text-xs font-bold">詳細 ›</button>' +
          '</div>' +
        '</div>' +
      '</article>';
    }).join('');
  }

  // Detail Dialog
  function openJpBcDetailDialog_(cardId) {
    const card = state.bc.cards.find(c => c.cardId === cardId);
    if (!card) return;
    state.bc.detailCard = card;
    state.bc.detailSide = sanitizeHttpUrl_(card.imgFrontRef) ? 'front' : (sanitizeHttpUrl_(card.imgBackRef) ? 'back' : 'front');
    state.bc.detailShowJa = false;

    const trBtn = $('btnJpBcTranslateToggle');
    if (trBtn) {
      const showTr = cardHasThaiText_(card);
      trBtn.classList.toggle('hidden', !showTr);
      trBtn.setAttribute('aria-pressed', 'false');
      trBtn.textContent = '🌐 日本語訳';
    }
    if ($('btnJpBcDetailDelete')) {
      $('btnJpBcDetailDelete').classList.toggle('hidden', !state.bc.canDelete);
    }

    renderJpBcDetailBody_();
    const dlg = $('jpBcDetailDialog');
    if (dlg && typeof dlg.showModal === 'function') dlg.showModal();
  }

  function renderJpBcDetailBody_() {
    const card = state.bc.detailCard;
    if (!card) return;
    const cached = state.bc.detailTranslatedCache[card.cardId];
    const useJa = state.bc.detailShowJa && cached && cached.translated;
    const view = useJa ? Object.assign({}, card, cached.translated) : card;

    if ($('jpBcDetailSub')) $('jpBcDetailSub').textContent = (card.cardId || '-') + (useJa ? ' ・ 日本語訳表示中' : '');
    if ($('jpBcDetailTitle')) $('jpBcDetailTitle').textContent = view.contactName || view.companyName || '名刺詳細';

    const frontUrl = sanitizeHttpUrl_(card.imgFrontRef);
    const backUrl = sanitizeHttpUrl_(card.imgBackRef);
    const activeImg = state.bc.detailSide === 'back' && backUrl ? backUrl : (frontUrl || backUrl);

    const phones = prioritizePhones_(card.phones);
    const emails = Array.isArray(card.emails) ? card.emails.filter(Boolean) : [];
    const tags = Array.isArray(view.tags) ? view.tags : [];
    const safeWeb = sanitizeHttpUrl_(card.website && !/^https?:\/\//i.test(card.website) ? ('https://' + card.website) : card.website);

    const imgSection = activeImg
      ? '<div class="space-y-2">' +
          '<button type="button" data-bc-detail-act="zoom-img" data-url="' + escapeHtml_(activeImg) + '" class="block w-full rounded-2xl overflow-hidden bg-slate-100 border border-slate-200">' +
            '<img src="' + escapeHtml_(activeImg) + '" alt="名刺画像" class="w-full max-h-52 object-contain">' +
          '</button>' +
          ((frontUrl && backUrl)
            ? '<div class="grid grid-cols-2 gap-2">' +
                '<button type="button" data-bc-detail-act="side-front" class="min-h-[40px] rounded-xl text-xs font-bold ' + (state.bc.detailSide === 'front' ? 'bg-violet-700 text-white' : 'bg-slate-100 text-slate-700') + '">表面</button>' +
                '<button type="button" data-bc-detail-act="side-back" class="min-h-[40px] rounded-xl text-xs font-bold ' + (state.bc.detailSide === 'back' ? 'bg-violet-700 text-white' : 'bg-slate-100 text-slate-700') + '">裏面</button>' +
              '</div>'
            : '') +
        '</div>'
      : '';

    const phonesHtml = phones.length
      ? '<div class="space-y-1.5">' +
          phones.map(ph =>
            '<a href="tel:' + escapeHtml_(cleanDialPhone_(ph)) + '" class="jp-tap w-full px-3.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-900 font-bold text-xs flex items-center justify-between gap-2">' +
              '<span>📞 ' + escapeHtml_(ph) + '</span><span class="text-[11px]">電話をかける ↗</span>' +
            '</a>'
          ).join('') +
        '</div>'
      : '';

    const emailsHtml = emails.length
      ? '<div class="space-y-1.5">' +
          emails.map(em =>
            '<a href="mailto:' + escapeHtml_(em) + '" class="jp-tap w-full px-3.5 rounded-xl bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-900 font-bold text-xs flex items-center justify-between gap-2">' +
              '<span class="truncate">✉️ ' + escapeHtml_(em) + '</span><span class="text-[11px] shrink-0">メール ↗</span>' +
            '</a>'
          ).join('') +
        '</div>'
      : '';

    const body = $('jpBcDetailBody');
    if (body) {
      body.innerHTML =
        imgSection +
        '<div class="bg-slate-50 rounded-2xl border border-slate-200 p-3.5 space-y-1">' +
          '<p class="text-base font-bold text-slate-900">' + escapeHtml_(view.contactName || '氏名未登録') + '</p>' +
          (view.position ? '<p class="text-xs text-slate-600">' + escapeHtml_(view.position) + '</p>' : '') +
          '<p class="text-sm font-bold text-violet-800 pt-0.5">' + escapeHtml_(view.companyName || '-') + '</p>' +
        '</div>' +
        phonesHtml +
        emailsHtml +
        '<div class="grid grid-cols-2 gap-2">' +
          (safeWeb ? '<a href="' + escapeHtml_(safeWeb) + '" target="_blank" rel="noopener noreferrer" class="min-h-[44px] px-3 rounded-xl bg-slate-100 border border-slate-200 text-slate-800 text-xs font-bold flex items-center justify-center gap-1">🌐 Webサイト ↗</a>' : '') +
          (card.lineId ? '<button type="button" data-bc-detail-act="copy-line" data-line="' + escapeHtml_(card.lineId) + '" class="min-h-[44px] px-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center justify-center gap-1">💬 LINE: ' + escapeHtml_(card.lineId) + '</button>' : '') +
        '</div>' +
        (view.address ? '<div class="bg-slate-50 rounded-xl border border-slate-200 p-3 text-xs"><div class="text-[11px] font-bold text-slate-500 mb-0.5">📍 住所</div><p class="text-slate-800 leading-relaxed whitespace-pre-wrap">' + escapeHtml_(view.address) + '</p></div>' : '') +
        (tags.length ? '<div class="flex flex-wrap gap-1.5">' + tags.map(t => '<span class="px-2.5 py-1 rounded-lg text-xs font-bold bg-violet-50 text-violet-800 border border-violet-200">#' + escapeHtml_(String(t).replace(/^#/, '')) + '</span>').join('') + '</div>' : '') +
        (view.notes ? '<div class="bg-amber-50/70 rounded-xl border border-amber-200 p-3 text-xs"><div class="text-[11px] font-bold text-amber-800 mb-0.5">📝 メモ</div><p class="text-slate-800 leading-relaxed whitespace-pre-wrap">' + escapeHtml_(view.notes) + '</p></div>' : '') +
        '<p class="text-[11px] text-slate-400 text-right">登録：' + escapeHtml_(card.createdByName || card.createdBy || '-') + '（' + escapeHtml_(String(card.updatedAt || card.createdAt || '').slice(0, 10)) + '）</p>';
    }
  }

  async function toggleJpBcDetailTranslate_() {
    const card = state.bc.detailCard;
    const btn = $('btnJpBcTranslateToggle');
    if (!card || !btn) return;

    if (state.bc.detailShowJa) {
      state.bc.detailShowJa = false;
      btn.setAttribute('aria-pressed', 'false');
      btn.textContent = '🌐 日本語訳';
      renderJpBcDetailBody_();
      return;
    }

    if (state.bc.detailTranslatedCache[card.cardId]) {
      state.bc.detailShowJa = true;
      btn.setAttribute('aria-pressed', 'true');
      btn.textContent = '原文';
      renderJpBcDetailBody_();
      return;
    }

    btn.disabled = true;
    btn.textContent = '翻訳中...';
    try {
      const res = await jsonpRequest(Object.assign({ action: 'translateJpBusinessCard', cardId: card.cardId }, getAuthParams_()), 35000);
      if (res && res.success && res.translated) {
        state.bc.detailTranslatedCache[card.cardId] = res;
        state.bc.detailShowJa = true;
        btn.setAttribute('aria-pressed', 'true');
        btn.textContent = '原文';
        renderJpBcDetailBody_();
      } else {
        showToast((res && res.error) || '翻訳に失敗しました', 'error');
        btn.textContent = '🌐 日本語訳';
      }
    } catch (err) {
      showToast('翻訳エラー: ' + err.message, 'error');
      btn.textContent = '🌐 日本語訳';
    } finally {
      btn.disabled = false;
    }
  }

  // Client-Side Image Compression (Rule 26: max 1200px, JPEG 0.75, 10MB cap)
  function compressCardImageFile_(file) {
    return new Promise((resolve, reject) => {
      if (!file) return reject(new Error('ファイルが見つかりません'));
      if (file.size > 10 * 1024 * 1024) {
        return reject(new Error('画像サイズは 10MB 以下にしてください'));
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('画像の読み込みに失敗しました'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('非対応の画像形式です（JPG/PNGをご利用ください）'));
        img.onload = () => {
          const maxDim = 1200;
          let w = img.width;
          let h = img.height;
          if (w > maxDim || h > maxDim) {
            if (w >= h) { h = Math.round((h * maxDim) / w); w = maxDim; }
            else { w = Math.round((w * maxDim) / h); h = maxDim; }
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/jpeg', 0.75));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function updateBcPhotoPreview_(side) {
    const isFront = side === 'front';
    const src = isFront ? (state.bc.frontBase64 || state.bc.frontExistingUrl) : (state.bc.backBase64 || state.bc.backExistingUrl);
    const wrap = $(isFront ? 'jpBcFrontPreviewWrap' : 'jpBcBackPreviewWrap');
    const img = $(isFront ? 'jpBcFrontPreviewImg' : 'jpBcBackPreviewImg');
    if (wrap) wrap.classList.toggle('hidden', !src);
    if (img) img.src = src || '';
  }

  function renderJpBcFormTags_() {
    const wrap = $('jpBcFormTagsList');
    if (!wrap) return;
    wrap.innerHTML = state.bc.formTags.map((t, idx) =>
      '<span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-violet-100 text-violet-900 text-xs font-bold">' +
        '#' + escapeHtml_(t) +
        '<button type="button" data-bc-rm-tag="' + idx + '" aria-label="タグ削除" class="w-5 h-5 rounded-full bg-violet-200 text-violet-900 text-[10px] font-bold">✕</button>' +
      '</span>'
    ).join('');
  }

  function addTagFromInput_() {
    const inp = $('jpBcTagInput');
    if (!inp) return;
    const raw = inp.value.trim();
    if (!raw) return;
    raw.split(/[,、\s]+/).forEach(part => {
      const clean = part.replace(/^#/, '').trim();
      if (clean && !state.bc.formTags.some(t => t.toLowerCase() === clean.toLowerCase())) {
        state.bc.formTags.push(clean);
      }
    });
    inp.value = '';
    renderJpBcFormTags_();
  }

  function openJpBcFormDialog_(existingCard) {
    const bc = state.bc;
    bc.editingCardId = existingCard ? (existingCard.cardId || '') : '';
    bc.frontBase64 = '';
    bc.backBase64 = '';
    bc.frontExistingUrl = existingCard ? sanitizeHttpUrl_(existingCard.imgFrontRef) : '';
    bc.backExistingUrl = existingCard ? sanitizeHttpUrl_(existingCard.imgBackRef) : '';
    bc.formTags = existingCard && Array.isArray(existingCard.tags) ? existingCard.tags.map(t => String(t).replace(/^#/, '').trim()).filter(Boolean) : [];
    bc.detectedDup = null;

    if ($('jpBcFormDialogTitle')) $('jpBcFormDialogTitle').textContent = bc.editingCardId ? ('✏️ 名刺を編集 (' + bc.editingCardId + ')') : '📇 名刺を新規登録';
    if ($('btnJpBcSubmit')) $('btnJpBcSubmit').textContent = bc.editingCardId ? '💾 変更を保存する' : '💾 名刺を保存する';
    if ($('jpBcDupCompareBanner')) $('jpBcDupCompareBanner').classList.add('hidden');

    if ($('jpBcContactName')) $('jpBcContactName').value = existingCard ? (existingCard.contactName || '') : '';
    if ($('jpBcCompanyName')) $('jpBcCompanyName').value = existingCard ? (existingCard.companyName || '') : '';
    if ($('jpBcPosition')) $('jpBcPosition').value = existingCard ? (existingCard.position || '') : '';
    if ($('jpBcPhone')) $('jpBcPhone').value = existingCard && Array.isArray(existingCard.phones) ? existingCard.phones.join(', ') : '';
    if ($('jpBcEmail')) $('jpBcEmail').value = existingCard && Array.isArray(existingCard.emails) ? existingCard.emails.join(', ') : '';
    if ($('jpBcWebsite')) $('jpBcWebsite').value = existingCard ? (existingCard.website || '') : '';
    if ($('jpBcLineId')) $('jpBcLineId').value = existingCard ? (existingCard.lineId || '') : '';
    if ($('jpBcAddress')) $('jpBcAddress').value = existingCard ? (existingCard.address || '') : '';
    if ($('jpBcNotes')) $('jpBcNotes').value = existingCard ? (existingCard.notes || '') : '';
    if ($('jpBcTagInput')) $('jpBcTagInput').value = '';
    if ($('jpBcFrontFile')) $('jpBcFrontFile').value = '';
    if ($('jpBcBackFile')) $('jpBcBackFile').value = '';

    updateBcPhotoPreview_('front');
    updateBcPhotoPreview_('back');
    renderJpBcFormTags_();

    const dlg = $('jpBcFormDialog');
    if (dlg && typeof dlg.showModal === 'function') dlg.showModal();
  }

  function findClientBcDuplicate_(parsed) {
    const normName = String(parsed.contactName || '').trim().toLowerCase();
    const normComp = String(parsed.companyName || '').trim().toLowerCase();
    const normPhones = (Array.isArray(parsed.phones) ? parsed.phones : []).map(p => String(p).replace(/\D/g, '')).filter(d => d.length >= 8);
    return (state.bc.cards || []).find(c => {
      if (state.bc.editingCardId && c.cardId === state.bc.editingCardId) return false;
      const cName = String(c.contactName || '').trim().toLowerCase();
      const cComp = String(c.companyName || '').trim().toLowerCase();
      if (normName && cName) {
        if (normName === cName && (!normComp || !cComp || normComp === cComp || normComp.includes(cComp) || cComp.includes(normComp))) return true;
        if (normPhones.length > 0) {
          const cPhones = (c.phones || []).map(p => String(p).replace(/\D/g, '')).filter(d => d.length >= 8);
          const matchMob = normPhones.filter(np => cPhones.includes(np)).some(d => d.length === 10 && (d.startsWith('06') || d.startsWith('08') || d.startsWith('09')));
          if (matchMob && (!normComp || !cComp || normComp === cComp)) return true;
        }
      }
      return false;
    }) || null;
  }

  async function triggerJpBcAiScan_() {
    const bc = state.bc;
    if (bc.pendingCompressCount > 0) {
      showToast('画像を処理中です。少しお待ちください', 'info');
      return;
    }
    if (!bc.frontBase64 && !bc.backBase64) {
      showToast('先に表面または裏面の画像を選択してください', 'error');
      return;
    }

    const btn = $('btnJpBcAiScan');
    if (btn) {
      btn.disabled = true;
      btn.textContent = (bc.frontBase64 && bc.backBase64)
        ? '⚡ AI が表・裏2面を読み取り中...'
        : '⚡ AI が名刺を読み取り中...';
    }
    try {
      const res = await postApiRequest({
        action: 'scanJpBusinessCard',
        frontImageBase64: bc.frontBase64,
        backImageBase64: bc.backBase64
      });
      if (!res || !res.success || !res.data) {
        showToast((res && res.error) || 'AI 読み取りに失敗しました', 'error');
        return;
      }
      const d = res.data;
      if (d.contactName && $('jpBcContactName')) $('jpBcContactName').value = d.contactName;
      if (d.companyName && $('jpBcCompanyName')) $('jpBcCompanyName').value = d.companyName;
      if (d.position && $('jpBcPosition')) $('jpBcPosition').value = d.position;
      if (Array.isArray(d.phones) && d.phones.length && $('jpBcPhone')) $('jpBcPhone').value = prioritizePhones_(d.phones).join(', ');
      if (Array.isArray(d.emails) && d.emails.length && $('jpBcEmail')) $('jpBcEmail').value = d.emails.join(', ');
      if (d.website && $('jpBcWebsite')) $('jpBcWebsite').value = d.website;
      if (d.lineId && $('jpBcLineId')) $('jpBcLineId').value = d.lineId;
      if (d.address && $('jpBcAddress')) $('jpBcAddress').value = d.address;

      // Rule 38: Keep notes & tags clean slate (never auto-fill); check duplicates without silent overwrite
      const dup = findClientBcDuplicate_(d);
      const banner = $('jpBcDupCompareBanner');
      if (dup && banner) {
        bc.detectedDup = dup;
        if ($('jpBcDupNewInfo')) $('jpBcDupNewInfo').textContent = (d.contactName || '-') + '（' + (d.companyName || '-') + '）';
        if ($('jpBcDupOldInfo')) $('jpBcDupOldInfo').textContent = (dup.contactName || '-') + '（' + (dup.companyName || '-') + '）[' + dup.cardId + ']';
        banner.classList.remove('hidden');
        showToast('AI 読み取り完了（類似する既存名刺が見つかりました）', 'info');
      } else {
        bc.detectedDup = null;
        if (banner) banner.classList.add('hidden');
        showToast('⚡ AI が名刺情報を入力しました！内容をご確認のうえ保存してください', 'success');
      }
    } catch (err) {
      showToast('スキャンエラー: ' + err.message, 'error');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '⚡ AI で名刺を読み取る（表・裏自動合成）';
      }
    }
  }

  async function handleSubmitJpBc_(e, forceSave) {
    if (e && typeof e.preventDefault === 'function') e.preventDefault();
    const bc = state.bc;
    if (state.submitting || bc.pendingCompressCount > 0) return;

    addTagFromInput_();
    const contactName = ($('jpBcContactName') ? $('jpBcContactName').value : '').trim();
    const companyName = ($('jpBcCompanyName') ? $('jpBcCompanyName').value : '').trim();
    if (!contactName && !companyName) {
      showToast('氏名または会社名を入力してください', 'error');
      return;
    }

    const payload = {
      action: 'saveJpBusinessCard',
      cardId: bc.editingCardId || '',
      forceSave: Boolean(forceSave),
      contactName: contactName,
      companyName: companyName,
      position: ($('jpBcPosition') ? $('jpBcPosition').value : '').trim(),
      phones: ($('jpBcPhone') ? $('jpBcPhone').value : '').split(/[,;\n]+/).map(s => s.trim()).filter(Boolean),
      emails: ($('jpBcEmail') ? $('jpBcEmail').value : '').split(/[,;\s]+/).map(s => s.trim()).filter(Boolean),
      website: ($('jpBcWebsite') ? $('jpBcWebsite').value : '').trim(),
      lineId: ($('jpBcLineId') ? $('jpBcLineId').value : '').trim(),
      address: ($('jpBcAddress') ? $('jpBcAddress').value : '').trim(),
      tags: bc.formTags.slice(),
      notes: ($('jpBcNotes') ? $('jpBcNotes').value : '').trim(),
      frontImageBase64: bc.frontBase64,
      backImageBase64: bc.backBase64,
      imgFrontRef: bc.frontExistingUrl,
      imgBackRef: bc.backExistingUrl,
      hasBackImage: Boolean(bc.backBase64 || bc.backExistingUrl)
    };

    const btn = $('btnJpBcSubmit');
    state.submitting = true;
    if (btn) {
      btn.disabled = true;
      btn.textContent = '保存中...';
    }
    try {
      const res = await postApiRequest(payload);
      if (res && res.status === 'duplicate_found' && res.existingCard) {
        bc.pendingDupPayload = payload;
        bc.pendingDupCard = res.existingCard;
        openJpBcDupDialog_(res.existingCard);
        return;
      }
      if (res && res.success) {
        const isEdit = Boolean(bc.editingCardId);
        const dlg = $('jpBcFormDialog');
        if (dlg && dlg.open) dlg.close('saved');
        if (res.card) {
          delete bc.detailTranslatedCache[res.card.cardId];
          const idx = bc.cards.findIndex(c => c.cardId === res.card.cardId);
          if (idx >= 0) bc.cards[idx] = res.card;
          else bc.cards.unshift(res.card);
          rebuildBcTopTags_();
          renderJpBcTagBar_();
          renderJpBcList_();
        }
        showToast(isEdit ? '名刺を更新しました' : '名刺を保存しました', 'success');
        loadJpBusinessCards(true);
      } else {
        showToast((res && res.error) || '名刺の保存に失敗しました', 'error');
      }
    } catch (err) {
      showToast('通信エラー: ' + err.message, 'error');
    } finally {
      state.submitting = false;
      if (btn) {
        btn.disabled = false;
        btn.textContent = bc.editingCardId ? '💾 変更を保存する' : '💾 名刺を保存する';
      }
    }
  }

  function openJpBcDupDialog_(existingCard) {
    if ($('jpBcDupDialogMsg')) {
      $('jpBcDupDialogMsg').textContent = '同じ担当者または電話番号の名刺（' + existingCard.cardId + '）がすでに登録されています。タグ・メモを統合しますか？';
    }
    if ($('jpBcDupExistName')) $('jpBcDupExistName').textContent = existingCard.contactName || '氏名未登録';
    if ($('jpBcDupExistId')) $('jpBcDupExistId').textContent = existingCard.cardId || '-';
    if ($('jpBcDupExistCompany')) $('jpBcDupExistCompany').textContent = existingCard.companyName || '-';
    if ($('jpBcDupExistTags')) {
      const exTags = Array.isArray(existingCard.tags) ? existingCard.tags : [];
      $('jpBcDupExistTags').innerHTML = exTags.length
        ? exTags.map(t => '<span class="px-2 py-0.5 rounded bg-slate-200 text-slate-700 text-[10px] font-bold">#' + escapeHtml_(String(t).replace(/^#/, '')) + '</span>').join('')
        : '<span class="text-[10px] text-slate-400">タグなし</span>';
    }
    const dlg = $('jpBcDupDialog');
    if (dlg && typeof dlg.showModal === 'function') dlg.showModal();
  }

  async function handleMergeJpBcDup_() {
    const bc = state.bc;
    if (!bc.pendingDupCard || !bc.pendingDupPayload || state.submitting) return;
    const btn = $('btnJpBcDupMerge');
    state.submitting = true;
    if (btn) { btn.disabled = true; btn.textContent = '統合中...'; }
    try {
      const res = await postApiRequest({
        action: 'mergeJpBusinessCardTags',
        cardId: bc.pendingDupCard.cardId,
        tags: bc.pendingDupPayload.tags || [],
        notes: bc.pendingDupPayload.notes || ''
      });
      if (res && res.success) {
        if ($('jpBcDupDialog') && $('jpBcDupDialog').open) $('jpBcDupDialog').close();
        if ($('jpBcFormDialog') && $('jpBcFormDialog').open) $('jpBcFormDialog').close();
        showToast('既存の名刺にタグ・メモを統合しました', 'success');
        await loadJpBusinessCards(true);
      } else {
        showToast((res && res.error) || '統合に失敗しました', 'error');
      }
    } catch (err) {
      showToast('通信エラー: ' + err.message, 'error');
    } finally {
      state.submitting = false;
      if (btn) { btn.disabled = false; btn.textContent = '🏷️ 既存カードにタグ・メモを統合（推奨）'; }
    }
  }

  async function handleDeleteJpBc_() {
    const card = state.bc.detailCard;
    if (!card || state.submitting) return;
    if (!window.confirm('「' + (card.contactName || card.companyName) + '」の名刺を削除しますか？')) return;
    const btn = $('btnJpBcDetailDelete');
    state.submitting = true;
    if (btn) { btn.disabled = true; btn.textContent = '削除中...'; }
    try {
      const res = await postApiRequest({ action: 'deleteJpBusinessCard', cardId: card.cardId });
      if (res && res.success) {
        if ($('jpBcDetailDialog') && $('jpBcDetailDialog').open) $('jpBcDetailDialog').close();
        state.bc.cards = state.bc.cards.filter(c => c.cardId !== card.cardId);
        rebuildBcTopTags_();
        renderJpBcTagBar_();
        renderJpBcList_();
        showToast('名刺を削除しました', 'success');
      } else {
        showToast((res && res.error) || '削除に失敗しました', 'error');
      }
    } catch (err) {
      showToast('通信エラー: ' + err.message, 'error');
    } finally {
      state.submitting = false;
      if (btn) { btn.disabled = false; btn.textContent = '🗑️ 削除'; }
    }
  }

  function bindBusinessCardsEvents_() {
    if ($('btnJpBcOpenAdd')) $('btnJpBcOpenAdd').addEventListener('click', () => openJpBcFormDialog_(null));

    const searchInp = $('jpBcSearchInput');
    if (searchInp) {
      searchInp.addEventListener('input', () => {
        state.bc.query = searchInp.value.trim();
        if ($('btnJpBcClearSearch')) $('btnJpBcClearSearch').classList.toggle('hidden', !state.bc.query);
        renderJpBcList_();
      });
      searchInp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && (e.isComposing || e.keyCode === 229)) e.preventDefault();
      });
    }
    if ($('btnJpBcClearSearch')) {
      $('btnJpBcClearSearch').addEventListener('click', () => {
        if (searchInp) searchInp.value = '';
        state.bc.query = '';
        $('btnJpBcClearSearch').classList.add('hidden');
        renderJpBcList_();
      });
    }

    if ($('jpBcTagFilterBar')) {
      $('jpBcTagFilterBar').addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-bc-tag]');
        if (!btn) return;
        state.bc.activeTag = btn.getAttribute('data-bc-tag') || '';
        renderJpBcTagBar_();
        renderJpBcList_();
      });
    }

    if ($('jpBcListContainer')) {
      $('jpBcListContainer').addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-bc-action]');
        if (!btn) return;
        const act = btn.getAttribute('data-bc-action');
        const id = btn.getAttribute('data-bc-id') || '';
        if (act === 'detail') openJpBcDetailDialog_(id);
        else if (act === 'edit') {
          const found = state.bc.cards.find(c => c.cardId === id);
          if (found) openJpBcFormDialog_(found);
        } else if (act === 'filter-tag') {
          state.bc.activeTag = btn.getAttribute('data-tag') || '';
          renderJpBcTagBar_();
          renderJpBcList_();
        }
      });
    }

    // Detail Dialog controls
    if ($('btnJpBcDetailClose')) $('btnJpBcDetailClose').addEventListener('click', () => { if ($('jpBcDetailDialog').open) $('jpBcDetailDialog').close(); });
    if ($('btnJpBcTranslateToggle')) $('btnJpBcTranslateToggle').addEventListener('click', toggleJpBcDetailTranslate_);
    if ($('btnJpBcDetailEdit')) {
      $('btnJpBcDetailEdit').addEventListener('click', () => {
        const card = state.bc.detailCard;
        if ($('jpBcDetailDialog') && $('jpBcDetailDialog').open) $('jpBcDetailDialog').close();
        if (card) openJpBcFormDialog_(card);
      });
    }
    if ($('btnJpBcDetailDelete')) $('btnJpBcDetailDelete').addEventListener('click', handleDeleteJpBc_);
    if ($('jpBcDetailBody')) {
      $('jpBcDetailBody').addEventListener('click', async (e) => {
        const btn = e.target.closest('button[data-bc-detail-act]');
        if (!btn) return;
        const act = btn.getAttribute('data-bc-detail-act');
        if (act === 'side-front') { state.bc.detailSide = 'front'; renderJpBcDetailBody_(); }
        else if (act === 'side-back') { state.bc.detailSide = 'back'; renderJpBcDetailBody_(); }
        else if (act === 'zoom-img') {
          const url = sanitizeHttpUrl_(btn.getAttribute('data-url'));
          if (url && $('jpAttachImg') && $('jpAttachExternalLink') && $('jpAttachDialog')) {
            $('jpAttachImg').src = url;
            $('jpAttachExternalLink').href = url;
            $('jpAttachDialog').showModal();
          }
        } else if (act === 'copy-line') {
          const lid = btn.getAttribute('data-line') || '';
          try {
            await navigator.clipboard.writeText(lid);
            showToast('LINE ID をコピーしました：' + lid, 'success');
          } catch (err) {
            showToast('LINE ID：' + lid, 'info');
          }
        }
      });
    }

    // Form Dialog controls
    if ($('btnJpBcFormClose')) $('btnJpBcFormClose').addEventListener('click', () => { if ($('jpBcFormDialog').open) $('jpBcFormDialog').close(); });
    const bindFileInput = (inputId, side) => {
      const inp = $(inputId);
      if (!inp) return;
      inp.addEventListener('change', async () => {
        const file = inp.files && inp.files[0];
        if (!file) return;
        state.bc.pendingCompressCount++;
        try {
          const dataUrl = await compressCardImageFile_(file);
          if (side === 'front') state.bc.frontBase64 = dataUrl;
          else state.bc.backBase64 = dataUrl;
          updateBcPhotoPreview_(side);
        } catch (err) {
          showToast(err.message || '画像処理に失敗しました', 'error');
        } finally {
          state.bc.pendingCompressCount = Math.max(0, state.bc.pendingCompressCount - 1);
        }
      });
    };
    bindFileInput('jpBcFrontFile', 'front');
    bindFileInput('jpBcBackFile', 'back');

    if ($('btnJpBcClearFront')) {
      $('btnJpBcClearFront').addEventListener('click', () => {
        state.bc.frontBase64 = '';
        state.bc.frontExistingUrl = '';
        if ($('jpBcFrontFile')) $('jpBcFrontFile').value = '';
        updateBcPhotoPreview_('front');
      });
    }
    if ($('btnJpBcClearBack')) {
      $('btnJpBcClearBack').addEventListener('click', () => {
        state.bc.backBase64 = '';
        state.bc.backExistingUrl = '';
        if ($('jpBcBackFile')) $('jpBcBackFile').value = '';
        updateBcPhotoPreview_('back');
      });
    }
    if ($('btnJpBcAiScan')) $('btnJpBcAiScan').addEventListener('click', triggerJpBcAiScan_);
    if ($('btnJpBcChooseUpdate')) {
      $('btnJpBcChooseUpdate').addEventListener('click', () => {
        if (!state.bc.detectedDup) return;
        state.bc.editingCardId = state.bc.detectedDup.cardId;
        if ($('jpBcFormDialogTitle')) $('jpBcFormDialogTitle').textContent = '✏️ 既存名刺を更新 (' + state.bc.editingCardId + ')';
        if ($('btnJpBcSubmit')) $('btnJpBcSubmit').textContent = '💾 既存名刺を上書き保存';
        if ($('jpBcDupCompareBanner')) $('jpBcDupCompareBanner').classList.add('hidden');
        showToast('既存名刺 (' + state.bc.editingCardId + ') の更新モードに切り替えました', 'info');
      });
    }
    if ($('btnJpBcKeepAsNew')) {
      $('btnJpBcKeepAsNew').addEventListener('click', () => {
        state.bc.detectedDup = null;
        if ($('jpBcDupCompareBanner')) $('jpBcDupCompareBanner').classList.add('hidden');
      });
    }

    if ($('btnJpBcAddTag')) $('btnJpBcAddTag').addEventListener('click', addTagFromInput_);
    if ($('jpBcTagInput')) {
      $('jpBcTagInput').addEventListener('keydown', (e) => {
        if (e.isComposing || e.keyCode === 229) return;
        if (e.key === 'Enter') {
          e.preventDefault();
          addTagFromInput_();
        }
      });
    }
    if ($('jpBcFormTagsList')) {
      $('jpBcFormTagsList').addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-bc-rm-tag]');
        if (!btn) return;
        const idx = parseInt(btn.getAttribute('data-bc-rm-tag'), 10);
        if (!isNaN(idx)) {
          state.bc.formTags.splice(idx, 1);
          renderJpBcFormTags_();
        }
      });
    }
    if ($('jpBcForm')) {
      $('jpBcForm').addEventListener('submit', (e) => handleSubmitJpBc_(e, false));
      $('jpBcForm').addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && (e.isComposing || e.keyCode === 229)) e.preventDefault();
      });
    }

    // Duplicate Dialog controls
    if ($('btnJpBcDupClose')) $('btnJpBcDupClose').addEventListener('click', () => { if ($('jpBcDupDialog').open) $('jpBcDupDialog').close(); });
    if ($('btnJpBcDupCancel')) $('btnJpBcDupCancel').addEventListener('click', () => { if ($('jpBcDupDialog').open) $('jpBcDupDialog').close(); });
    if ($('btnJpBcDupMerge')) $('btnJpBcDupMerge').addEventListener('click', handleMergeJpBcDup_);
    if ($('btnJpBcDupForce')) {
      $('btnJpBcDupForce').addEventListener('click', () => {
        if ($('jpBcDupDialog') && $('jpBcDupDialog').open) $('jpBcDupDialog').close();
        handleSubmitJpBc_(null, true);
      });
    }
  }

  // ==========================================================================
  // 9. DOM EVENT BINDINGS & LIFECYCLE
  // ==========================================================================
  function bindAllEvents_() {
    setupNativeDialogs_();
    bindTablistKeyboard_(MAIN_TABS, activateMainTab);
    bindTablistKeyboard_(SUB_TABS, activateSubTab);
    bindApprovalPanelEvents_();
    bindBusinessCardsEvents_();
    populateRoomTimeSelects_();

    if ($('btnJpRetryInit')) $('btnJpRetryInit').addEventListener('click', () => window.location.reload());
    if ($('jpRegisterForm')) $('jpRegisterForm').addEventListener('submit', handleJpRegisterSubmit_);

    if ($('btnJpHeaderRefresh')) {
      $('btnJpHeaderRefresh').addEventListener('click', () => {
        if (state.activeTab === 'approvals') loadJpApprovals(false);
        else if (state.activeTab === 'rooms') loadJpRoomData();
        else if (state.activeTab === 'cards') loadJpBusinessCards(false);
        else if (state.activeTab === 'settings') loadJpTelegramStatus();
        else showToast('最新状態です', 'info');
      });
    }

    // Ringi Dialog controls
    if ($('btnJpRingiDialogClose')) {
      $('btnJpRingiDialogClose').addEventListener('click', () => {
        const dlg = $('jpRingiDialog');
        if (dlg && dlg.open) dlg.close();
      });
    }
    if ($('btnJpRingiOrigToggle')) {
      $('btnJpRingiOrigToggle').addEventListener('click', () => {
        state.ringiShowOrig = !state.ringiShowOrig;
        $('btnJpRingiOrigToggle').setAttribute('aria-pressed', state.ringiShowOrig ? 'true' : 'false');
        renderRingiDialogBody_();
      });
    }
    if ($('jpRingiActionBtns')) {
      $('jpRingiActionBtns').addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-ringi-action]');
        if (!btn) return;
        submitRingiDecision_(btn.getAttribute('data-ringi-action'), btn);
      });
    }

    // Reject Dialog controls (with Japanese IME isComposing guard)
    if ($('btnJpRejectDialogClose')) {
      $('btnJpRejectDialogClose').addEventListener('click', () => {
        const dlg = $('jpRejectDialog');
        if (dlg && dlg.open) dlg.close();
      });
    }
    if ($('btnJpRejectCancel')) {
      $('btnJpRejectCancel').addEventListener('click', () => {
        const dlg = $('jpRejectDialog');
        if (dlg && dlg.open) dlg.close();
      });
    }
    if ($('jpRejectQuickBtns')) {
      $('jpRejectQuickBtns').addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-quick-reason]');
        if (!btn) return;
        if ($('jpRejectComment')) $('jpRejectComment').value = btn.getAttribute('data-quick-reason') || '';
      });
    }
    if ($('jpRejectComment')) {
      $('jpRejectComment').addEventListener('keydown', (e) => {
        if (e.isComposing || e.keyCode === 229) return;
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          confirmRejectDialog_();
        }
      });
    }
    if ($('btnJpRejectConfirm')) {
      $('btnJpRejectConfirm').addEventListener('click', confirmRejectDialog_);
    }

    // Attachment Dialog close
    if ($('btnJpAttachDialogClose')) {
      $('btnJpAttachDialogClose').addEventListener('click', () => {
        const dlg = $('jpAttachDialog');
        if (dlg && dlg.open) dlg.close();
      });
    }

    // Live Interpreter controls
    if ($('btnJpModeOneOnOne')) $('btnJpModeOneOnOne').addEventListener('click', () => setLiveMode_('one_on_one'));
    if ($('btnJpModeMeeting')) $('btnJpModeMeeting').addEventListener('click', () => setLiveMode_('meeting_listen'));
    if ($('btnJpOutVoice')) $('btnJpOutVoice').addEventListener('click', () => setLiveVoiceOutput_(true));
    if ($('btnJpOutSubOnly')) $('btnJpOutSubOnly').addEventListener('click', () => setLiveVoiceOutput_(false));
    if ($('btnJpLiveToggle')) {
      $('btnJpLiveToggle').addEventListener('click', () => {
        if (state.live.isRunning) stopJpLiveInterpreter_();
        else startJpLiveInterpreter_();
      });
    }
    if ($('btnJpOpenExternal')) $('btnJpOpenExternal').addEventListener('click', openExternalBrowserForTranslate_);
    if ($('btnJpCopyFeed')) {
      $('btnJpCopyFeed').addEventListener('click', async () => {
        if (!state.live.history.length) {
          showToast('コピーする履歴がありません', 'info');
          return;
        }
        const txt = state.live.history.map(h =>
          '[' + h.time + '] ' + h.tag + '\n' + (h.src ? '原文: ' + h.src + '\n' : '') + '訳文: ' + h.out
        ).join('\n\n');
        try {
          await navigator.clipboard.writeText(txt);
          showToast('通訳履歴をコピーしました', 'success');
        } catch (e) {
          showToast('コピーに失敗しました', 'error');
        }
      });
    }
    if ($('btnJpClearFeed')) {
      $('btnJpClearFeed').addEventListener('click', () => {
        state.live.history = [];
        if ($('jpTranslateFeed')) {
          $('jpTranslateFeed').innerHTML = '<p class="text-xs text-slate-400 text-center py-4">まだ通訳履歴はありません</p>';
        }
        if ($('jpCinemaSrc')) $('jpCinemaSrc').textContent = 'マイクに向かってお話しください...';
        if ($('jpCinemaOut')) $('jpCinemaOut').textContent = '通訳結果がここに大きく表示されます';
      });
    }

    // Room Booking controls
    if ($('jpRequireHr')) {
      $('jpRequireHr').addEventListener('change', () => {
        const box = $('jpHrHospitalityBox');
        if (box) box.hidden = !$('jpRequireHr').checked;
      });
    }
    if ($('jpRoomForm')) {
      $('jpRoomForm').addEventListener('submit', handleSubmitJpRoomBooking_);
      $('jpRoomForm').addEventListener('change', (e) => {
        if (e.target && (e.target.name === 'jpRoomId' || e.target.id === 'jpRoomDate' || e.target.id === 'jpRoomStartTime' || e.target.id === 'jpRoomEndTime')) {
          checkRoomConflictPreview_();
        }
      });
      // Guard Japanese IME Enter key from premature submission on text inputs
      $('jpRoomForm').addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && (e.isComposing || e.keyCode === 229)) {
          e.preventDefault();
        }
      });
    }
    if ($('btnJpReloadRooms')) $('btnJpReloadRooms').addEventListener('click', loadJpRoomData);

    // Settings controls
    if ($('btnJpTgInit')) $('btnJpTgInit').addEventListener('click', handleInitJpTelegram_);
    if ($('btnJpTgOpenBot')) $('btnJpTgOpenBot').addEventListener('click', () => openExternalUrl_(state.tgDeepLink));
    if ($('btnJpTgConfirm')) $('btnJpTgConfirm').addEventListener('click', handleConfirmJpTelegram_);
    if ($('btnJpTgSaveManual')) $('btnJpTgSaveManual').addEventListener('click', handleSaveManualTelegram_);
    if ($('btnJpTgUnlink')) $('btnJpTgUnlink').addEventListener('click', handleUnlinkTelegram_);
    if ($('btnJpLangJa')) $('btnJpLangJa').addEventListener('click', () => updatePreferredLang_('ja'));
    if ($('btnJpLangTh')) $('btnJpLangTh').addEventListener('click', () => updatePreferredLang_('th'));

    // Auto-refresh Telegram status when returning from Telegram app
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && state.activeTab === 'settings') {
        loadJpTelegramStatus();
      }
    });

    // Cleanly release mic/WebSocket on page exit
    window.addEventListener('pagehide', () => {
      if (state.live.isRunning) stopJpLiveInterpreter_();
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    bindAllEvents_();
    initJpApp();
  });
})();
