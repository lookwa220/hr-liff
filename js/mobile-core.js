// ============================================================================
// MINAMIDA MOBILE LIFF — CORE ENGINE (Config, API, Auth, Dashboard, Router)
// ============================================================================
    // ==========================================
    // Configuration & State
    // ==========================================
    const LIFF_ID = "2011799105-A1YwHp4u";
    const API_URL = "https://script.google.com/macros/s/AKfycby6LmtU-GITlnyN4W-P8CR8qqUL9UFiWprbrVkQsgVfGunD64pF5hK4q9BrdYuKLWfz7Q/exec";

    let state = {
      lineUserId: '',
      lineProfile: null,
      currentUser: null,
      config: null,
      currentView: 'dashboard'
    };
    window.state = state;

    // ==========================================
    // Utility: JSONP Requester (Bypasses CORS & Google 302 Redirects)
    // ==========================================
    function jsonpRequest(params) {
      return new Promise((resolve, reject) => {
        const callbackName = 'liff_cb_' + Date.now() + '_' + Math.floor(Math.random() * 10000);
        params.callback = callbackName;
        params._t = Date.now(); // Cache buster

        const queryString = Object.keys(params)
          .map(k => encodeURIComponent(k) + '=' + encodeURIComponent(params[k]))
          .join('&');

        const script = document.createElement('script');
        script.src = API_URL + '?' + queryString;
        script.async = true;

        const timeout = setTimeout(() => {
          cleanup();
          reject(new Error('การเชื่อมต่อเซิร์ฟเวอร์หมดเวลา (Timeout)'));
        }, 30000);

        function cleanup() {
          clearTimeout(timeout);
          if (window[callbackName]) delete window[callbackName];
          if (script.parentNode) script.parentNode.removeChild(script);
        }

        window[callbackName] = function(data) {
          cleanup();
          resolve(data);
        };

        script.onerror = function() {
          cleanup();
          reject(new Error('ไม่สามารถเชื่อมต่อ Google Apps Script API ได้'));
        };

        document.body.appendChild(script);
      });
    }

    // ==========================================
    // Utility: POST Requester (For Large Payloads, Images & Signatures)
    // ==========================================
    async function postApiRequest(payload) {
      try {
        const response = await fetch(API_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify(payload)
        });
        if (!response.ok) {
          throw new Error('HTTP Status ' + response.status);
        }
        return await response.json();
      } catch (err) {
        console.error('postApiRequest error:', err);
        throw err;
      }
    }

    function formatCleanDate(str) {
      if (!str) return '-';
      const s = String(str).trim();
      const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (m) return `${m[3]}/${m[2]}/${m[1]}`;
      const mDmy = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
      if (mDmy) return `${mDmy[1]}/${mDmy[2]}/${mDmy[3]}`;
      return s.slice(0, 10);
    }

    function formatCleanTime(str) {
      if (!str) return '';
      const s = String(str).trim();
      const m = s.match(/(\d{2}:\d{2})(?::\d{2})?/);
      return m ? m[1] : s.slice(0, 5);
    }

    function formatCleanShift(str) {
      if (!str) return '';
      let s = String(str).trim();
      s = s.replace(/^กะ+/, '');
      return 'กะ' + s;
    }

    function showToast(message, type = 'success') {
      const t = document.getElementById('toast');
      t.innerText = message;
      t.className = 'fixed top-4 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-xl shadow-lg text-sm font-medium transition-all max-w-[90%] text-center ' +
        (type === 'success' ? 'bg-emerald-600 text-white' : type === 'error' ? 'bg-red-600 text-white' : 'bg-slate-800 text-white');
      t.classList.remove('hidden');
      setTimeout(() => t.classList.add('hidden'), 3500);
    }

    // ==========================================
    // App Initialization (LIFF Setup)
    // ==========================================
    async function initApp() {
      try {
        await liff.init({ liffId: LIFF_ID });

        if (!liff.isLoggedIn()) {
          document.getElementById('loadingTitle').innerText = 'กำลังเข้าสู่ระบบ LINE...';
          liff.login();
          return;
        }

        const profile = await liff.getProfile();
        state.lineProfile = profile;
        state.lineUserId = profile.userId;

        document.getElementById('loadingTitle').innerText = 'กำลังเชื่อมต่อฐานข้อมูลโรงงาน...';

        // โหลด System Config และตรวจสอบพนักงานไปพร้อมกัน
        await Promise.all([
          loadConfig(),
          checkEmployeeRegistration(profile.userId)
        ]);

      } catch (err) {
        console.error(err);
        document.getElementById('loadingTitle').innerText = '❌ เกิดข้อผิดพลาดในการเชื่อมต่อ';
        document.getElementById('loadingDetail').innerHTML = err.message + '<br><button onclick="location.reload()" class="mt-3 px-4 py-2 bg-emerald-600 text-white rounded-lg text-xs font-semibold">ลองใหม่อีกครั้ง</button>';
      }
    }

    async function loadConfig() {
      try {
        const res = await jsonpRequest({ action: 'getConfig' });
        if (res && res.success) {
          state.config = res;
          state.calendarOverrides = res.calendarOverrides || {};
          state.calendarDayTypes = res.calendarDayTypes || {};
          populateTimeOptions();
          populateLeaveTypes(res.leaveTypes);
          if (typeof checkClientLeaveAdvanceNotice === 'function') {
            const sd = document.getElementById('leaveStartDate')?.value || '';
            if (sd) checkClientLeaveAdvanceNotice(sd);
          }
        }
      } catch (e) {
        console.warn('Failed to load config', e);
      }
    }

    function populateTimeOptions() {
      const startSelect = document.getElementById('leaveStartTime');
      const endSelect = document.getElementById('leaveEndTime');
      const otStart = document.getElementById('otStartTime');
      const otEnd = document.getElementById('otEndTime');

      let options = '';
      for (let h = 0; h < 24; h++) {
        const hh = String(h).padStart(2, '0');
        ['00', '15', '30', '45'].forEach(mm => {
          const time = `${hh}:${mm}`;
          options += `<option value="${time}">${time} น.</option>`;
        });
      }

      startSelect.innerHTML = options;
      endSelect.innerHTML = options;
      otStart.innerHTML = options;
      otEnd.innerHTML = options;

      // Default values
      startSelect.value = '08:00';
      endSelect.value = '17:00';
      otStart.value = '17:30';
      otEnd.value = '20:30';
    }

    function populateLeaveTypes(types) {
      const select = document.getElementById('leaveType');
      if (!types || types.length === 0) return;
      select.innerHTML = '<option value="">-- เลือกประเภทการลา --</option>' +
        types.map(t => `<option value="${t.name}">${t.name}</option>`).join('');
    }

    // ==========================================
    // Employee Check & Registration Flow
    // ==========================================
    async function checkEmployeeRegistration(lineUid) {
      try {
        const res = await jsonpRequest({ action: 'checkEmployee', lineUserId: lineUid });
        document.getElementById('loadingScreen').classList.add('hidden');

        if (res && res.success && res.found && res.data) {
          state.currentUser = res.data;
          renderDashboard(res.data);
        } else {
          // ไม่พบพนักงาน -> แสดงหน้าจอ Onboarding
          showRegisterScreen();
        }
      } catch (err) {
        showToast('เชื่อมต่อฐานข้อมูลล้มเหลว: ' + err.message, 'error');
        showRegisterScreen();
      }
    }

    function showRegisterScreen() {
      document.getElementById('loadingScreen').classList.add('hidden');
      document.getElementById('mainDashboard').classList.add('hidden');
      document.getElementById('registerScreen').classList.remove('hidden');

      if (state.lineProfile) {
        document.getElementById('regLineName').innerText = state.lineProfile.displayName || 'พนักงาน';
        if (state.lineProfile.pictureUrl) {
          document.getElementById('regLineAvatar').src = state.lineProfile.pictureUrl;
        }
      }
    }

    async function handleRegister() {
      const empId = document.getElementById('inputEmpId').value.trim();
      const birth = document.getElementById('inputBirthdate').value.trim();
      const btn = document.getElementById('btnRegister');

      if (!empId) {
        showToast('กรุณากรอกรหัสพนักงาน', 'error');
        return;
      }
      if (!birth || birth.length !== 8) {
        showToast('กรุณากรอกวันเดือนปีเกิดตัวเลข 8 หลัก (เช่น 01012535)', 'error');
        return;
      }

      btn.disabled = true;
      btn.innerHTML = '<span class="inline-block animate-spin mr-2">⏳</span> กำลังยืนยันข้อมูล...';

      try {
        const res = await jsonpRequest({
          action: 'registerEmployee',
          empId: empId,
          birthdate: birth,
          lineUserId: state.lineUserId
        });

        if (res && res.success && res.found) {
          showToast('ยืนยันตัวตนสำเร็จ! ยินดีต้อนรับสู่ระบบ');
          state.currentUser = res.data;
          document.getElementById('registerScreen').classList.add('hidden');
          renderDashboard(res.data);
        } else {
          showToast(res.error || 'ไม่พบข้อมูลที่ตรงกัน กรุณาตรวจสอบรหัสพนักงานและวันเกิด', 'error');
        }
      } catch (err) {
        showToast('เกิดข้อผิดพลาด: ' + err.message, 'error');
      } finally {
        btn.disabled = false;
        btn.innerText = 'ยืนยันข้อมูลและเริ่มใช้งาน';
      }
    }

    // ==========================================
    // Dashboard Rendering
    // ==========================================
    function renderDashboard(user) {
      document.getElementById('mainDashboard').classList.remove('hidden');
      history.replaceState({ view: 'dashboard' }, '', window.location.pathname + window.location.search);

      // Profile details
      document.getElementById('dashEmpName').innerText = user.fullName || 'พนักงาน';
      document.getElementById('dashEmpId').innerText = user.employeeCode || '-';
      document.getElementById('dashDept').innerText = user.department || '-';
      document.getElementById('dashShift').innerText = user.shift && user.shift.includes('คืน') ? '🌙 กะกลางคืน' : '☀️ กะกลางวัน';

      if (state.lineProfile && state.lineProfile.pictureUrl) {
        document.getElementById('dashAvatar').src = state.lineProfile.pictureUrl;
      }
      if (typeof loadMobileTelegramStatus === 'function') {
        loadMobileTelegramStatus();
      }
      try {
        const urlParams = new URLSearchParams(window.location.search);
        if (urlParams.get('openTelegramPair') === '1' && typeof openMobileTelegramModal === 'function') {
          setTimeout(() => openMobileTelegramModal(), 250);
        }
      } catch (e) {}

      // Check Supervisor Section
      if (user.isSupervisor) {
        const roleBadge = document.getElementById('dashRoleBadge');
        if (roleBadge) roleBadge.classList.remove('hidden');
        const secSupervisor = document.getElementById('sectionSupervisor');
        if (secSupervisor) secSupervisor.classList.remove('hidden');
        loadPendingApprovalsCount();
      }

      // Check MNW Department Section (เฉพาะสมาชิกแผนก MNW และ Super Admin เท่านั้น - ปราศจากฮาร์ดโค้ด)
      const userDeptClean = String(user.department || '').trim().toUpperCase().replace(/[^A-Z]/g, '');
      const isMnwMember = userDeptClean === 'MNW' || String(user.department || '').toUpperCase().includes('MAINTENANCE') || user.isMnwMember;
      const isSuperAdmin = user.role === 'SUPER_ADMIN' || user.isSuperAdmin;
      const canViewMnw = isMnwMember || isSuperAdmin;

      if (canViewMnw) {
        const secMnw = document.getElementById('sectionMnwWorkbench');
        if (secMnw) secMnw.classList.remove('hidden');
      }

      // Check PD Department Section (สำหรับสมาชิกฝ่ายผลิต Forging, PD-M หรือผู้ได้รับสิทธิ์ และ Super Admin)
      const userDeptUpper = String(user.department || '').trim().toUpperCase();
      const isPdMember = userDeptUpper.includes('PD') || userDeptUpper.includes('FORG') || userDeptUpper.includes('MACH') || user.isPdMember;
      const canViewPd = isPdMember || user.canAccessPd || user.isPd || (user.allowedModules && user.allowedModules.includes('pd')) || isSuperAdmin;
      if (canViewPd) {
        const secPd = document.getElementById('sectionPdWorkbench');
        if (secPd) secPd.classList.remove('hidden');
      }

      // Check PC Department Section (สำหรับสมาชิกฝ่ายสโตร์/วางแผน PC หรือผู้ได้รับสิทธิ์ และ Super Admin)
      const isPcMember = userDeptUpper.includes('PC') || userDeptUpper.includes('STORE') || userDeptUpper.includes('PLAN') || user.isPcMember;
      const canViewPc = isPcMember || user.canAccessPc || user.isPc || (user.allowedModules && (user.allowedModules.includes('pc') || user.allowedModules.includes('pc_raw_materials'))) || isSuperAdmin;
      if (canViewPc) {
        const secPc = document.getElementById('sectionPcWorkbench');
        if (secPc) secPc.classList.remove('hidden');
      }

      // Pre-fill default dates
      const todayStr = new Date().toISOString().split('T')[0];
      document.getElementById('leaveStartDate').value = todayStr;
      document.getElementById('leaveEndDate').value = todayStr;
      document.getElementById('otDate').value = todayStr;

      // Update Quotas
      if (user.quota) {
        renderQuotas(user.quota);
      }

      // Render Host Visitors & Announcements
      renderHostVisitors(user.pendingVisitors || []);
      renderAnnouncements(user.announcements || []);

      // Handle LIFF deep links (e.g. ?openMinutes=MIN-2026-0001 or ?openMeetingActions=...)
      if (typeof handleInitialDeepLinkRouting_ === 'function') {
        handleInitialDeepLinkRouting_();
      }
    }

    function getLiffDeepLinkParam_(key) {
      try {
        const direct = new URLSearchParams(window.location.search || '');
        if (direct.get(key)) return direct.get(key);
        const liffState = direct.get('liff.state');
        if (liffState) {
          const idx = liffState.indexOf('?');
          const qs = idx >= 0 ? liffState.slice(idx) : ('?' + liffState.replace(/^\//, ''));
          const nested = new URLSearchParams(qs);
          if (nested.get(key)) return nested.get(key);
        }
      } catch (e) {}
      return '';
    }

    function handleInitialDeepLinkRouting_() {
      if (state._deepLinkHandled) return;
      state._deepLinkHandled = true;
      const openMinutes = getLiffDeepLinkParam_('openMinutes');
      const openActions = getLiffDeepLinkParam_('openMeetingActions');
      if (openMinutes) {
        openView('meetingHub', false);
        setTimeout(() => {
          if (typeof openMobileMinutesByNo === 'function') openMobileMinutesByNo(openMinutes);
        }, 180);
      } else if (openActions) {
        openView('meetingHub', false);
        setTimeout(() => {
          if (typeof switchMobileMeetingTab === 'function') switchMobileMeetingTab('ACTIONS');
        }, 180);
      }
    }

    function renderQuotas(quota) {
      if (!quota) return;

      const annualUsed = quota.annualUsedDays !== undefined ? quota.annualUsedDays : 0;
      const annualTotal = quota.annualTotal !== undefined ? quota.annualTotal : 0;
      const annualRemain = quota.annualRemaining !== undefined ? quota.annualRemaining : Math.max(0, annualTotal - annualUsed);
      const sickUsed = quota.sickUsedDays !== undefined ? quota.sickUsedDays : 0;
      const paidUsed = quota.personalPaidUsedDays !== undefined ? quota.personalPaidUsedDays : 0;
      const unpaidUsed = quota.personalUnpaidUsedDays !== undefined ? quota.personalUnpaidUsedDays : 0;

      // Card 1: พักร้อน (แสดงคงเหลือ / สิทธิ์ทั้งหมด)
      const a1 = document.getElementById('quotaAnnualRemain');
      if (a1) a1.innerText = `${annualRemain} วัน`;
      const aSub1 = document.getElementById('quotaAnnualSubtext');
      if (aSub1) aSub1.innerText = `จากสิทธิ์ ${annualTotal} (ใช้ไป ${annualUsed})`;

      // Card 2-4: แสดงเฉพาะสถิติที่ลาไปแล้ว (ไม่แสดงสิทธิ์ทั้งหมด/คงเหลือ)
      const s1 = document.getElementById('quotaSickUsed');
      if (s1) s1.innerText = `${sickUsed} วัน`;

      const p1 = document.getElementById('quotaPaidRemain');
      if (p1) p1.innerText = `${paidUsed} วัน`;
      const pSub1 = document.getElementById('quotaPaidSubtext');
      if (pSub1) pSub1.innerText = 'สะสมที่ลาแล้ว';

      const u1 = document.getElementById('quotaUnpaidUsed');
      if (u1) u1.innerText = `${unpaidUsed} วัน`;
      const uSub1 = document.getElementById('quotaUnpaidSubtext');
      if (uSub1) uSub1.innerText = 'สะสมที่ลาแล้ว';

      // Top Unified Cards
      const a2 = document.getElementById('quotaAnnualRemainUnified');
      if (a2) a2.innerText = `${annualRemain} วัน`;
      const aSub2 = document.getElementById('quotaAnnualSubtextUnified');
      if (aSub2) aSub2.innerText = `จากสิทธิ์ ${annualTotal} (ใช้ไป ${annualUsed})`;

      const s2 = document.getElementById('quotaSickUsedUnified');
      if (s2) s2.innerText = `${sickUsed} วัน`;

      const p2 = document.getElementById('quotaPaidRemainUnified');
      if (p2) p2.innerText = `${paidUsed} วัน`;
      const pSub2 = document.getElementById('quotaPaidSubtextUnified');
      if (pSub2) pSub2.innerText = 'สะสมที่ลาแล้ว';

      const u2 = document.getElementById('quotaUnpaidRemainUnified');
      if (u2) u2.innerText = `${unpaidUsed} วัน`;
      const uSub2 = document.getElementById('quotaUnpaidSubtextUnified');
      if (uSub2) uSub2.innerText = 'สะสมที่ลาแล้ว';
    }

    function renderHostVisitors(visitors) {
      const card = document.getElementById('cardHostVisitors');
      const countEl = document.getElementById('hostVisitorsCount');
      const listEl = document.getElementById('hostVisitorsList');
      if (!card || !countEl || !listEl) return;

      if (!visitors || visitors.length === 0) {
        card.classList.add('hidden');
        countEl.innerText = '0';
        listEl.innerHTML = '';
        return;
      }

      card.classList.remove('hidden');
      countEl.innerText = visitors.length;
      listEl.innerHTML = visitors.map(v => `
        <div id="host-vis-${v.docNo}" class="p-3 bg-white rounded-xl border border-amber-200 shadow-xs text-xs space-y-1.5">
          <div class="flex justify-between items-center">
            <span class="font-bold text-slate-800 text-sm">${v.visitorName}</span>
            <span class="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800">บัตร: ${v.badgeNo || '-'}</span>
          </div>
          <p class="text-slate-600">🏢 ${v.company || 'บุคคลภายนอก'} | 🕒 เข้าเวลา ${v.checkInTime || '-'}</p>
          <p class="text-slate-500 text-[11px]">วัตถุประสงค์: ${v.purpose || '-'}</p>
          <div class="pt-2 border-t border-slate-100 flex justify-end">
            <button type="button" onclick="handleHostAcknowledge('${v.docNo}', '${v.visitorName}')" class="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold text-xs shadow-sm flex items-center space-x-1 transition">
              <span>✅ ยืนยันการเข้าพบ</span>
            </button>
          </div>
        </div>
      `).join('');
    }

    async function handleHostAcknowledge(docNo, visitorName) {
      const remarks = prompt(`ยืนยันการเข้าพบกับคุณ "${visitorName}"\nระบุข้อความหรือหมายเหตุ (ถ้ามี):`, 'พบและสนทนาเรียบร้อย');
      if (remarks === null) return;

      const itemEl = document.getElementById(`host-vis-${docNo}`);
      if (itemEl) {
        itemEl.style.opacity = '0.5';
        itemEl.style.pointerEvents = 'none';
      }

      try {
        const res = await jsonpRequest({
          action: 'acknowledgeVisitor',
          docNo: docNo,
          empId: state.currentUser.employeeCode,
          remarks: remarks
        });

        if (res && res.status === 'success') {
          showToast(res.message || 'ยืนยันการเข้าพบสำเร็จ ป้อมยามสามารถดำเนินการเช็คเอาท์ได้');
          if (itemEl) itemEl.remove();
          const countEl = document.getElementById('hostVisitorsCount');
          if (countEl) {
            let current = parseInt(countEl.innerText, 10) || 1;
            current = Math.max(0, current - 1);
            countEl.innerText = current;
            if (current === 0) {
              document.getElementById('cardHostVisitors').classList.add('hidden');
            }
          }
        } else {
          showToast(res ? res.message : 'เกิดข้อผิดพลาดในการยืนยัน', 'error');
          if (itemEl) {
            itemEl.style.opacity = '1';
            itemEl.style.pointerEvents = 'auto';
          }
        }
      } catch (e) {
        showToast('เชื่อมต่อล้มเหลว: ' + e.message, 'error');
        if (itemEl) {
          itemEl.style.opacity = '1';
          itemEl.style.pointerEvents = 'auto';
        }
      }
    }

    let mobileAnnouncementsCache = [];

    function renderAnnouncements(announcements) {
      const container = document.getElementById('announcementsContainer');
      if (!container) return;

      mobileAnnouncementsCache = Array.isArray(announcements) ? announcements : [];

      if (!announcements || announcements.length === 0) {
        container.innerHTML = `
          <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200 leading-relaxed text-[11px] w-full">
            • ยื่นคำขอลางานล่วงหน้าอย่างน้อย 1 วัน (ยกเว้นกรณีลาป่วยฉุกเฉิน)<br>
            • ระบบคิดช่วงเวลาทีละ 15 นาที เพื่อความถูกต้องในการคำนวณเบี้ยขยันและค่าจ้าง<br>
            • ตรวจสอบผลการอนุมัติได้ที่เมนู <b>"วันลาคงเหลือ"</b> ระบบจะปรับสถานะให้ทันทีเมื่อหัวหน้างานอนุมัติ
          </div>
        `;
        return;
      }

      const isSingle = announcements.length === 1;
      container.innerHTML = announcements.map((a, idx) => {
        const isUrgent = a.priority === 'HIGH' || a.priority === 'URGENT';
        const badgeColor = isUrgent ? 'bg-red-100 text-red-700 border-red-200' : 'bg-emerald-100 text-emerald-800 border-emerald-200';
        const cardWidth = isSingle ? 'w-full' : 'min-w-[85%] max-w-[90%] snap-center';
        return `
          <div onclick="openMobileAnnouncementDetail(${idx})" class="${cardWidth} p-3 bg-white rounded-xl border border-slate-200 hover:border-amber-300 shadow-xs space-y-1.5 cursor-pointer active:scale-98 transition flex-shrink-0">
            <div class="flex items-center justify-between gap-1">
              <span class="font-bold text-slate-800 text-xs truncate max-w-[70%]">${a.title}</span>
              <span class="px-2 py-0.5 rounded text-[10px] font-bold border ${badgeColor} flex-shrink-0">${a.category || 'ทั่วไป'}</span>
            </div>
            <p class="text-slate-600 text-[11px] leading-relaxed line-clamp-2">${a.content}</p>
            <div class="flex items-center justify-between text-[10px] text-slate-400 pt-1 border-t border-slate-100">
              <span class="truncate">ผู้ประกาศ: ${a.author || 'ฝ่ายบริหาร'}</span>
              <span class="text-amber-600 font-semibold flex-shrink-0">อ่านต่อ &raquo;</span>
            </div>
          </div>
        `;
      }).join('');
    }

    function openMobileAnnouncementDetail(idx) {
      const a = mobileAnnouncementsCache[idx];
      if (!a) return;

      const modal = document.getElementById('modalMobileAnnouncement');
      if (!modal) return;

      document.getElementById('mobAnnTitle').innerText = a.title || '';
      document.getElementById('mobAnnCategory').innerText = a.category || 'ทั่วไป';
      document.getElementById('mobAnnAuthor').innerText = a.author || 'ฝ่ายบริหาร';
      const dateDisplay = a.startDate ? (a.endDate ? `${a.startDate} ถึง ${a.endDate}` : `ตั้งแต่ ${a.startDate}`) : (a.timestamp ? String(a.timestamp).slice(0, 10) : '');
      document.getElementById('mobAnnDate').innerText = dateDisplay;
      document.getElementById('mobAnnContent').innerText = a.content || '';

      const prioEl = document.getElementById('mobAnnPriority');
      if (prioEl) {
        if (a.priority === 'URGENT') {
          prioEl.innerText = 'ด่วนมาก';
          prioEl.className = 'px-2 py-0.5 rounded text-[10px] font-bold bg-red-100 text-red-700 border border-red-200 animate-pulse';
          prioEl.classList.remove('hidden');
        } else if (a.priority === 'HIGH') {
          prioEl.innerText = 'สำคัญ';
          prioEl.className = 'px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-200';
          prioEl.classList.remove('hidden');
        } else {
          prioEl.classList.add('hidden');
        }
      }

      const attBox = document.getElementById('mobAnnAttachmentBox');
      const attLink = document.getElementById('mobAnnAttachmentLink');
      const attImgWrapper = document.getElementById('mobAnnImgWrapper');
      const attImg = document.getElementById('mobAnnAttachmentImg');
      const attText = document.getElementById('mobAnnAttachmentText');

      if (attBox && attLink) {
        if (a.attachmentUrl) {
          attBox.classList.remove('hidden');
          attLink.href = a.attachmentUrl;

          const isImg = a.attachmentUrl.match(/\.(jpeg|jpg|gif|png|webp)($|\?)/i) || a.attachmentUrl.includes('export=view') || a.attachmentUrl.includes('drive.google.com') || a.attachmentUrl.startsWith('data:image/');
          if (isImg && attImg && attImgWrapper) {
            let displayUrl = a.attachmentUrl;
            const m = a.attachmentUrl.match(/id=([a-zA-Z0-9_-]+)/) || a.attachmentUrl.match(/\/d\/([a-zA-Z0-9_-]+)/);
            if (m && m[1]) displayUrl = `https://drive.google.com/thumbnail?id=${m[1]}&sz=w800`;
            attImg.src = displayUrl;
            attImgWrapper.classList.remove('hidden');
            if (attText) attText.innerText = '📎 เปิดดูรูปภาพขนาดเต็ม';
          } else {
            if (attImgWrapper) attImgWrapper.classList.add('hidden');
            if (attText) attText.innerText = '📎 เปิดอ่านเอกสารแนบ';
          }
        } else {
          attBox.classList.add('hidden');
          if (attImgWrapper) attImgWrapper.classList.add('hidden');
        }
      }

      modal.classList.remove('hidden');
    }

    function closeMobileAnnouncementModal() {
      const modal = document.getElementById('modalMobileAnnouncement');
      if (modal) modal.classList.add('hidden');
    }

    // ==========================================
    // View Switcher (Hub & Spoke Pattern)
    // ==========================================
    // ==========================================
    // View Switcher (Hub & Spoke Pattern with Popstate History)
    // ==========================================
    function openView(viewName, pushHistory = true) {
      if (typeof stopMobileMeetingLiveMic === 'function') stopMobileMeetingLiveMic();
      if (typeof stopMobileLiveTranslate === 'function') stopMobileLiveTranslate();
      document.getElementById('mainDashboard').classList.add('hidden');
      const allViewIds = [
        'viewLeave', 'viewQuota', 'viewOT', 'viewApprovals',
        'viewPaySlip', 'viewShiftAtt', 'viewSwap', 'viewSafety',
        'viewPersonal', 'viewRoomBooking', 'viewVehicleBooking',
        'viewMnwRequest', 'viewMnwWorkbench', 'viewMnwRoutine', 'viewKaizen',
        'viewBusinessCards', 'viewPartsRequest', 'viewPdRepair', 'viewPdTrial',
        'viewPcCoilReceive', 'viewPcCoilCheck', 'viewSupport', 'viewMeetingHub'
      ];
      allViewIds.forEach(id => {
        const el = document.getElementById(id);
        if (el) el.classList.add('hidden');
      });

      if (viewName === 'leave' || viewName === 'quota') {
        const vl = document.getElementById('viewLeave');
        if (vl) vl.classList.remove('hidden');
        loadLeaveHistory();
      } else if (viewName === 'ot') {
        const vo = document.getElementById('viewOT');
        if (vo) vo.classList.remove('hidden');
        loadOtHistory();
      } else if (viewName === 'approvals') {
        const va = document.getElementById('viewApprovals');
        if (va) va.classList.remove('hidden');
        loadApprovalsList();
      } else if (viewName === 'personal' || viewName === 'shiftAtt') {
        const vp = document.getElementById('viewPersonal');
        if (vp) vp.classList.remove('hidden');
        switchPersonalTab('shiftAtt');
      } else if (viewName === 'payslip') {
        const vp = document.getElementById('viewPersonal');
        if (vp) vp.classList.remove('hidden');
        switchPersonalTab('payslip');
      } else if (viewName === 'advance' || viewName === 'advanceSalary') {
        const vp = document.getElementById('viewPersonal');
        if (vp) vp.classList.remove('hidden');
        switchPersonalTab('advance');
      } else if (viewName === 'roomBooking') {
        const vr = document.getElementById('viewRoomBooking');
        if (vr) vr.classList.remove('hidden');
        const todayStr = new Date().toISOString().split('T')[0];
        const dateInput = document.getElementById('roomBookingDate');
        if (dateInput && !dateInput.value) dateInput.value = todayStr;
        loadMobileMeetingRooms();
      } else if (viewName === 'vehicleBooking') {
        const vv = document.getElementById('viewVehicleBooking');
        if (vv) vv.classList.remove('hidden');
        const now = new Date();
        const startStr = now.toISOString().slice(0, 16);
        const end = new Date(now.getTime() + 2 * 60 * 60 * 1000);
        const endStr = end.toISOString().slice(0, 16);
        const sInput = document.getElementById('vehStartDateTime');
        if (sInput && !sInput.value) sInput.value = startStr;
        const eInput = document.getElementById('vehEndDateTime');
        if (eInput && !eInput.value) eInput.value = endStr;
        loadMobileVehicles();
      } else if (viewName === 'mnwRequest') {
        const vm = document.getElementById('viewMnwRequest');
        if (vm) vm.classList.remove('hidden');
      } else if (viewName === 'mnwWorkbench') {
        const vw = document.getElementById('viewMnwWorkbench');
        if (vw) vw.classList.remove('hidden');
        loadMobileMnwOrders();
      } else if (viewName === 'swap') {
        const vs = document.getElementById('viewSwap');
        if (vs) vs.classList.remove('hidden');
        loadShiftSwaps();
      } else if (viewName === 'safety') {
        const vsaf = document.getElementById('viewSafety');
        if (vsaf) vsaf.classList.remove('hidden');
        initSafetyForm();
      } else if (viewName === 'kaizen') {
        const vkz = document.getElementById('viewKaizen');
        if (vkz) vkz.classList.remove('hidden');
        initMobileKaizenForm();
        loadMobileKaizenHistory();
      } else if (viewName === 'mnwRoutine') {
        const vr = document.getElementById('viewMnwRoutine');
        if (vr) vr.classList.remove('hidden');
        loadMobileMnwRoutine();
      } else if (viewName === 'businessCards') {
        const vbc = document.getElementById('viewBusinessCards');
        if (vbc) vbc.classList.remove('hidden');
        loadMobileBusinessCards();
      } else if (viewName === 'partsRequest') {
        const vp = document.getElementById('viewPartsRequest');
        if (vp) vp.classList.remove('hidden');
        initMobilePartsRequest();
      } else if (viewName === 'pdRepair') {
        const vpd = document.getElementById('viewPdRepair');
        if (vpd) vpd.classList.remove('hidden');
        loadMobilePdRepairView();
      } else if (viewName === 'pdTrial') {
        const vpt = document.getElementById('viewPdTrial');
        if (vpt) vpt.classList.remove('hidden');
        if (typeof loadMobilePdTrialView === 'function') loadMobilePdTrialView();
      } else if (viewName === 'pcCoilReceive') {
        const vcr = document.getElementById('viewPcCoilReceive');
        if (vcr) vcr.classList.remove('hidden');
        if (typeof initMobilePcCoilReceive === 'function') initMobilePcCoilReceive();
      } else if (viewName === 'pcCoilCheck') {
        const vcc = document.getElementById('viewPcCoilCheck');
        if (vcc) vcc.classList.remove('hidden');
        if (typeof initMobilePcCoilCheck === 'function') initMobilePcCoilCheck();
      } else if (viewName === 'support') {
        const vsup = document.getElementById('viewSupport');
        if (vsup) vsup.classList.remove('hidden');
        if (typeof initMobileSupportView === 'function') initMobileSupportView();
      } else if (viewName === 'meetingHub') {
        const vmh = document.getElementById('viewMeetingHub');
        if (vmh) vmh.classList.remove('hidden');
        if (typeof initMobileMeetingHubView === 'function') initMobileMeetingHubView();
      }
      state.currentView = viewName;
      window.scrollTo({ top: 0, behavior: 'smooth' });

      if (pushHistory) {
        history.pushState({ view: viewName }, '', '#view=' + viewName);
      }
    }

    function closeCurrentView(syncHistory = true) {
      if (typeof stopMobileMeetingLiveMic === 'function') stopMobileMeetingLiveMic();
      if (typeof stopMobileLiveTranslate === 'function') stopMobileLiveTranslate();
      const allViewIds = [
        'viewLeave', 'viewQuota', 'viewOT', 'viewApprovals',
        'viewPaySlip', 'viewShiftAtt', 'viewSwap', 'viewSafety',
        'viewPersonal', 'viewRoomBooking', 'viewVehicleBooking',
        'viewMnwRequest', 'viewMnwWorkbench', 'viewMnwRoutine', 'viewKaizen',
        'viewBusinessCards', 'viewPartsRequest', 'viewPdRepair', 'viewPdTrial',
        'viewPcCoilReceive', 'viewPcCoilCheck', 'viewSupport', 'viewMeetingHub'
      ];
      allViewIds.forEach(id => {
        const el = document.getElementById(id);
        if (el) el.classList.add('hidden');
      });
      const dash = document.getElementById('mainDashboard');
      if (dash) dash.classList.remove('hidden');
      state.currentView = 'dashboard';
      window.scrollTo({ top: 0, behavior: 'smooth' });

      if (syncHistory) {
        if (window.location.hash) {
          history.back();
        } else {
          history.replaceState({ view: 'dashboard' }, '', window.location.pathname + window.location.search);
        }
      }
    }

    // ==========================================
    // Browser History Popstate Navigation (Mobile Back Button Support)
    // ==========================================
    window.addEventListener('popstate', function(event) {
      if (event.state && event.state.view && event.state.view !== 'dashboard') {
        openView(event.state.view, false);
      } else {
        closeCurrentView(false);
      }
    });

    function switchPersonalTab(tabName) {
      const btnPay = document.getElementById('btnTabPersonalPayslip');
      const btnShift = document.getElementById('btnTabPersonalShiftAtt');
      const btnAdv = document.getElementById('btnTabPersonalAdvance');
      const panelPay = document.getElementById('panelPersonalPayslip');
      const panelShift = document.getElementById('panelPersonalShiftAtt');
      const panelAdv = document.getElementById('panelPersonalAdvance');

      if (btnPay) btnPay.className = 'py-2 rounded-lg text-slate-600 hover:bg-white transition font-medium text-center';
      if (btnShift) btnShift.className = 'py-2 rounded-lg text-slate-600 hover:bg-white transition font-medium text-center';
      if (btnAdv) btnAdv.className = 'py-2 rounded-lg text-slate-600 hover:bg-white transition font-medium text-center';

      if (panelPay) panelPay.classList.add('hidden');
      if (panelShift) panelShift.classList.add('hidden');
      if (panelAdv) panelAdv.classList.add('hidden');

      if (tabName === 'payslip') {
        if (btnPay) btnPay.className = 'py-2 rounded-lg bg-white text-emerald-700 shadow-sm transition font-bold text-center';
        if (panelPay) panelPay.classList.remove('hidden');
        loadPaySlip();
      } else if (tabName === 'advance') {
        if (btnAdv) btnAdv.className = 'py-2 rounded-lg bg-white text-blue-700 shadow-sm transition font-bold text-center';
        if (panelAdv) panelAdv.classList.remove('hidden');
        loadMobileAdvanceSalary();
      } else {
        if (btnShift) btnShift.className = 'py-2 rounded-lg bg-white text-purple-700 shadow-sm transition font-bold text-center';
        if (panelShift) panelShift.classList.remove('hidden');
        loadShiftAndAttendance();
      }
    }

    // ==========================================
    // External Link Shortcut (Supervisor Menu)
    // ==========================================
    function openPlanFollowUpLink() {
      const url = 'https://script.google.com/a/macros/minamida.co.th/s/AKfycbzmlHYqeH96n-ZGBJ4gOCHB_fXvHsGl-e4pIxrbebY7F2MD0DiZsbya2yiP-5q1KNAT/exec';
      if (typeof liff !== 'undefined' && typeof liff.isInClient === 'function' && liff.isInClient() && typeof liff.openWindow === 'function') {
        liff.openWindow({ url: url, external: true });
      } else {
        window.open(url, '_blank', 'noopener,noreferrer');
      }
    }

    // ==========================================
    // Telegram Self-Service Pairing (LINE LIFF)
    // ==========================================
    let mobTgPairingToken = '';
    let mobTgDeepLink = '';

    function getMobCurrentEmpCode_() {
      const u = state.currentUser || state.user || {};
      const fromState = String(u.employeeCode || u.employeeId || u.EmployeeCode || u.EmployeeId || '').trim();
      if (fromState && fromState !== '-') return fromState;
      const domEl = document.getElementById('dashEmpId');
      const fromDom = domEl ? String(domEl.innerText || '').trim() : '';
      return (fromDom && fromDom !== '-') ? fromDom : '';
    }

    async function loadMobileTelegramStatus() {
      const empCode = getMobCurrentEmpCode_();
      if (!empCode) return;
      try {
        const res = await jsonpRequest({ action: 'getTelegramPairingStatus', employeeCode: empCode });
        if (!res || res.status !== 'success' || !res.data) return;
        const d = res.data;
        const lbl = document.getElementById('mobTgBtnLabel');
        const btn = document.getElementById('btnMobTelegramPair');
        if (lbl) lbl.innerText = d.linked ? 'TG เชื่อมต่อแล้ว' : 'เชื่อมต่อ Telegram';
        if (btn) {
          btn.className = d.linked
            ? 'inline-flex items-center gap-1 text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded-md active:scale-95 transition'
            : 'inline-flex items-center gap-1 text-[11px] font-semibold bg-sky-50 text-sky-700 border border-sky-200 px-2 py-0.5 rounded-md active:scale-95 transition';
        }
        const stTxt = document.getElementById('mobTgStatusText');
        const maskEl = document.getElementById('mobTgChatMask');
        const unlinkBtn = document.getElementById('btnMobTgUnlink');
        const manualInp = document.getElementById('mobTgManualChatId');
        if (stTxt) {
          stTxt.innerText = d.linked ? 'เชื่อมต่อแล้ว' : 'ยังไม่ได้เชื่อมต่อ';
          stTxt.className = d.linked ? 'text-emerald-700 font-bold' : 'text-amber-700 font-bold';
        }
        if (maskEl) maskEl.innerText = d.linked ? ('Chat ID: ' + d.chatIdMasked) : '';
        if (unlinkBtn) unlinkBtn.classList.toggle('hidden', !d.linked);
        if (manualInp && d.rawChatId) manualInp.value = d.rawChatId;
      } catch (e) {}
    }

    function openMobileTelegramModal() {
      const modal = document.getElementById('mobTelegramPairingModal');
      if (modal) modal.classList.remove('hidden');
      loadMobileTelegramStatus();
    }

    function closeMobileTelegramModal() {
      const modal = document.getElementById('mobTelegramPairingModal');
      if (modal) modal.classList.add('hidden');
    }

    async function handleMobInitTelegramPairing() {
      const empCode = getMobCurrentEmpCode_();
      if (!empCode) {
        showToast('ไม่พบรหัสพนักงาน กรุณารีเฟรชหน้าจอ', 'error');
        return;
      }
      const btn = document.getElementById('btnMobTgInit');
      const origTxt = btn ? btn.innerText : '';
      if (btn) {
        btn.disabled = true;
        btn.innerText = 'กำลังสร้างลิงก์...';
      }
      try {
        const res = await jsonpRequest({ action: 'initTelegramPairing', employeeCode: empCode });
        if (res && res.status === 'success' && res.data) {
          mobTgPairingToken = res.data.token;
          mobTgDeepLink = res.data.deepLink;
          const openBtn = document.getElementById('btnMobTgOpenBot');
          const tokLbl = document.getElementById('mobTgTokenLbl');
          const confBtn = document.getElementById('btnMobTgConfirm');
          if (tokLbl) tokLbl.innerText = res.data.token;
          if (openBtn) openBtn.classList.remove('hidden');
          if (confBtn) confBtn.classList.remove('hidden');
          showToast('สร้างลิงก์แล้ว กดปุ่ม 2 เพื่อเปิด Telegram', 'success');
        } else {
          showToast((res && res.message) || 'สร้างลิงก์ไม่สำเร็จ', 'error');
        }
      } catch (err) {
        showToast('เกิดข้อผิดพลาด: ' + err.message, 'error');
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.innerText = origTxt || '1. สร้างลิงก์เชื่อมต่อ';
        }
      }
    }

    function openMobTelegramDeepLink() {
      if (!mobTgDeepLink) return;
      if (typeof liff !== 'undefined' && typeof liff.isInClient === 'function' && liff.isInClient() && typeof liff.openWindow === 'function') {
        liff.openWindow({ url: mobTgDeepLink, external: true });
      } else {
        window.open(mobTgDeepLink, '_blank', 'noopener,noreferrer');
      }
    }

    async function handleMobConfirmTelegramPairing() {
      const empCode = getMobCurrentEmpCode_();
      if (!empCode || !mobTgPairingToken) {
        showToast('กรุณากดปุ่ม 1 สร้างลิงก์ก่อน', 'error');
        return;
      }
      const btn = document.getElementById('btnMobTgConfirm');
      const origTxt = btn ? btn.innerText : '';
      if (btn) {
        btn.disabled = true;
        btn.innerText = 'กำลังตรวจสอบ...';
      }
      try {
        const res = await jsonpRequest({
          action: 'confirmTelegramPairing',
          employeeCode: empCode,
          token: mobTgPairingToken
        });
        if (res && res.status === 'success') {
          showToast(res.message || 'เชื่อมต่อ Telegram สำเร็จ!', 'success');
          const openBtn = document.getElementById('btnMobTgOpenBot');
          const confBtn = document.getElementById('btnMobTgConfirm');
          if (openBtn) openBtn.classList.add('hidden');
          if (confBtn) confBtn.classList.add('hidden');
          loadMobileTelegramStatus();
        } else {
          showToast((res && res.message) || 'ยังไม่พบการกด Start กรุณาลองอีกครั้ง', 'error');
        }
      } catch (err) {
        showToast('เกิดข้อผิดพลาด: ' + err.message, 'error');
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.innerText = origTxt || '3. ยืนยันการเชื่อมต่อ';
        }
      }
    }

    async function handleMobUnlinkTelegram() {
      const empCode = getMobCurrentEmpCode_();
      if (!empCode || !confirm('ต้องการยกเลิกการเชื่อมต่อ Telegram หรือไม่?')) return;
      try {
        const res = await jsonpRequest({ action: 'unlinkTelegramAccount', employeeCode: empCode });
        if (res && res.status === 'success') {
          const manualInp = document.getElementById('mobTgManualChatId');
          if (manualInp) manualInp.value = '';
          showToast(res.message, 'success');
          loadMobileTelegramStatus();
        } else {
          showToast((res && res.message) || 'ยกเลิกไม่สำเร็จ', 'error');
        }
      } catch (err) {
        showToast('เกิดข้อผิดพลาด: ' + err.message, 'error');
      }
    }

    async function handleMobSaveManualTelegramChatId() {
      const empCode = getMobCurrentEmpCode_();
      const inp = document.getElementById('mobTgManualChatId');
      if (!empCode || !inp) return;
      try {
        const res = await jsonpRequest({
          action: 'saveEmployeeTelegramChatId',
          employeeCode: empCode,
          telegramChatId: inp.value.trim()
        });
        if (res && res.status === 'success') {
          showToast(res.message, 'success');
          loadMobileTelegramStatus();
        } else {
          showToast((res && res.message) || 'บันทึกไม่สำเร็จ', 'error');
        }
      } catch (err) {
        showToast('เกิดข้อผิดพลาด: ' + err.message, 'error');
      }
    }

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', function() {
        if (!document.hidden) {
          const modal = document.getElementById('mobTelegramPairingModal');
          if (modal && !modal.classList.contains('hidden')) {
            loadMobileTelegramStatus();
          }
        }
      });
    }

