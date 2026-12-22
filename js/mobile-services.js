// ============================================================================
// MINAMIDA MOBILE LIFF — GENERAL SERVICES (Meeting Rooms, Vehicles, Business Cards AI)
// Updated v3.10.18: Fix RequireApproval string bug, Unavailable Guard, Driver Option A,
// Live Conflict Preview, POST Submit, Self-Cancel, HR/Driver Status Badges
// ============================================================================
    function isMobileServiceResourceAvailable_(statusStr) {
      const raw = String(statusStr === undefined || statusStr === null ? 'พร้อมใช้งาน' : statusStr).trim();
      if (!raw) return true;
      if (/ซ่อม|ปรับปรุง|งด|ปิด/.test(raw)) return false;
      const up = raw.toUpperCase();
      return !['INACTIVE', 'MAINTENANCE', 'UNAVAILABLE', 'CLOSED', 'DISABLED'].includes(up);
    }

    function parseMobileThaiDateMs_(raw) {
      if (!raw) return NaN;
      const s = String(raw).trim();
      const m = s.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(?::(\d{2}))?$/);
      if (m) return new Date(`${m[1]}T${m[2]}:${m[3] || '00'}+07:00`).getTime();
      return new Date(s).getTime();
    }

    // ==========================================
    // Meeting Room Module Logic (Supervisor Only)
    // ==========================================
    let cachedMeetingRooms = [];
    let cachedRoomBookings = [];
    async function loadMobileMeetingRooms() {
      const container = document.getElementById('mobileRoomList');
      if (!container) return;
      container.innerHTML = '<div class="col-span-2 text-center text-xs text-slate-400 py-3">กำลังโหลดห้องประชุม...</div>';
      try {
        const res = await jsonpRequest({ action: 'getMobileMeetingRooms' });
        const rooms = (res && res.data) ? res.data : [];
        cachedMeetingRooms = rooms;
        if (rooms.length === 0) {
          container.innerHTML = '<div class="col-span-2 text-center text-xs text-slate-400 py-3">ไม่พบข้อมูลห้องประชุม</div>';
          return;
        }
        const firstAvail = rooms.find(r => isMobileServiceResourceAvailable_(r.Status));
        const defaultId = firstAvail ? firstAvail.RoomId : '';
        document.getElementById('selectedRoomId').value = defaultId;

        container.innerHTML = rooms.map(r => {
          const isAvail = isMobileServiceResourceAvailable_(r.Status);
          const isSelected = isAvail && r.RoomId === defaultId;
          const cardCls = !isAvail
            ? 'p-3 rounded-2xl border border-rose-200 bg-slate-100/80 opacity-65 cursor-not-allowed text-left flex flex-col justify-between overflow-hidden'
            : (isSelected
                ? 'cursor-pointer p-3 rounded-2xl border border-indigo-500 bg-indigo-50/70 ring-2 ring-indigo-200 shadow-sm text-left transition flex flex-col justify-between overflow-hidden'
                : 'cursor-pointer p-3 rounded-2xl border border-slate-200 bg-white hover:border-slate-300 text-left transition flex flex-col justify-between overflow-hidden');
          return `
            <div id="roomCard_${r.RoomId}" ${isAvail ? `onclick="selectMobileRoom('${r.RoomId}')"` : ''} class="${cardCls}">
              <div>
                ${r.ImageUrl ? `
                  <div class="w-full h-24 mb-2 rounded-xl overflow-hidden bg-slate-100 border border-slate-200/60 ${isAvail ? '' : 'grayscale'}">
                    <img src="${r.ImageUrl}" alt="${r.RoomName || ''}" class="w-full h-full ${r.ImageFit === 'contain' ? 'object-contain bg-slate-900' : 'object-cover'} ${r.ImageFocus === 'top' ? 'object-top' : (r.ImageFocus === 'bottom' ? 'object-bottom' : 'object-center')}">
                  </div>
                ` : ''}
                <div class="flex items-center justify-between gap-1">
                  <span class="text-xs font-bold text-slate-800 truncate">${r.RoomName || r.RoomId}</span>
                  <span class="text-[10px] ${isAvail ? 'text-indigo-700 bg-indigo-100' : 'text-rose-700 bg-rose-100'} px-1.5 py-0.5 rounded-md font-bold shrink-0">${isAvail ? `${r.Capacity || '-'} ที่นั่ง` : (r.Status || 'งดใช้')}</span>
                </div>
                <p class="text-[10px] text-slate-500 mt-1 truncate">${r.Floor ? '📍 ' + r.Floor : ''} ${r.Facilities || r.Equipment ? '• ' + (r.Facilities || r.Equipment) : ''}</p>
              </div>
            </div>
          `;
        }).join('');
      } catch (err) {
        container.innerHTML = '<div class="col-span-2 text-center text-xs text-red-500 py-3">โหลดข้อมูลไม่สำเร็จ: ' + err.message + '</div>';
      }
      await loadMobileRoomBookings();
      checkMobileRoomConflictLive();
    }

    function selectMobileRoom(roomId) {
      const target = cachedMeetingRooms.find(r => r.RoomId === roomId);
      if (target && !isMobileServiceResourceAvailable_(target.Status)) {
        showToast(`ห้องประชุมนี้ไม่พร้อมให้บริการ (${target.Status})`, 'error');
        return;
      }
      document.getElementById('selectedRoomId').value = roomId;
      cachedMeetingRooms.forEach(r => {
        const card = document.getElementById(`roomCard_${r.RoomId}`);
        if (!card) return;
        const isAvail = isMobileServiceResourceAvailable_(r.Status);
        if (!isAvail) return;
        if (r.RoomId === roomId) {
          card.className = 'cursor-pointer p-3 rounded-2xl border border-indigo-500 bg-indigo-50/70 ring-2 ring-indigo-200 shadow-sm text-left transition flex flex-col justify-between overflow-hidden';
        } else {
          card.className = 'cursor-pointer p-3 rounded-2xl border border-slate-200 bg-white hover:border-slate-300 text-left transition flex flex-col justify-between overflow-hidden';
        }
      });
      checkMobileRoomConflictLive();
    }

    function checkMobileRoomConflictLive() {
      const alertEl = document.getElementById('mobileRoomConflictAlert');
      if (!alertEl) return;
      const roomId = document.getElementById('selectedRoomId') ? document.getElementById('selectedRoomId').value : '';
      const date = document.getElementById('roomBookingDate') ? document.getElementById('roomBookingDate').value : '';
      const startTime = document.getElementById('roomStartTime') ? document.getElementById('roomStartTime').value : '';
      const endTime = document.getElementById('roomEndTime') ? document.getElementById('roomEndTime').value : '';
      if (!roomId || !date || !startTime || !endTime) {
        alertEl.classList.add('hidden');
        return;
      }
      const sMs = parseMobileThaiDateMs_(`${date} ${startTime}`);
      const eMs = parseMobileThaiDateMs_(`${date} ${endTime}`);
      if (isNaN(sMs) || isNaN(eMs)) {
        alertEl.classList.add('hidden');
        return;
      }
      if (eMs <= sMs) {
        alertEl.innerText = '⚠️ เวลาสิ้นสุดต้องอยู่หลังเวลาเริ่มต้น';
        alertEl.classList.remove('hidden');
        return;
      }
      if (sMs < Date.now() - (15 * 60 * 1000)) {
        alertEl.innerText = '⚠️ ไม่สามารถจองห้องประชุมย้อนหลังได้ กรุณาเลือกเวลาในอนาคต';
        alertEl.classList.remove('hidden');
        return;
      }
      const conflict = (cachedRoomBookings || []).find(b => {
        if (String(b.RoomId || '').toUpperCase() !== String(roomId).toUpperCase()) return false;
        const st = String(b.Status || '').toUpperCase();
        if (st === 'CANCELLED' || st === 'REJECTED') return false;
        const bs = parseMobileThaiDateMs_(b.StartDateTime);
        const be = parseMobileThaiDateMs_(b.EndDateTime);
        return !isNaN(bs) && !isNaN(be) && (sMs < be && eMs > bs);
      });
      if (conflict) {
        alertEl.innerText = `⚠️ เวลาชนกัน! ห้องนี้มีผู้จองแล้ว (${conflict.MeetingTitle || 'ประชุม'} โดย ${conflict.EmployeeName || conflict.EmployeeId} เวลา ${conflict.StartDateTime} - ${conflict.EndDateTime})`;
        alertEl.classList.remove('hidden');
      } else {
        alertEl.classList.add('hidden');
      }
    }

    function toggleMobileHRSection(show) {
      const el = document.getElementById('mobileHRDetails');
      if (el) {
        if (show) el.classList.remove('hidden');
        else el.classList.add('hidden');
      }
    }

    async function submitMobileRoom(e) {
      e.preventDefault();
      const roomId = document.getElementById('selectedRoomId').value;
      const title = document.getElementById('roomMeetingTitle').value.trim();
      const date = document.getElementById('roomBookingDate').value;
      const startTime = document.getElementById('roomStartTime').value;
      const endTime = document.getElementById('roomEndTime').value;
      const count = document.getElementById('roomAttendeeCount').value;
      const notes = document.getElementById('roomNotes').value.trim();
      const btn = document.getElementById('btnSubmitRoom');

      if (!roomId) {
        showToast('กรุณาเลือกห้องประชุม', 'error');
        return;
      }
      if (!title || !date || !startTime || !endTime) {
        showToast('กรุณากรอกข้อมูลการจองให้ครบถ้วน', 'error');
        return;
      }

      const startDateTime = `${date} ${startTime}`;
      const endDateTime = `${date} ${endTime}`;
      const sMs = parseMobileThaiDateMs_(startDateTime);
      const eMs = parseMobileThaiDateMs_(endDateTime);

      if (eMs <= sMs) {
        showToast('เวลาสิ้นสุดต้องอยู่หลังเวลาเริ่มต้น', 'error');
        return;
      }
      if (sMs < Date.now() - (15 * 60 * 1000)) {
        showToast('ไม่สามารถจองห้องประชุมย้อนหลังได้', 'error');
        return;
      }

      const reqHR = document.getElementById('mobileRequireHR') ? document.getElementById('mobileRequireHR').checked : false;
      const hrServices = [];
      if (reqHR) {
        document.querySelectorAll('input[name="mobileHRService"]:checked').forEach(cb => {
          hrServices.push(cb.value);
        });
      }
      const guestCount = reqHR && document.getElementById('mobileHRGuestCount') ? Number(document.getElementById('mobileHRGuestCount').value) || 0 : 0;
      const hrNotes = reqHR && document.getElementById('mobileHRNotes') ? document.getElementById('mobileHRNotes').value.trim() : '';

      btn.disabled = true;
      btn.innerText = 'กำลังตรวจสอบและบันทึกการจอง...';

      try {
        const res = await postApiRequest({
          action: 'submitMobileRoomBooking',
          lineUserId: state.lineUserId || '',
          employeeId: state.currentUser ? state.currentUser.employeeCode : '',
          employeeName: state.currentUser ? state.currentUser.fullName : '',
          department: state.currentUser ? state.currentUser.department : '',
          roomId: roomId,
          meetingTitle: title,
          startDateTime: startDateTime,
          endDateTime: endDateTime,
          attendeeCount: count,
          notes: notes,
          requireHRService: reqHR,
          hrServices: hrServices,
          guestCount: guestCount,
          hrNotes: hrNotes
        });

        if (res && (res.success || res.status === 'success')) {
          showToast(reqHR ? 'จองห้องสำเร็จ และแจ้งประสานงาน HR ผ่าน Telegram เรียบร้อย!' : 'จองห้องประชุมสำเร็จเรียบร้อย!');
          document.getElementById('roomMeetingTitle').value = '';
          document.getElementById('roomNotes').value = '';
          const chkHR = document.getElementById('mobileRequireHR');
          if (chkHR) chkHR.checked = false;
          document.querySelectorAll('input[name="mobileHRService"]').forEach(c => { c.checked = false; });
          toggleMobileHRSection(false);
          await loadMobileRoomBookings();
          checkMobileRoomConflictLive();
        } else {
          showToast((res && (res.error || res.message)) || 'การจองล้มเหลว หรือมีเวลาซ้อนทับ', 'error');
        }
      } catch (err) {
        showToast('เกิดข้อผิดพลาด: ' + err.message, 'error');
      } finally {
        btn.disabled = false;
        btn.innerText = 'ยืนยันการจองห้องประชุม';
      }
    }

    async function cancelMobileRoomBookingUI(bookingNo) {
      if (!confirm(`ต้องการยกเลิกการจองห้องประชุม ${bookingNo} ใช่หรือไม่?`)) return;
      try {
        const res = await postApiRequest({
          action: 'cancelMobileRoomBooking',
          bookingNo: bookingNo,
          lineUserId: state.lineUserId || '',
          employeeId: state.currentUser ? state.currentUser.employeeCode : ''
        });
        if (res && (res.success || res.status === 'success')) {
          showToast(res.message || 'ยกเลิกการจองห้องประชุมเรียบร้อยแล้ว');
          await loadMobileRoomBookings();
          checkMobileRoomConflictLive();
        } else {
          showToast((res && (res.error || res.message)) || 'ไม่สามารถยกเลิกการจองได้', 'error');
        }
      } catch (err) {
        showToast('เกิดข้อผิดพลาด: ' + err.message, 'error');
      }
    }

    async function loadMobileRoomBookings() {
      const container = document.getElementById('mobileRoomBookingsList');
      if (!container) return;
      try {
        const res = await jsonpRequest({ action: 'getMobileRoomBookings' });
        const list = (res && res.data) ? res.data : [];
        cachedRoomBookings = list;
        if (list.length === 0) {
          container.innerHTML = '<p class="text-slate-400 text-center py-2 text-xs">ยังไม่มีรายการจองห้องประชุม</p>';
          return;
        }
        const myCode = state.currentUser ? String(state.currentUser.employeeCode || '').trim().toUpperCase() : '';
        const nowMs = Date.now();
        container.innerHTML = list.slice(0, 8).map(b => {
          const st = String(b.Status || 'CONFIRMED').toUpperCase();
          const badgeClass = (st === 'APPROVED' || st === 'CONFIRMED')
            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
            : (st === 'CANCELLED' || st === 'REJECTED'
                ? 'bg-slate-100 text-slate-500 border-slate-200'
                : 'bg-amber-50 text-amber-700 border-amber-200');
          const hasHR = String(b.RequireHRService || '').toUpperCase() === 'TRUE' || b.RequireHRService === true;
          const hrSt = String(b.HRStatus || 'PENDING').toUpperCase();
          const rmObj = cachedMeetingRooms.find(r => String(r.RoomId).toUpperCase() === String(b.RoomId || '').toUpperCase());
          const roomDisplay = b.RoomName || (rmObj ? rmObj.RoomName : b.RoomId);
          const isMine = myCode && myCode === String(b.EmployeeId || '').trim().toUpperCase();
          const endMs = parseMobileThaiDateMs_(b.EndDateTime || b.StartDateTime);
          const canCancel = isMine && st !== 'CANCELLED' && st !== 'REJECTED' && (isNaN(endMs) || endMs >= nowMs);

          return `
            <div class="p-2.5 rounded-xl border ${isMine ? 'border-indigo-200 bg-indigo-50/30' : 'border-slate-200 bg-white'} space-y-1">
              <div class="flex items-center justify-between gap-2">
                <span class="font-bold text-slate-800 text-xs truncate">${b.MeetingTitle || 'การประชุม'}</span>
                <span class="text-[10px] px-2 py-0.5 rounded-full border ${badgeClass} font-semibold shrink-0">${st === 'CONFIRMED' ? 'ยืนยันแล้ว' : (st === 'CANCELLED' ? 'ยกเลิกแล้ว' : st)}</span>
              </div>
              <p class="text-[11px] text-slate-600">ห้อง: <b class="text-slate-700">${roomDisplay}</b> | ผู้จอง: ${b.EmployeeName || b.EmployeeId}</p>
              <div class="flex items-center justify-between gap-2">
                <p class="text-[10px] text-slate-400">🕒 ${b.StartDateTime ? String(b.StartDateTime).replace('T', ' ') : '-'} ถึง ${b.EndDateTime ? String(b.EndDateTime).replace('T', ' ') : '-'}</p>
                ${canCancel ? `<button type="button" onclick="cancelMobileRoomBookingUI('${b.BookingNo}')" class="px-2 py-1 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold active:scale-95 transition shrink-0">ยกเลิกคิวนี้</button>` : ''}
              </div>
              ${hasHR ? `
                <div class="pt-0.5 flex flex-wrap gap-1">
                  <span class="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200 font-semibold">
                    🤝 HR: ${b.HRServices || 'รับรองแขก'} ${b.GuestCount ? `(${b.GuestCount} ท่าน)` : ''}
                  </span>
                  <span class="inline-flex items-center text-[10px] px-2 py-0.5 rounded-md font-bold ${hrSt === 'PREPARED' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-slate-100 text-slate-600 border border-slate-200'}">
                    ${hrSt === 'PREPARED' ? '✅ HR พร้อมแล้ว' : '⏳ รอ HR'}
                  </span>
                  ${b.DriverAckBy ? `<span class="inline-flex items-center text-[10px] px-2 py-0.5 rounded-md bg-sky-50 text-sky-700 border border-sky-200 font-bold">🚐 คนขับรับคิวแล้ว</span>` : ''}
                </div>
              ` : ''}
            </div>
          `;
        }).join('');
      } catch (err) {
        container.innerHTML = '<p class="text-slate-400 text-center py-2 text-xs">โหลดรายการจองไม่สำเร็จ</p>';
      }
    }

    // ==========================================
    // Vehicle Booking Module Logic (Supervisor Only)
    // ==========================================
    let cachedVehicles = [];
    let cachedVehicleBookings = [];
    async function loadMobileVehicles() {
      const container = document.getElementById('mobileVehicleList');
      if (!container) return;
      container.innerHTML = '<div class="col-span-2 text-center text-xs text-slate-400 py-3">กำลังโหลดข้อมูลรถ...</div>';
      try {
        const res = await jsonpRequest({ action: 'getMobileVehicles' });
        const vehicles = (res && res.data) ? res.data : [];
        cachedVehicles = vehicles;
        if (vehicles.length === 0) {
          container.innerHTML = '<div class="col-span-2 text-center text-xs text-slate-400 py-3">ไม่พบข้อมูลรถยนต์</div>';
          return;
        }
        const firstAvail = vehicles.find(v => isMobileServiceResourceAvailable_(v.Status));
        const defaultId = firstAvail ? firstAvail.VehicleId : '';
        document.getElementById('selectedVehicleId').value = defaultId;

        container.innerHTML = vehicles.map(v => {
          const isAvail = isMobileServiceResourceAvailable_(v.Status);
          const isSelected = isAvail && v.VehicleId === defaultId;
          const isExec = String(v.RequireApproval || '').trim().toUpperCase() === 'TRUE';
          const cardCls = !isAvail
            ? 'p-3 rounded-2xl border border-rose-200 bg-slate-100/80 opacity-65 cursor-not-allowed text-left flex flex-col justify-between overflow-hidden'
            : (isSelected
                ? 'cursor-pointer p-3 rounded-2xl border border-sky-500 bg-sky-50/70 ring-2 ring-sky-200 shadow-sm text-left transition flex flex-col justify-between overflow-hidden'
                : 'cursor-pointer p-3 rounded-2xl border border-slate-200 bg-white hover:border-slate-300 text-left transition flex flex-col justify-between overflow-hidden');

          return `
            <div id="vehCard_${v.VehicleId}" ${isAvail ? `onclick="selectMobileVehicle('${v.VehicleId}')"` : ''} class="${cardCls}">
              <div>
                ${v.ImageUrl ? `
                  <div class="w-full h-24 mb-2 rounded-xl overflow-hidden bg-slate-100 border border-slate-200/60 ${isAvail ? '' : 'grayscale'}">
                    <img src="${v.ImageUrl}" alt="${v.BrandModel || v.Brand || ''}" class="w-full h-full ${v.ImageFit === 'contain' ? 'object-contain bg-slate-900' : 'object-cover'} ${v.ImageFocus === 'top' ? 'object-top' : (v.ImageFocus === 'bottom' ? 'object-bottom' : 'object-center')}">
                  </div>
                ` : ''}
                <div class="flex items-center justify-between gap-1">
                  <span class="text-xs font-bold text-slate-800 truncate">${v.BrandModel || v.Brand || v.VehicleId}</span>
                  <span class="text-[10px] ${isAvail ? 'text-sky-700 bg-sky-100' : 'text-rose-700 bg-rose-100'} px-1.5 py-0.5 rounded-md font-bold shrink-0">${isAvail ? `${v.SeatCapacity || v.Capacity || 4} ที่นั่ง` : (v.Status || 'งดใช้')}</span>
                </div>
                <div class="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-mono font-bold text-[10px] border border-slate-200">
                  <span>${v.PlateNumber || v.LicensePlate || v.VehicleId}</span>
                </div>
              </div>
              <div class="mt-1 text-[10px] text-slate-400 flex items-center justify-between">
                <span class="truncate">${v.Type || v.Model || 'รถส่วนกลาง'}</span>
                ${!isAvail
                  ? '<span class="text-[9px] font-bold text-rose-600 bg-rose-50 px-1 rounded shrink-0">🔧 งดใช้</span>'
                  : (isExec ? '<span class="text-[9px] font-bold text-amber-600 bg-amber-50 px-1 rounded shrink-0">🇯🇵 รออนุมัติ</span>' : '<span class="text-[9px] font-bold text-emerald-600 shrink-0">อนุมัติทันที</span>')}
              </div>
            </div>
          `;
        }).join('');
      } catch (err) {
        container.innerHTML = '<div class="col-span-2 text-center text-xs text-red-500 py-3">โหลดข้อมูลไม่สำเร็จ: ' + err.message + '</div>';
      }
      await loadMobileVehicleBookings();
      checkMobileVehicleConflictLive();
    }

    function selectMobileVehicle(vehId) {
      const target = cachedVehicles.find(v => v.VehicleId === vehId);
      if (target && !isMobileServiceResourceAvailable_(target.Status)) {
        showToast(`รถยนต์คันนี้ไม่พร้อมให้บริการ (${target.Status})`, 'error');
        return;
      }
      document.getElementById('selectedVehicleId').value = vehId;
      cachedVehicles.forEach(v => {
        const card = document.getElementById(`vehCard_${v.VehicleId}`);
        if (!card) return;
        if (!isMobileServiceResourceAvailable_(v.Status)) return;
        if (v.VehicleId === vehId) {
          card.className = 'cursor-pointer p-3 rounded-2xl border border-sky-500 bg-sky-50/70 ring-2 ring-sky-200 shadow-sm text-left transition flex flex-col justify-between overflow-hidden';
        } else {
          card.className = 'cursor-pointer p-3 rounded-2xl border border-slate-200 bg-white hover:border-slate-300 text-left transition flex flex-col justify-between overflow-hidden';
        }
      });
      checkMobileVehicleConflictLive();
    }

    function onMobileVehDriverModeChange(mode) {
      const hint = document.getElementById('mobileVehDriverHint');
      const lbl = document.getElementById('mobileVehDriverLabel');
      const inp = document.getElementById('vehDriverName');
      if (mode === 'COMPANY_DRIVER') {
        if (hint) hint.classList.remove('hidden');
        if (lbl) lbl.innerText = 'จุดรับ-ส่ง / หมายเหตุคนขับ';
        if (inp) inp.placeholder = 'เช่น รับหน้าอาคาร 08:30';
      } else {
        if (hint) hint.classList.add('hidden');
        if (lbl) lbl.innerText = 'ชื่อพนักงานขับรถ / ผู้ขับ';
        if (inp) inp.placeholder = 'ขับเอง หรือระบุผู้ขับ';
      }
    }

    function checkMobileVehicleConflictLive() {
      const alertEl = document.getElementById('mobileVehicleConflictAlert');
      if (!alertEl) return;
      const vehId = document.getElementById('selectedVehicleId') ? document.getElementById('selectedVehicleId').value : '';
      const startDateTime = document.getElementById('vehStartDateTime') ? document.getElementById('vehStartDateTime').value : '';
      const endDateTime = document.getElementById('vehEndDateTime') ? document.getElementById('vehEndDateTime').value : '';
      if (!vehId || !startDateTime || !endDateTime) {
        alertEl.classList.add('hidden');
        return;
      }
      const sMs = parseMobileThaiDateMs_(startDateTime.replace('T', ' '));
      const eMs = parseMobileThaiDateMs_(endDateTime.replace('T', ' '));
      if (isNaN(sMs) || isNaN(eMs)) {
        alertEl.classList.add('hidden');
        return;
      }
      if (eMs <= sMs) {
        alertEl.innerText = '⚠️ วันเวลาสิ้นสุดต้องอยู่หลังวันเวลาเริ่มต้น';
        alertEl.classList.remove('hidden');
        return;
      }
      if (sMs < Date.now() - (15 * 60 * 1000)) {
        alertEl.innerText = '⚠️ ไม่สามารถจองรถย้อนหลังได้ กรุณาเลือกวันเวลาในอนาคต';
        alertEl.classList.remove('hidden');
        return;
      }
      const conflict = (cachedVehicleBookings || []).find(b => {
        if (String(b.VehicleId || '').toUpperCase() !== String(vehId).toUpperCase()) return false;
        const st = String(b.Status || '').toUpperCase();
        if (st === 'CANCELLED' || st === 'REJECTED') return false;
        const bs = parseMobileThaiDateMs_(b.StartDateTime);
        const be = parseMobileThaiDateMs_(b.EndDateTime);
        return !isNaN(bs) && !isNaN(be) && (sMs < be && eMs > bs);
      });
      if (conflict) {
        alertEl.innerText = `⚠️ เวลาชนกัน! รถคันนี้ติดคิวแล้วโดย ${conflict.EmployeeName || conflict.EmployeeId} (${conflict.Destination || '-'}) ช่วง ${conflict.StartDateTime} - ${conflict.EndDateTime}`;
        alertEl.classList.remove('hidden');
      } else {
        alertEl.classList.add('hidden');
      }
    }

    async function submitMobileVehicle(e) {
      e.preventDefault();
      const vehId = document.getElementById('selectedVehicleId').value;
      const dest = document.getElementById('vehDestination').value.trim();
      const purpose = document.getElementById('vehPurpose').value.trim();
      const startDateTime = document.getElementById('vehStartDateTime').value;
      const endDateTime = document.getElementById('vehEndDateTime').value;
      const passengers = document.getElementById('vehPassengers').value;
      const driver = document.getElementById('vehDriverName').value.trim();
      const pickedMode = document.querySelector('input[name="mobileVehDriverMode"]:checked');
      const driverMode = pickedMode ? pickedMode.value : 'SELF';
      const btn = document.getElementById('btnSubmitVehicle');

      if (!vehId) {
        showToast('กรุณาเลือกรถยนต์', 'error');
        return;
      }
      if (!dest || !purpose || !startDateTime || !endDateTime) {
        showToast('กรุณากรอกข้อมูลการจองรถให้ครบถ้วน', 'error');
        return;
      }

      const startFmt = startDateTime.replace('T', ' ');
      const endFmt = endDateTime.replace('T', ' ');
      const sMs = parseMobileThaiDateMs_(startFmt);
      const eMs = parseMobileThaiDateMs_(endFmt);

      if (eMs <= sMs) {
        showToast('วันเวลาสิ้นสุดต้องอยู่หลังวันเวลาเริ่มต้น', 'error');
        return;
      }
      if (sMs < Date.now() - (15 * 60 * 1000)) {
        showToast('ไม่สามารถจองรถย้อนหลังได้', 'error');
        return;
      }

      btn.disabled = true;
      btn.innerText = 'กำลังตรวจสอบและส่งคำขอ...';

      try {
        const res = await postApiRequest({
          action: 'submitMobileVehicleBooking',
          lineUserId: state.lineUserId || '',
          employeeId: state.currentUser ? state.currentUser.employeeCode : '',
          employeeName: state.currentUser ? state.currentUser.fullName : '',
          department: state.currentUser ? state.currentUser.department : '',
          vehicleId: vehId,
          destination: dest,
          purpose: purpose,
          startDateTime: startFmt,
          endDateTime: endFmt,
          passengerCount: passengers,
          driverMode: driverMode,
          driverName: driverMode === 'COMPANY_DRIVER' ? (driver || 'ต้องการพนักงานขับรถของบริษัท') : (driver || 'ขับเอง')
        });

        if (res && (res.success || res.status === 'success')) {
          showToast(res.message || 'ยื่นคำขอจองรถยนต์สำเร็จ!');
          document.getElementById('vehDestination').value = '';
          document.getElementById('vehPurpose').value = '';
          document.getElementById('vehDriverName').value = '';
          const selfRad = document.querySelector('input[name="mobileVehDriverMode"][value="SELF"]');
          if (selfRad) selfRad.checked = true;
          onMobileVehDriverModeChange('SELF');
          await loadMobileVehicleBookings();
          checkMobileVehicleConflictLive();
        } else {
          showToast((res && (res.error || res.message)) || 'การจองรถล้มเหลว หรือมีเวลาซ้อนทับ', 'error');
        }
      } catch (err) {
        showToast('เกิดข้อผิดพลาด: ' + err.message, 'error');
      } finally {
        btn.disabled = false;
        btn.innerText = 'ยื่นคำขอจองรถยนต์';
      }
    }

    async function cancelMobileVehicleBookingUI(bookingNo) {
      if (!confirm(`ต้องการยกเลิกการจองรถ ${bookingNo} ใช่หรือไม่?`)) return;
      try {
        const res = await postApiRequest({
          action: 'cancelMobileVehicleBooking',
          bookingNo: bookingNo,
          lineUserId: state.lineUserId || '',
          employeeId: state.currentUser ? state.currentUser.employeeCode : ''
        });
        if (res && (res.success || res.status === 'success')) {
          showToast(res.message || 'ยกเลิกการจองรถเรียบร้อยแล้ว');
          await loadMobileVehicleBookings();
          checkMobileVehicleConflictLive();
        } else {
          showToast((res && (res.error || res.message)) || 'ไม่สามารถยกเลิกการจองรถได้', 'error');
        }
      } catch (err) {
        showToast('เกิดข้อผิดพลาด: ' + err.message, 'error');
      }
    }

    async function loadMobileVehicleBookings() {
      const container = document.getElementById('mobileVehicleBookingsList');
      if (!container) return;
      try {
        const res = await jsonpRequest({ action: 'getMobileVehicleBookings' });
        const list = (res && res.data) ? res.data : [];
        cachedVehicleBookings = list;
        if (list.length === 0) {
          container.innerHTML = '<p class="text-slate-400 text-center py-2 text-xs">ยังไม่มีรายการจองรถยนต์</p>';
          return;
        }
        const myCode = state.currentUser ? String(state.currentUser.employeeCode || '').trim().toUpperCase() : '';
        const nowMs = Date.now();
        container.innerHTML = list.slice(0, 8).map(b => {
          const st = String(b.Status || 'PENDING').toUpperCase();
          const badgeClass = (st === 'APPROVED' || st === 'CONFIRMED')
            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
            : (st === 'REJECTED'
                ? 'bg-rose-50 text-rose-700 border-rose-200'
                : (st === 'CANCELLED' ? 'bg-slate-100 text-slate-500 border-slate-200' : 'bg-amber-50 text-amber-700 border-amber-200'));
          const stLabel = st === 'APPROVED' ? 'อนุมัติแล้ว' : (st === 'PENDING_APPROVAL' ? 'รออนุมัติ' : (st === 'CANCELLED' ? 'ยกเลิกแล้ว' : (st === 'REJECTED' ? 'ไม่อนุมัติ' : st)));
          const vehObj = cachedVehicles.find(v => String(v.VehicleId).toUpperCase() === String(b.VehicleId || '').toUpperCase());
          const plate = b.VehicleLicensePlate || (vehObj ? (vehObj.PlateNumber || vehObj.LicensePlate) : '');
          const brand = b.VehicleBrandModel || (vehObj ? (vehObj.BrandModel || vehObj.Brand) : b.VehicleId);
          const vehDisplay = plate ? `${brand} (${plate})` : brand;
          const isMine = myCode && myCode === String(b.EmployeeId || '').trim().toUpperCase();
          const endMs = parseMobileThaiDateMs_(b.EndDateTime || b.StartDateTime);
          const canCancel = isMine && st !== 'CANCELLED' && st !== 'REJECTED' && (isNaN(endMs) || endMs >= nowMs);
          const isCompDrv = String(b.DriverMode || '').toUpperCase() === 'COMPANY_DRIVER' || String(b.DriverName || '').includes('คนขับรถของบริษัท');

          return `
            <div class="p-2.5 rounded-xl border ${isMine ? 'border-sky-200 bg-sky-50/30' : 'border-slate-200 bg-white'} space-y-1">
              <div class="flex items-center justify-between gap-2">
                <span class="font-bold text-slate-800 text-xs truncate">${b.Destination || 'เดินทาง'}</span>
                <span class="text-[10px] px-2 py-0.5 rounded-full border ${badgeClass} font-semibold shrink-0">${stLabel}</span>
              </div>
              <p class="text-[11px] text-slate-600">รถ: <b class="text-slate-700">${vehDisplay}</b> | ผู้จอง: ${b.EmployeeName || b.EmployeeId}</p>
              <div class="flex items-center justify-between gap-2">
                <p class="text-[10px] text-slate-400">🕒 ${b.StartDateTime ? String(b.StartDateTime).replace('T', ' ') : '-'} ถึง ${b.EndDateTime ? String(b.EndDateTime).replace('T', ' ') : '-'}</p>
                ${canCancel ? `<button type="button" onclick="cancelMobileVehicleBookingUI('${b.BookingNo}')" class="px-2 py-1 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold active:scale-95 transition shrink-0">ยกเลิกคิวนี้</button>` : ''}
              </div>
              ${isCompDrv ? `
                <div class="pt-0.5">
                  ${b.DriverAckBy
                    ? `<span class="inline-flex items-center text-[10px] px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold">✅ คนขับรับคิวแล้ว: ${b.DriverAckBy}</span>`
                    : `<span class="inline-flex items-center text-[10px] px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200 font-bold">👨‍✈️ ขอคนขับบริษัท (รอรับคิว)</span>`}
                </div>
              ` : ''}
            </div>
          `;
        }).join('');
      } catch (err) {
        container.innerHTML = '<p class="text-slate-400 text-center py-2 text-xs">โหลดรายการจองไม่สำเร็จ</p>';
      }
    }


    // ==========================================
    // 17. MOBILE BUSINESS CARDS MODULE (คลังนามบัตรส่วนกลาง)
    // ==========================================
    let mobileBusinessCards = [];
    let currentMobileBcTag = '';
    let currentMobileBcQuery = '';
    let currentMobileBcFrontBase64 = '';
    let currentMobileBcBackBase64 = '';
    let currentMobileBcFrontExistingUrl = '';
    let currentMobileBcBackExistingUrl = '';
    let mobileBcFormTags = [];
    let currentEditingMobileBcId = null;
    let detectedMobileBcDuplicate = null;
    let currentMobileBcViewingCard = null;

    /**
     * จัดลำดับและแปลงรูปแบบเบอร์โทรศัพท์ (เน้นเบอร์มือถือเป็นอันดับแรกเพื่อพร้อมโทร)
     */
    function normalizeAndPrioritizePhones(rawPhones) {
      if (!rawPhones) return [];
      let flatList = [];
      if (Array.isArray(rawPhones)) {
        rawPhones.forEach(item => {
          if (typeof item === 'string') {
            flatList.push(...item.split(/[,\n;/]+/));
          } else if (item) {
            flatList.push(String(item));
          }
        });
      } else {
        flatList = String(rawPhones).split(/[,\n;/]+/);
      }
      
      const parsed = [];
      flatList.forEach(p => {
        let s = String(p).trim();
        if (!s) return;
        
        // แปลงรหัสประเทศ +66, 66 เป็น 0
        s = s.replace(/^\+?66[-.\s]*\(?0\)?[-.\s]*/g, '0');
        s = s.replace(/^\+?66[-.\s]*/g, '0');
        
        const digits = s.replace(/\D/g, '');
        
        // เบอร์มือถือ 10 หลัก (06, 08, 09)
        if (digits.length === 10 && (digits.startsWith('06') || digits.startsWith('08') || digits.startsWith('09'))) {
          const formatted = `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
          parsed.push({ original: s, formatted: formatted, digits: digits, isMobile: true, priority: 1 });
        }
        // เบอร์มือถือ 9 หลักที่ไม่มีเลข 0 นำหน้า (เช่น 81xxxxxxx)
        else if (digits.length === 9 && (digits.startsWith('6') || digits.startsWith('8') || digits.startsWith('9'))) {
          const d10 = '0' + digits;
          const formatted = `${d10.slice(0, 3)}-${d10.slice(3, 6)}-${d10.slice(6)}`;
          parsed.push({ original: s, formatted: formatted, digits: d10, isMobile: true, priority: 1 });
        }
        // เบอร์สำนักงาน กทม. (02-xxx-xxxx)
        else if (digits.length === 9 && digits.startsWith('02')) {
          const formatted = `${digits.slice(0, 2)}-${digits.slice(2, 5)}-${digits.slice(5)}`;
          parsed.push({ original: s, formatted: formatted, digits: digits, isMobile: false, priority: 2 });
        }
        // เบอร์สำนักงานต่างจังหวัด (03x, 04x, 05x, 07x)
        else if (digits.length === 9 && digits.startsWith('0')) {
          const formatted = `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
          parsed.push({ original: s, formatted: formatted, digits: digits, isMobile: false, priority: 2 });
        }
        // เบอร์ กทม. ขาดเลข 0 (2-xxx-xxxx)
        else if (digits.length === 8 && digits.startsWith('2')) {
          const d9 = '0' + digits;
          const formatted = `${d9.slice(0, 2)}-${d9.slice(2, 5)}-${d9.slice(5)}`;
          parsed.push({ original: s, formatted: formatted, digits: d9, isMobile: false, priority: 2 });
        }
        // เบอร์อื่นๆ หรือต่างประเทศ (เช่น +81)
        else if (digits.length >= 8) {
          parsed.push({ original: s, formatted: s, digits: digits, isMobile: false, priority: 3 });
        }
      });

      // เรียงลำดับ: มือถือมาก่อน (priority 1), เบอร์สำนักงานตามมา (priority 2), อื่นๆ (priority 3)
      parsed.sort((a, b) => a.priority - b.priority);

      const seen = new Set();
      const results = [];
      for (const item of parsed) {
        const key = item.digits || item.formatted;
        if (!seen.has(key)) {
          seen.add(key);
          results.push(item.formatted);
        }
      }
      return results;
    }

    function cleanDialNumber(phoneStr) {
      if (!phoneStr) return '';
      const s = String(phoneStr).trim();
      if (s.startsWith('+')) {
        return '+' + s.slice(1).replace(/\D/g, '');
      }
      return s.replace(/\D/g, '');
    }

    /**
     * จัดลำดับและคัดกรองอีเมล (แยก comma/space, อีเมลส่วนบุคคลมาก่อน, อีเมลแผนกกลางตามหลัง)
     */
    function normalizeAndPrioritizeEmails(rawEmails) {
      if (!rawEmails) return [];
      let flatList = [];
      if (Array.isArray(rawEmails)) {
        rawEmails.forEach(item => {
          if (typeof item === 'string') {
            item.split(/[,;\s]+/).forEach(s => {
              const clean = s.trim();
              if (clean && clean.includes('@')) flatList.push(clean);
            });
          } else if (item) {
            flatList.push(String(item).trim());
          }
        });
      } else if (typeof rawEmails === 'string') {
        rawEmails.split(/[,;\s]+/).forEach(s => {
          const clean = s.trim();
          if (clean && clean.includes('@')) flatList.push(clean);
        });
      }

      const seen = new Set();
      const deduped = [];
      flatList.forEach(em => {
        const lower = em.toLowerCase();
        if (!seen.has(lower)) {
          seen.add(lower);
          deduped.push(em);
        }
      });

      const deptRegex = /(?:^|[-_.])(sales|info|contact|support|admin|service|office|mail|center|marketing|order|customer)/i;
      deduped.sort((a, b) => {
        const aPrefix = (a.split('@')[0] || '').toLowerCase();
        const bPrefix = (b.split('@')[0] || '').toLowerCase();
        const aIsDept = deptRegex.test(aPrefix);
        const bIsDept = deptRegex.test(bPrefix);
        if (!aIsDept && bIsDept) return -1;
        if (aIsDept && !bIsDept) return 1;
        return 0;
      });

      return deduped;
    }
    window.normalizeAndPrioritizeEmails = normalizeAndPrioritizeEmails;

    async function loadMobileBusinessCards(silent = false) {
      const container = document.getElementById('mobBcListContainer');
      const countEl = document.getElementById('mobBcCount');

      // 1. Instant Cache-First: โหลดข้อมูลจาก LocalStorage ขึ้นมาแสดงทันทีใน 0.05 วินาที
      if (!silent && (!mobileBusinessCards || mobileBusinessCards.length === 0)) {
        try {
          const cachedStr = localStorage.getItem('MINAMIDA_BC_CACHE');
          if (cachedStr) {
            const cachedCards = JSON.parse(cachedStr);
            if (Array.isArray(cachedCards) && cachedCards.length > 0) {
              mobileBusinessCards = cachedCards;
              renderMobileBusinessCards();
            }
          }
        } catch(e) {
          console.warn('Load BC cache warning:', e);
        }
      }

      if (container && (!mobileBusinessCards || mobileBusinessCards.length === 0)) {
        container.innerHTML = '<p class="text-xs text-slate-400 text-center py-8">⏳ กำลังโหลดข้อมูลนามบัตร...</p>';
      }

      const myEmpId = state.currentUser ? (state.currentUser.employeeId || state.currentUser.employeeCode || '') : '';
      try {
        const res = await postApiRequest({
          action: 'getMobileBusinessCards',
          empId: myEmpId,
          query: currentMobileBcQuery,
          tags: currentMobileBcTag ? [currentMobileBcTag] : []
        });

        if (res && res.status === 'success') {
          mobileBusinessCards = Array.isArray(res.cards) ? res.cards : [];
          try {
            if (!currentMobileBcQuery && !currentMobileBcTag) {
              localStorage.setItem('MINAMIDA_BC_CACHE', JSON.stringify(mobileBusinessCards));
            }
          } catch(e) {}
          renderMobileBusinessCards();
        } else {
          if (container && (!mobileBusinessCards || mobileBusinessCards.length === 0)) {
            container.innerHTML = `<p class="text-xs text-rose-500 text-center py-6">${(res && res.message) || 'ไม่สามารถโหลดข้อมูลนามบัตรได้'}</p>`;
          }
        }
      } catch (err) {
        console.error('loadMobileBusinessCards error:', err);
        if (container && (!mobileBusinessCards || mobileBusinessCards.length === 0)) {
          container.innerHTML = '<p class="text-xs text-rose-500 text-center py-6">เกิดข้อผิดพลาดในการเชื่อมต่อเซิร์ฟเวอร์</p>';
        }
      }
    }

    function renderMobileBusinessCards() {
      const container = document.getElementById('mobBcListContainer');
      const countEl = document.getElementById('mobBcCount');
      const activeFilterTextEl = document.getElementById('mobBcActiveFilterText');
      if (!container) return;

      // Filter local cards if needed
      let list = mobileBusinessCards;
      if (currentMobileBcQuery) {
        const tokens = currentMobileBcQuery.toLowerCase().split(/[\s#]+/).filter(Boolean);
        if (tokens.length > 0) {
          list = list.filter(c => {
            const fullText = [
              c.contactName || '',
              c.companyName || '',
              c.position || '',
              c.department || '',
              Array.isArray(c.phones) ? c.phones.join(' ') : (c.phone || ''),
              Array.isArray(c.emails) ? c.emails.join(' ') : (c.email || ''),
              Array.isArray(c.tags) ? c.tags.join(' ') : '',
              c.notes || ''
            ].join(' ').toLowerCase();

            return tokens.every(token => fullText.includes(token));
          });
        }
      }

      if (currentMobileBcTag) {
        const targetTag = currentMobileBcTag.toLowerCase().replace(/^#/, '');
        list = list.filter(c => Array.isArray(c.tags) && c.tags.some(t => String(t).toLowerCase().replace(/^#/, '') === targetTag));
      }

      if (countEl) countEl.innerText = list.length;
      if (activeFilterTextEl) {
        if (currentMobileBcTag) {
          activeFilterTextEl.innerText = `กรอง: #${currentMobileBcTag}`;
        } else if (currentMobileBcQuery) {
          activeFilterTextEl.innerText = `ค้น: "${currentMobileBcQuery}"`;
        } else {
          activeFilterTextEl.innerText = '';
        }
      }

      if (list.length === 0) {
        container.innerHTML = `
          <div class="p-8 text-center bg-white rounded-2xl border border-slate-200 space-y-2">
            <span class="text-3xl">🔍</span>
            <h4 class="font-bold text-slate-700 text-sm">ไม่พบนามบัตร</h4>
            <p class="text-xs text-slate-400">ลองเปลี่ยนคำค้นหา หรือแตะแท็กอื่น</p>
          </div>
        `;
        return;
      }

      let html = '';
      list.forEach(c => {
        const cardId = c.cardId || '';
        const contactName = c.contactName || 'ไม่ระบุชื่อ';
        const compName = c.companyName || '-';
        const position = c.position || c.department || '-';
        const rawPhones = (Array.isArray(c.phones) && c.phones.length > 0) ? c.phones : (c.phone ? [c.phone] : []);
        const sortedPhones = normalizeAndPrioritizePhones(rawPhones);
        const firstPhone = sortedPhones[0] || '';
        const cleanFirstPhone = cleanDialNumber(firstPhone);
        const frontImg = c.imgFrontRef || '';
        const tags = Array.isArray(c.tags) ? c.tags : [];
        const initials = ((contactName !== 'ไม่ระบุชื่อ' ? contactName : compName).trim().slice(0, 2)).toUpperCase();

        let tagChipsHtml = '';
        tags.forEach(t => {
          tagChipsHtml += `<span onclick="event.stopPropagation(); filterMobileBcTag('${t}')" class="px-2 py-0.5 rounded-md text-[10px] font-medium bg-violet-50 text-violet-700 hover:bg-violet-100 cursor-pointer">#${t}</span>`;
        });

        html += `
          <div onclick="openMobileBcDetailModal('${cardId}')" class="p-3.5 bg-white rounded-2xl border border-slate-200 shadow-2xs hover:border-violet-300 transition cursor-pointer space-y-2.5">
            <div class="flex items-start gap-3">
              <!-- Thumbnail or Initials Avatar -->
              ${frontImg ? `
                <div class="w-12 h-12 rounded-xl overflow-hidden bg-slate-100 border border-slate-200 flex-shrink-0 flex items-center justify-center relative">
                  <img src="${frontImg.replace('sz=w1200', 'sz=w200')}" loading="lazy" class="w-full h-full object-cover" onerror="this.onerror=null; this.parentElement.innerHTML='<div class=\\'w-full h-full bg-violet-600 text-white font-bold text-xs flex items-center justify-center\\'>${initials}</div>'">
                  ${c.hasBackImage ? `<span class="absolute bottom-0.5 right-0.5 px-1 py-0.2 bg-black/60 text-[8px] text-white rounded font-bold">2 หน้า</span>` : ''}
                </div>
              ` : `
                <div class="w-12 h-12 rounded-xl bg-gradient-to-br from-violet-500 to-indigo-600 text-white font-bold text-xs flex items-center justify-center flex-shrink-0 shadow-2xs">
                  ${initials}
                </div>
              `}

              <!-- Info -->
              <div class="flex-1 min-w-0">
                <div class="flex items-center justify-between gap-1">
                  <h4 class="font-bold text-slate-800 text-xs truncate leading-tight">${contactName}</h4>
                  <span class="text-[9px] font-mono text-slate-400 flex-shrink-0">${cardId}</span>
                </div>
                <div class="text-[11px] text-slate-500 truncate mt-0.5">${position}</div>
                <div class="text-xs font-semibold text-violet-700 truncate mt-0.5">${compName}</div>
              </div>
            </div>

            <!-- Tags -->
            ${tagChipsHtml ? `<div class="flex flex-wrap gap-1 pt-0.5">${tagChipsHtml}</div>` : ''}

            <!-- Bottom Action Row: Call Button & Detail -->
            <div class="flex items-center justify-between pt-2 border-t border-slate-100 text-xs">
              ${firstPhone ? `
                <a href="tel:${cleanFirstPhone}" onclick="event.stopPropagation()" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-700 font-bold border border-emerald-200 shadow-2xs active:scale-95 transition">
                  <span>📞 โทร ${firstPhone}</span>
                </a>
              ` : `<span class="text-[10px] text-slate-400">ไม่มีเบอร์โทรศัพท์</span>`}

              <div class="flex items-center gap-1.5">
                <button type="button" onclick="event.stopPropagation(); openEditMobileBcModal('${cardId}')" class="inline-flex items-center gap-1 text-[11px] font-bold text-violet-700 hover:text-violet-900 bg-violet-50 hover:bg-violet-100 px-2 py-1 rounded-lg border border-violet-200 shadow-2xs active:scale-95 transition">
                  <span>✏️ แก้ไข</span>
                </button>
                <button type="button" onclick="event.stopPropagation(); openMobileBcDetailModal('${cardId}')" class="inline-flex items-center gap-0.5 text-[11px] font-semibold text-slate-600 hover:text-slate-800 px-1.5 py-1">
                  <span>ดูเต็ม ›</span>
                </button>
              </div>
            </div>
          </div>
        `;
      });

      container.innerHTML = html;
    }

    function handleMobileBcSearch(val) {
      currentMobileBcQuery = (val || '').trim();
      const clearBtn = document.getElementById('mobBcClearSearchBtn');
      if (clearBtn) {
        if (currentMobileBcQuery) clearBtn.classList.remove('hidden');
        else clearBtn.classList.add('hidden');
      }
      renderMobileBusinessCards();
    }

    function clearMobileBcSearch() {
      const input = document.getElementById('mobBcSearchInput');
      if (input) input.value = '';
      handleMobileBcSearch('');
    }

    function filterMobileBcTag(tag) {
      currentMobileBcTag = (tag || '').trim();

      // Update chip styling
      const buttons = document.querySelectorAll('.mob-bc-tag-btn');
      buttons.forEach(btn => {
        btn.className = 'mob-bc-tag-btn px-2.5 py-1 rounded-lg font-medium text-[11px] bg-slate-100 text-slate-600 hover:bg-violet-50 hover:text-violet-700 whitespace-nowrap';
      });

      if (!currentMobileBcTag) {
        const allBtn = document.getElementById('mobBcTag_ALL');
        if (allBtn) allBtn.className = 'mob-bc-tag-btn px-2.5 py-1 rounded-lg font-medium text-[11px] bg-violet-600 text-white shadow-2xs whitespace-nowrap';
      } else {
        buttons.forEach(btn => {
          if (btn.innerText.includes(currentMobileBcTag)) {
            btn.className = 'mob-bc-tag-btn px-2.5 py-1 rounded-lg font-medium text-[11px] bg-violet-600 text-white shadow-2xs whitespace-nowrap';
          }
        });
      }

      renderMobileBusinessCards();
    }

    // Modal: Add Business Card
    function openAddMobileBcModal() {
      const modal = document.getElementById('modalAddMobileBc');
      if (!modal) return;
      currentEditingMobileBcId = null;
      detectedMobileBcDuplicate = null;
      currentMobileBcFrontExistingUrl = '';
      currentMobileBcBackExistingUrl = '';
      const titleEl = document.getElementById('mobAddBcModalTitle');
      if (titleEl) titleEl.innerText = 'เพิ่มนามบัตรใหม่';
      const submitBtn = document.getElementById('mobBcSubmitBtn');
      if (submitBtn) submitBtn.innerHTML = '<span>บันทึกนามบัตร</span>';

      const compareBanner = document.getElementById('mobBcDuplicateCompareBanner');
      if (compareBanner) compareBanner.classList.add('hidden');

      document.getElementById('formAddMobileBc').reset();
      clearMobileBcPhoto('front');
      clearMobileBcPhoto('back');
      mobileBcFormTags = [];
      renderMobileBcFormTags();
      modal.classList.remove('hidden');
    }

    function chooseMobileCardSaveMode(mode) {
      const compareBanner = document.getElementById('mobBcDuplicateCompareBanner');
      const titleEl = document.getElementById('mobAddBcModalTitle');
      const submitBtn = document.getElementById('mobBcSubmitBtn');
      const duplicate = detectedMobileBcDuplicate;

      if (mode === 'new') {
        currentEditingMobileBcId = null;
        if (titleEl) titleEl.innerText = 'เพิ่มนามบัตรใหม่';
        if (submitBtn) submitBtn.innerHTML = '<span>บันทึกนามบัตร</span>';
        if (compareBanner) compareBanner.classList.add('hidden');
        showToast('ตั้งค่าเป็น: บันทึกเป็นผู้ติดต่อใหม่เรียบร้อยแล้ว', 'info');
      } else if (mode === 'update' && duplicate) {
        currentEditingMobileBcId = duplicate.cardId;
        if (titleEl) titleEl.innerHTML = `<span class="text-amber-600 font-bold">⚡ พบนามบัตรเดิม (${duplicate.cardId})</span>`;
        if (submitBtn) submitBtn.innerHTML = `<span>อัปเดตนามบัตรเดิม (${duplicate.cardId})</span>`;

        // Merge existing tags
        const existingTags = Array.isArray(duplicate.tags) ? duplicate.tags : [];
        existingTags.forEach(t => addMobileBcFormTag(t));

        // Merge notes if empty
        if (duplicate.notes) {
          const notesEl = document.getElementById('mobBcFormNotes');
          if (notesEl && !notesEl.value) notesEl.value = duplicate.notes;
        }
        if (compareBanner) compareBanner.classList.add('hidden');
        showToast(`สลับเป็นโหมดอัปเดตนามบัตรเดิม (${duplicate.cardId}) เรียบร้อยแล้ว`, 'info');
      }
    }
    window.chooseMobileCardSaveMode = chooseMobileCardSaveMode;

    function closeAddMobileBcModal() {
      const modal = document.getElementById('modalAddMobileBc');
      if (modal) modal.classList.add('hidden');
      currentEditingMobileBcId = null;
    }

    // Modal: Edit Business Card on Mobile
    function openEditMobileBcModal(cardId) {
      const card = mobileBusinessCards.find(c => c.cardId === cardId);
      if (!card) {
        showToast('ไม่พบนามบัตรที่ต้องการแก้ไข', 'error');
        return;
      }

      const modal = document.getElementById('modalAddMobileBc');
      if (!modal) return;

      currentEditingMobileBcId = card.cardId;
      const titleEl = document.getElementById('mobAddBcModalTitle');
      if (titleEl) titleEl.innerHTML = `<span class="text-violet-700 font-bold">✏️ แก้ไขนามบัตร (${card.cardId})</span>`;
      const submitBtn = document.getElementById('mobBcSubmitBtn');
      if (submitBtn) submitBtn.innerHTML = '<span>บันทึกการแก้ไข</span>';

      document.getElementById('formAddMobileBc').reset();

      // กรอกข้อมูลเดิมลงในฟอร์ม
      const companyInput = document.getElementById('mobBcFormCompanyName');
      if (companyInput) companyInput.value = card.companyName || '';

      const contactInput = document.getElementById('mobBcFormContactName');
      if (contactInput) contactInput.value = card.contactName || '';

      const positionInput = document.getElementById('mobBcFormPosition');
      if (positionInput) positionInput.value = card.position || card.department || '';

      const phoneInput = document.getElementById('mobBcFormPhone');
      if (phoneInput) {
        const rawPhones = Array.isArray(card.phones) ? card.phones : (card.phone ? [card.phone] : []);
        const sorted = normalizeAndPrioritizePhones(rawPhones);
        phoneInput.value = sorted.join(', ');
      }

      const emailInput = document.getElementById('mobBcFormEmail');
      if (emailInput) {
        const rawEmails = Array.isArray(card.emails) ? card.emails : (card.email ? [card.email] : []);
        emailInput.value = rawEmails.join(', ');
      }

      const webInput = document.getElementById('mobBcFormWebsite');
      if (webInput) webInput.value = card.website || card.lineId || '';

      const addressInput = document.getElementById('mobBcFormAddress');
      if (addressInput) addressInput.value = card.address || '';

      const notesInput = document.getElementById('mobBcFormNotes');
      if (notesInput) notesInput.value = card.notes || '';

      // แท็กเดิม
      mobileBcFormTags = Array.isArray(card.tags) ? [...card.tags] : [];
      renderMobileBcFormTags();

      // จัดการรูปภาพเดิม
      currentMobileBcFrontBase64 = '';
      currentMobileBcBackBase64 = '';
      currentMobileBcFrontExistingUrl = card.imgFrontRef || '';
      currentMobileBcBackExistingUrl = card.imgBackRef || '';

      const frontPreviewBox = document.getElementById('mobBcFrontPreviewBox');
      const frontPreviewEl = document.getElementById('mobBcFrontPreview');
      const scanBtn = document.getElementById('mobBtnScanCardFrontOcr');
      if (currentMobileBcFrontExistingUrl) {
        if (frontPreviewEl) frontPreviewEl.src = currentMobileBcFrontExistingUrl;
        if (frontPreviewBox) frontPreviewBox.classList.remove('hidden');
        if (scanBtn) scanBtn.classList.remove('hidden');
      } else {
        if (frontPreviewBox) frontPreviewBox.classList.add('hidden');
        if (scanBtn) scanBtn.classList.add('hidden');
      }

      const backPreviewBox = document.getElementById('mobBcBackPreviewBox');
      const backPreviewEl = document.getElementById('mobBcBackPreview');
      if (currentMobileBcBackExistingUrl) {
        if (backPreviewEl) backPreviewEl.src = currentMobileBcBackExistingUrl;
        if (backPreviewBox) backPreviewBox.classList.remove('hidden');
      } else {
        if (backPreviewBox) backPreviewBox.classList.add('hidden');
      }

      updateMobileCardScanButtonVisibility();
      closeMobileBcDetailModal();
      modal.classList.remove('hidden');
    }

    function openEditMobileBcModalFromDetail() {
      if (currentMobileBcViewingCard && currentMobileBcViewingCard.cardId) {
        openEditMobileBcModal(currentMobileBcViewingCard.cardId);
      }
    }

    function addMobileBcFormTag(rawInput) {
      if (!rawInput) return;
      const str = String(rawInput).trim();
      if (!str) return;

      let tokens = [];
      if (str.includes('#')) {
        tokens = str.split(/[#,\n\r\t]+/).map(t => t.trim()).filter(Boolean);
      } else if (str.includes(',')) {
        tokens = str.split(/[,]+/).map(t => t.trim()).filter(Boolean);
      } else {
        tokens = str.split(/\s+/).map(t => t.trim()).filter(Boolean);
      }

      tokens.forEach(clean => {
        clean = clean.replace(/#/g, '').trim();
        if (clean && !mobileBcFormTags.includes(clean)) {
          mobileBcFormTags.push(clean);
        }
      });
      renderMobileBcFormTags();
    }

    function removeMobileBcFormTag(tag) {
      mobileBcFormTags = mobileBcFormTags.filter(t => t !== tag);
      renderMobileBcFormTags();
    }

    function renderMobileBcFormTags() {
      const container = document.getElementById('mobBcFormTagsBadgeList');
      if (!container) return;
      if (mobileBcFormTags.length === 0) {
        container.innerHTML = '<span class="text-[10px] text-slate-400 italic">ยังไม่มีแฮชแท็ก</span>';
        return;
      }
      let html = '';
      mobileBcFormTags.forEach(t => {
        html += `
          <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-violet-100 text-violet-800">
            #${t}
            <button type="button" onclick="removeMobileBcFormTag('${t}')" class="text-violet-500 hover:text-rose-600 transition ml-0.5">✕</button>
          </span>
        `;
      });
      container.innerHTML = html;
    }

    function updateMobileCardScanButtonVisibility() {
      const hasFront = Boolean(currentMobileBcFrontBase64 || currentMobileBcFrontExistingUrl);
      const hasBack = Boolean(currentMobileBcBackBase64 || currentMobileBcBackExistingUrl);
      const scanBtn = document.getElementById('mobBtnScanCardFrontOcr');
      const btnText = document.getElementById('mobBtnScanCardFrontOcrText');
      if (scanBtn) {
        if (hasFront || hasBack) {
          scanBtn.classList.remove('hidden');
          if (btnText) {
            if (hasFront && hasBack) {
              btnText.innerText = '⚡ สแกนอ่านข้อมูลจากภาพนามบัตรทั้ง 2 ด้าน (หน้า + หลัง)';
            } else {
              btnText.innerText = 'สแกนอ่านข้อมูลจากรูปภาพอัตโนมัติ (AI OCR)';
            }
          }
        } else {
          scanBtn.classList.add('hidden');
        }
      }
    }

    function handleMobileBcPhotoSelect(e, side) {
      const file = e.target.files && e.target.files[0];
      if (!file) return;

      const reader = new FileReader();
      reader.onload = function(evt) {
        const img = new Image();
        img.onload = function() {
          const maxDim = 1024;
          let width = img.width;
          let height = img.height;
          if (width > height && width > maxDim) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else if (height > maxDim) {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);
          const base64 = canvas.toDataURL('image/jpeg', 0.72);

          if (side === 'front') {
            currentMobileBcFrontBase64 = base64;
            const previewEl = document.getElementById('mobBcFrontPreview');
            const previewBox = document.getElementById('mobBcFrontPreviewBox');
            if (previewEl) previewEl.src = base64;
            if (previewBox) previewBox.classList.remove('hidden');
          } else {
            currentMobileBcBackBase64 = base64;
            const previewEl = document.getElementById('mobBcBackPreview');
            const previewBox = document.getElementById('mobBcBackPreviewBox');
            if (previewEl) previewEl.src = base64;
            if (previewBox) previewBox.classList.remove('hidden');
          }
          updateMobileCardScanButtonVisibility();
        };
        img.src = evt.target.result;
      };
      reader.readAsDataURL(file);
    }

    function clearMobileBcPhoto(side) {
      if (side === 'front') {
        currentMobileBcFrontBase64 = '';
        currentMobileBcFrontExistingUrl = '';
        const previewBox = document.getElementById('mobBcFrontPreviewBox');
        if (previewBox) previewBox.classList.add('hidden');
      } else {
        currentMobileBcBackBase64 = '';
        currentMobileBcBackExistingUrl = '';
        const previewBox = document.getElementById('mobBcBackPreviewBox');
        if (previewBox) previewBox.classList.add('hidden');
      }
      updateMobileCardScanButtonVisibility();
    }

    // Dynamic loader for Tesseract.js (Client-side free OCR on Mobile)
    let _mobTesseractLoaderPromise = null;
    function loadMobileTesseractJs() {
      if (window.Tesseract) return Promise.resolve(window.Tesseract);
      if (_mobTesseractLoaderPromise) return _mobTesseractLoaderPromise;

      _mobTesseractLoaderPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
        script.async = true;
        script.onload = () => {
          if (window.Tesseract) resolve(window.Tesseract);
          else reject(new Error('Tesseract script loaded but window.Tesseract not found'));
        };
        script.onerror = () => {
          _mobTesseractLoaderPromise = null;
          reject(new Error('ไม่สามารถโหลดระบบอ่านตัวอักษรได้ กรุณาตรวจสอบสัญญาณอินเทอร์เน็ต'));
        };
        document.head.appendChild(script);
      });
      return _mobTesseractLoaderPromise;
    }

    // Client-side text parser for 3 languages (Thai / English / Japanese)
    function parseMobileBcText(rawText) {
      const text = String(rawText || '').trim();
      if (!text) {
        return { companyName: '', contactName: '', position: '', phones: [], emails: [], lineId: '', website: '', address: '', suggestedTags: [] };
      }

      const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);

      // 1. Phone Numbers (Thai mobile 08x, 09x, 06x, landline 02, 03x, or international +66 / +81)
      const phoneRegex = /(?:\+?66|0)[-.\s]?\d{1,2}[-.\s]?\d{3,4}[-.\s]?\d{3,4}/g;
      const rawPhones = text.match(phoneRegex) || [];
      const phones = [...new Set(rawPhones.map(p => p.trim().replace(/\s+/g, '-')))];

      // 2. Email addresses
      const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/gi;
      const rawEmails = text.match(emailRegex) || [];
      const emails = [...new Set(rawEmails.map(e => e.toLowerCase()))];

      // 3. Website
      const urlRegex = /(?:https?:\/\/|www\.)[^\s,;\"'<>]+/gi;
      const rawWebs = text.match(urlRegex) || [];
      const website = rawWebs.length > 0 ? rawWebs[0] : '';

      // 4. LINE ID
      const lineMatch = text.match(/(?:LINE(?:\s*ID)?|Line)\s*[:]?\s*([@a-zA-Z0-9._-]+)/i);
      const lineId = lineMatch ? lineMatch[1] : '';

      // 5. Position (Thai, English, Japanese)
      const positionKeywords = [
        'Managing Director', 'General Manager', 'Director', 'President', 'Vice President', 'CEO', 'COO', 'CTO',
        'Manager', 'Supervisor', 'Engineer', 'Specialist', 'Consultant', 'Officer', 'Leader',
        'กรรมการผู้จัดการ', 'ผู้จัดการทั่วไป', 'ผู้จัดการฝ่าย', 'ผู้จัดการ', 'หัวหน้างาน', 'หัวหน้าฝ่าย', 'วิศวกร', 'เจ้าหน้าที่',
        '代表取締役社長', '代表取締役', '取締役', '工場長', '支店長', '部長', '次長', '課長', '係長', '主任', 'リーダー', 'マネージャー', '担当'
      ];
      let position = '';
      for (const l of lines) {
        for (const kw of positionKeywords) {
          if (l.toLowerCase().includes(kw.toLowerCase())) {
            position = l;
            break;
          }
        }
        if (position) break;
      }

      // 6. Company Name
      const companyKeywords = ['co., ltd', 'co.,ltd', 'limited', 'inc.', 'corp.', 'บริษัท', 'บจก.', 'หจก.', '株式会社', '有限会社', '合同会社'];
      const companyLines = [];
      for (const l of lines) {
        for (const kw of companyKeywords) {
          if (l.toLowerCase().includes(kw)) {
            companyLines.push(l);
            break;
          }
        }
      }
      const companyName = companyLines.join(' / ');

      // 7. Address
      const addressKeywords = ['estate', 'industrial', 'road', 'rd.', 'นิคม', 'ถนน', 'ถ.', 'ตำบล', 'ต.', 'อำเภอ', 'อ.', 'จังหวัด', 'จ.', 'อาคาร', 'bangpa-in', 'ayutthaya', 'rayong', 'chonburi', 'bangkok', '〒'];
      const addressLines = [];
      for (const l of lines) {
        if (companyLines.includes(l) || l === position || l.includes('@') || phoneRegex.test(l) || urlRegex.test(l)) continue;
        for (const kw of addressKeywords) {
          if (l.toLowerCase().includes(kw)) {
            addressLines.push(l);
            break;
          }
        }
      }
      const address = addressLines.join(' ');

      // 8. Contact Name
      let contactName = '';
      for (const l of lines) {
        if (companyLines.includes(l) || addressLines.includes(l) || l === position) continue;
        if (l.includes('@') || phoneRegex.test(l) || urlRegex.test(l) || /line/i.test(l) || /tel/i.test(l) || /fax/i.test(l)) continue;
        if (l.length >= 3 && l.length <= 40) {
          contactName = l;
          break;
        }
      }

      // 9. Smart Suggested Tags
      const suggestedTags = [];
      if (/japan|ญี่ปุ่น|co\.,\s*ltd|株式会社|有限会社|tokyo|osaka|nagoya/i.test(text)) suggestedTags.push('คู่ค้าญี่ปุ่น');
      if (/mold|die|แม่พิมพ์/i.test(text)) suggestedTags.push('ผู้ผลิตแม่พิมพ์');
      if (/cnc|machining|กลึง|มิลลิ่ง/i.test(text)) suggestedTags.push('งานกลึงCNC');
      if (/plastic|injection|ฉีดพลาสติก/i.test(text)) suggestedTags.push('งานฉีดพลาสติก');
      if (/logistics|transport|ขนส่ง|โลจิสติกส์/i.test(text)) suggestedTags.push('ขนส่งโลจิสติกส์');
      if (/packaging|กล่อง|บรรจุภัณฑ์/i.test(text)) suggestedTags.push('บรรจุภัณฑ์');
      if (/steel|metal|iron|เหล็ก|โลหะ/i.test(text)) suggestedTags.push('เหล็กและโลหะ');
      if (/tooling|cutting|เครื่องมือช่าง/i.test(text)) suggestedTags.push('ทูลลิ่ง');
      if (/chemical|oil|หล่อลื่น|เคมี/i.test(text)) suggestedTags.push('เคมีภัณฑ์');
      if (/bangpa-in|บางปะอิน/i.test(text)) suggestedTags.push('นิคมบางปะอิน');
      if (/amata|อมตะ/i.test(text)) suggestedTags.push('นิคมอมตะ');

      return { companyName, contactName, position, phones, emails, lineId, website, address, suggestedTags };
    }

    // ดึง API Key จาก Central AI Gateway หลังบ้านเป็นอันดับแรก (และซิงค์ลง localStorage เพื่อไม่ให้ติดคีย์เก่าที่หมดอายุ)
    async function getEffectiveMobileGeminiApiKey(forceRefresh, silent) {
      if (!forceRefresh && MobileMeetingState && MobileMeetingState._cachedGeminiKey) {
        return MobileMeetingState._cachedGeminiKey;
      }
      const myEmpId = state.currentUser ? (state.currentUser.employeeId || state.currentUser.employeeCode || '') : '';
      try {
        const res = await postApiRequest({
          action: 'getGeminiApiKey',
          callerEmpId: myEmpId
        });
        if (res && res.status === 'success' && res.apiKey) {
          const serverKey = res.apiKey.trim();
          localStorage.setItem('MINAMIDA_GEMINI_API_KEY', serverKey);
          if (MobileMeetingState) MobileMeetingState._cachedGeminiKey = serverKey;
          return serverKey;
        }
      } catch (e) {
        console.warn('getGeminiApiKey mobile fetch failed:', e);
      }

      if (!forceRefresh) {
        let cachedKey = localStorage.getItem('MINAMIDA_GEMINI_API_KEY');
        if (cachedKey && cachedKey.trim()) {
          const trimmed = cachedKey.trim();
          if (MobileMeetingState) MobileMeetingState._cachedGeminiKey = trimmed;
          return trimmed;
        }
      }

      if (silent) return null;

      const entered = prompt('ระบบทำงานด้วย Gemini AI (ฟรี 100%)\nกรุณาวาง API Key ที่ได้รับจาก Google AI Studio (aistudio.google.com):');
      if (entered && entered.trim()) {
        const key = entered.trim();
        localStorage.setItem('MINAMIDA_GEMINI_API_KEY', key);
        if (MobileMeetingState) MobileMeetingState._cachedGeminiKey = key;
        postApiRequest({
          action: 'saveGeminiApiKey',
          apiKey: key,
          callerEmpId: myEmpId
        }).catch(() => {});
        return key;
      }
      return null;
    }

    // เรียก Gemini REST API ตรงจากเบราว์เซอร์มือถือ (ผ่าน CORS ได้ 100% โดยไม่ต้องขอ Scope Apps Script)
    // รองรับการส่งทั้งรูปหน้าบัตรและหลังบัตรพร้อมกัน (Dual-Side Multimodal Scan)
    async function callMobileGeminiApiDirectly(apiKey, frontImage, backImage) {
      const parts = [];

      function appendImagePart(imgData) {
        if (!imgData || typeof imgData !== 'string') return;
        const clean = imgData.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '').trim();
        if (!clean || clean.startsWith('http')) return;
        const mimeMatch = imgData.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,/);
        const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';
        parts.push({
          inline_data: {
            mime_type: mimeType,
            data: clean
          }
        });
      }

      appendImagePart(frontImage);
      appendImagePart(backImage);

      if (parts.length === 0) {
        throw new Error('ไม่พบข้อมูลรูปภาพสำหรับวิเคราะห์');
      }

      const prompt = `You are an expert OCR and data extraction AI specializing in business cards (Thai, English, Japanese).
Analyze this business card image(s) with high precision (which may contain FRONT side, BACK side, or BOTH):
1. Note that images might be rotated (90 degrees, 180 degrees, sideways, or upside down) or taken at an angle. Mentally rotate and orient each image properly before extracting.
2. SYNTHESIZE ALL PROVIDED SIDES/IMAGES:
   - Personal details (contact name, position/title, personal email) usually appear on the front.
   - Company details, addresses, websites, and especially TELEPHONE & MOBILE NUMBERS often appear on the back or bottom.
   - Extract and merge all details from all provided images into one complete record.
3. Extract all contact and company details strictly into the JSON format specified below.

JSON Format:
{
  "contactName": "string",
  "companyName": "string",
  "position": "string",
  "phones": ["string"],
  "emails": ["string"],
  "website": "string",
  "lineId": "string",
  "address": "string"
}

Strict Rules:
- contactName: The person's personal name only. (CRITICAL: Do NOT put company name or company logo text here).
- companyName: The full legal company name (e.g. Minamida (Thailand) Co., Ltd., Somboon Advance Technology, etc.).
- position: Job title / department (e.g. Assistant General Manager, Sales Manager, etc.).
- phones: CRITICAL PHONE EXTRACTION RULE:
  1. Extract ALL telephone and mobile numbers visible on any side of the card. Look for icons (telephone icon, mobile phone icon) as well as text labels (Tel, Phone, Mobile, Direct, Call, etc.).
  2. PRIORITIZE MOBILE PHONE: If a personal mobile phone (เบอร์มือถือ เช่น 08x, 09x, 06x) is found on the card, place it FIRST in the array.
  3. Include office/company landlines (e.g. 02-xxx-xxxx, 038-xxx-xxxx) as well.
  4. READY-TO-CALL FORMAT: Convert international country codes (+66) to standard ready-to-call local format (e.g. convert '+66 61 267 8524' into '061-267-8524', and '+66 2 080 8202' into '02-080-8202'). For international cards outside Thailand (e.g. Japan +81), keep in '+81-xx-xxx-xxxx'.
  5. CRITICAL: Do NOT include Tax ID / Tax number / เลขประจำตัวผู้เสียภาษี.
- emails: Email address(es).
- website: Company website URL (check both front and back sides).
- lineId: LINE ID if present (e.g. "@company" or "line_id").
- address: Factory, office, or industrial estate address (often found on the back side).
`;

      parts.push({ text: prompt });

      const payload = {
        contents: [
          {
            parts: parts
          }
        ],
        generationConfig: {
          response_mime_type: "application/json",
          max_output_tokens: 800,
          temperature: 0.1
        }
      };

      const models = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.8-flash', 'gemini-2.5-flash', 'gemini-2.5-flash-lite'];
      let lastErr = null;

      for (const model of models) {
        try {
          const endpoint = `https:\x2f\x2fgenerativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey.trim()}`;
          const response = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
          });

          const resJson = await response.json();
          if (response.ok) {
            const rawText = resJson.candidates &&
                            resJson.candidates[0] &&
                            resJson.candidates[0].content &&
                            resJson.candidates[0].content.parts &&
                            resJson.candidates[0].content.parts[0] &&
                            resJson.candidates[0].content.parts[0].text;
            if (rawText) {
              const cleanJson = rawText.replace(/^```json\s*/i, '').replace(/```\s*$/, '').replace(/,\s*([}\]])/g, '$1').trim();
              return JSON.parse(cleanJson);
            }
          } else {
            lastErr = resJson.error && resJson.error.message ? resJson.error.message : `HTTP ${response.status}`;
          }
        } catch (e) {
          lastErr = e.message || e.toString();
        }
      }

      throw new Error(lastErr || 'ไม่สามารถวิเคราะห์ข้อมูลจากภาพได้');
    }

    // ⚡ Instant Photo Auto-Scan using Gemini 2.5 Flash (Mobile LIFF - รองรับทั้งหน้าและหลัง)
    async function triggerMobileCardAutoScan() {
      const frontSrc = currentMobileBcFrontBase64 || currentMobileBcFrontExistingUrl;
      const backSrc = currentMobileBcBackBase64 || currentMobileBcBackExistingUrl;
      if (!frontSrc && !backSrc) {
        showToast('กรุณาถ่ายรูปหรือเลือกรูปนามบัตรก่อนกดสแกน', 'warning');
        return;
      }

      const btn = document.getElementById('mobBtnScanCardFrontOcr');
      const btnText = document.getElementById('mobBtnScanCardFrontOcrText');
      const origHtml = btnText ? btnText.innerHTML : '';

      try {
        if (btn) btn.disabled = true;
        if (btnText) btnText.innerHTML = '⚡ กำลังเชื่อมต่อระบบ AI...';

        const apiKey = await getEffectiveMobileGeminiApiKey();
        if (!apiKey) {
          showToast('กรุณาระบุ Gemini API Key เพื่อเริ่มการสแกน', 'warning');
          return;
        }

        if (btnText) {
          btnText.innerHTML = (frontSrc && backSrc) 
            ? '⚡ Gemini AI กำลังวิเคราะห์รูปภาพนามบัตรทั้ง 2 ด้าน...' 
            : '⚡ Gemini AI กำลังวิเคราะห์รูปภาพนามบัตร...';
        }

        const parsed = await callMobileGeminiApiDirectly(apiKey, frontSrc, backSrc);

        if (parsed) {
          if (parsed.companyName) document.getElementById('mobBcFormCompanyName').value = parsed.companyName;
          if (parsed.contactName) document.getElementById('mobBcFormContactName').value = parsed.contactName;
          if (parsed.position) document.getElementById('mobBcFormPosition').value = parsed.position;
          if (parsed.phones && parsed.phones.length > 0) {
            const sortedPhones = normalizeAndPrioritizePhones(parsed.phones);
            document.getElementById('mobBcFormPhone').value = sortedPhones.join(', ');
          }
          if (parsed.emails && parsed.emails.length > 0) {
            const sortedEmails = normalizeAndPrioritizeEmails(parsed.emails);
            document.getElementById('mobBcFormEmail').value = sortedEmails.join(', ');
          }
          if (parsed.website) {
            document.getElementById('mobBcFormWebsite').value = parsed.website;
          } else if (parsed.lineId) {
            document.getElementById('mobBcFormWebsite').value = 'Line: ' + parsed.lineId;
          }
          if (parsed.address) document.getElementById('mobBcFormAddress').value = parsed.address;

          // หมายเหตุ: ปล่อยเป็นช่องว่างไว้ ไม่ให้ AI ใส่ข้อความ (ผู้ใช้จะใส่เองหากต้องการ)
          // แฮชแท็ก: ไม่ให้ AI ช่วยใส่ (ผู้ใช้จะพิมพ์แฮชแท็กเองตามความเหมาะสม)

          // ตรวจสอบนามบัตรซ้ำทันทีหลัง AI สแกน (Instant Duplicate Check on Mobile)
          if (!mobileBusinessCards || mobileBusinessCards.length === 0) {
            try {
              const myEmpId = state.currentUser ? (state.currentUser.employeeId || state.currentUser.employeeCode || '') : '';
              const fetchRes = await postApiRequest({
                action: 'getMobileBusinessCards',
                empId: myEmpId,
                query: '',
                tags: []
              });
              if (fetchRes && fetchRes.status === 'success' && Array.isArray(fetchRes.cards)) {
                mobileBusinessCards = fetchRes.cards;
              }
            } catch (fetchErr) {
              console.warn('Pre-fetch mobileBusinessCards error:', fetchErr);
            }
          }

          const normName = (parsed.contactName || '').trim().toLowerCase();
          const normComp = (parsed.companyName || '').trim().toLowerCase();
          const rawPhones = Array.isArray(parsed.phones) ? parsed.phones : [];
          const normPhones = rawPhones.map(p => String(p).replace(/\D/g, '')).filter(p => p.length >= 8);
          const rawEmails = Array.isArray(parsed.emails) ? parsed.emails : (parsed.email ? [parsed.email] : []);
          const normEmails = rawEmails.map(e => String(e).trim().toLowerCase()).filter(Boolean);

          const duplicate = (mobileBusinessCards || []).find(c => {
            const cName = (c.contactName || '').trim().toLowerCase();
            const cComp = (c.companyName || '').trim().toLowerCase();

            // กรณีที่ 1: มีการระบุชื่อบุคคลไว้ทั้ง 2 ฝั่ง
            if (normName && cName) {
              if (normName === cName || (normName.length >= 4 && cName.includes(normName)) || (cName.length >= 4 && normName.includes(cName))) {
                if (!normComp || !cComp || normComp === cComp || normComp.includes(cComp) || cComp.includes(normComp)) return true;
              }
              if (normPhones.length > 0) {
                const cPhones = (c.phones || []).map(p => String(p).replace(/\D/g, '')).filter(p => p.length >= 8);
                const matchingDigits = normPhones.filter(np => cPhones.includes(np));
                const hasMobile = matchingDigits.some(d => d.length === 10 && (d.startsWith('06') || d.startsWith('08') || d.startsWith('09')));
                if (hasMobile && (!normComp || !cComp || normComp === cComp)) return true;
              }
              return false;
            }

            // กรณีที่ 2: ใบใดใบหนึ่งไม่ได้ระบุชื่อบุคคล
            if (!normName || !cName) {
              if (normEmails.length > 0) {
                const cEmails = (c.emails || []).map(e => String(e).trim().toLowerCase()).filter(Boolean);
                if (normEmails.some(ne => cEmails.includes(ne))) return true;
              }
              if (normComp && cComp && normComp === cComp && normPhones.length > 0) {
                const cPhones = (c.phones || []).map(p => String(p).replace(/\D/g, '')).filter(p => p.length >= 8);
                if (normPhones.some(np => cPhones.includes(np))) return true;
              }
            }
            return false;
          });

          if (duplicate) {
            detectedMobileBcDuplicate = duplicate;

            // คงสถานะเป็น "บันทึกนามบัตรใหม่" เสมอเป็นค่าเริ่มต้น (ไม่ Auto-switch อัปเดตทับข้อมูลเดิมโดยพลการ)
            currentEditingMobileBcId = null;
            const titleEl = document.getElementById('mobAddBcModalTitle');
            if (titleEl) titleEl.innerText = 'เพิ่มนามบัตรใหม่';
            const submitBtn = document.getElementById('mobBcSubmitBtn');
            if (submitBtn) submitBtn.innerHTML = '<span>บันทึกนามบัตร</span>';

            // แสดงแผงเปรียบเทียบข้อมูลที่สะดุดตา
            const compareBanner = document.getElementById('mobBcDuplicateCompareBanner');
            if (compareBanner) {
              compareBanner.classList.remove('hidden');
              const reasonBadge = document.getElementById('mobBcCompareReasonBadge');
              if (reasonBadge) {
                reasonBadge.innerText = (normName && duplicate.contactName && normName !== duplicate.contactName.trim().toLowerCase()) 
                  ? 'แชร์เบอร์หรืออีเมลร่วมกัน' 
                  : 'ข้อมูลคล้ายกัน';
              }
              const newInfo = document.getElementById('mobBcCompareNewInfo');
              if (newInfo) newInfo.innerText = `${parsed.contactName || '-'} (${parsed.companyName || '-'})`;
              const oldInfo = document.getElementById('mobBcCompareOldInfo');
              if (oldInfo) oldInfo.innerText = `${duplicate.contactName || '-'} (${duplicate.companyName || '-'}) [${duplicate.cardId}]`;
              const btnUpdateText = document.getElementById('mobBtnChooseUpdateText');
              if (btnUpdateText) btnUpdateText.innerText = `🔄 อัปเดตทับข้อมูลเดิม (${duplicate.cardId})`;
            }

            showToast('⚡ AI สแกนเรียบร้อยแล้ว (ตรวจพบข้อมูลใกล้เคียงในระบบ โปรดตรวจสอบแผงเปรียบเทียบ)', 'info');
          } else {
            const compareBanner = document.getElementById('mobBcDuplicateCompareBanner');
            if (compareBanner) compareBanner.classList.add('hidden');
            showToast('⚡ AI Gemini สแกนและกรอกข้อมูลเรียบร้อยแล้ว!', 'success');
          }
        }
      } catch (err) {
        console.error('triggerMobileCardAutoScan error:', err);
        if (String(err.message || '').includes('API_KEY_INVALID') || String(err.message || '').includes('400')) {
          localStorage.removeItem('MINAMIDA_GEMINI_API_KEY');
          showToast('API Key ไม่ถูกต้อง กรุณากดสแกนอีกครั้งเพื่อระบุ Key ใหม่', 'error');
        } else {
          showToast('เกิดข้อผิดพลาดในการสแกนรูปภาพ: ' + (err.message || err), 'error');
        }
      } finally {
        if (btn) btn.disabled = false;
        if (btnText) btnText.innerHTML = origHtml || '⚡ สแกนอ่านข้อมูลด้วย AI (Gemini Flash)';
      }
    }

    async function submitMobileBusinessCard(e) {
      e.preventDefault();
      const submitBtn = document.getElementById('mobBcSubmitBtn');
      const contactName = document.getElementById('mobBcFormContactName').value.trim();
      const companyName = document.getElementById('mobBcFormCompanyName').value.trim();
      const phone = document.getElementById('mobBcFormPhone').value.trim();
      const position = document.getElementById('mobBcFormPosition').value.trim();
      const email = document.getElementById('mobBcFormEmail').value.trim();
      const website = document.getElementById('mobBcFormWebsite').value.trim();
      const address = document.getElementById('mobBcFormAddress').value.trim();
      const notes = document.getElementById('mobBcFormNotes').value.trim();

      if (!contactName || !companyName) {
        showToast('กรุณากรอกชื่อผู้ติดต่อและชื่อบริษัท', 'warning');
        return;
      }

      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.innerHTML = '<span>⏳ กำลังบันทึก...</span>';
      }

      const myEmpId = state.currentUser ? (state.currentUser.employeeId || state.currentUser.employeeCode || '') : '';
      const myEmpName = state.currentUser ? (state.currentUser.name || state.currentUser.fullName || '') : '';

      try {
        const payload = {
          action: 'saveMobileBusinessCard',
          cardId: currentEditingMobileBcId || null,
          callerEmpId: myEmpId,
          createdByName: myEmpName,
          contactName: contactName,
          companyName: companyName,
          position: position,
          phone: phone,
          email: email,
          emails: email ? email.split(/[,;\s]+/).map(s => s.trim()).filter(e => e && e.includes('@')) : [],
          website: website,
          address: address,
          notes: notes,
          tags: mobileBcFormTags,
          frontImageBase64: currentMobileBcFrontBase64,
          backImageBase64: currentMobileBcBackBase64,
          imgFrontRef: currentMobileBcFrontExistingUrl,
          imgBackRef: currentMobileBcBackExistingUrl,
          hasBackImage: Boolean(currentMobileBcBackBase64 || currentMobileBcBackExistingUrl)
        };

        const res = await postApiRequest(payload);
        if (res && res.status === 'duplicate_found') {
          handleMobileBcDuplicateFound(payload, res.existingCard);
          return;
        }

        if (res && res.status === 'success') {
          const isEdit = Boolean(currentEditingMobileBcId);
          showToast(isEdit ? 'อัปเดตข้อมูลนามบัตรเรียบร้อยแล้ว' : 'บันทึกนามบัตรเรียบร้อยแล้ว', 'success');
          closeAddMobileBcModal();

          // อัปเดตในหน่วยความจำทันทีโดยไม่ต้องรอเครือข่าย
          if (res.card && isEdit) {
            const idx = mobileBusinessCards.findIndex(c => c.cardId === payload.cardId);
            if (idx !== -1) {
              mobileBusinessCards[idx] = res.card;
            } else {
              mobileBusinessCards.unshift(res.card);
            }
          } else if (res.card) {
            mobileBusinessCards.unshift(res.card);
          }

          try {
            localStorage.setItem('MINAMIDA_BC_CACHE', JSON.stringify(mobileBusinessCards));
          } catch(e) {}

          renderMobileBusinessCards();
          loadMobileBusinessCards(true);
        } else {
          showToast((res && res.message) ? res.message : 'เกิดข้อผิดพลาดในการบันทึก', 'error');
        }
      } catch (err) {
        console.error('submitMobileBusinessCard error:', err);
        showToast('บันทึกล้มเหลว: ' + err.message, 'error');
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.innerHTML = '<span>บันทึกนามบัตร</span>';
        }
      }
    }

    function handleMobileBcDuplicateFound(payload, existingCard) {
      let modal = document.getElementById('modalMobileBcDuplicate');
      if (!modal) {
        const div = document.createElement('div');
        div.id = 'modalMobileBcDuplicate';
        div.className = 'fixed inset-0 z-[100] bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4';
        div.innerHTML = `
          <div class="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl space-y-3.5 animate-in slide-in-from-bottom duration-200">
            <div class="w-10 h-10 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center text-xl mx-auto">
              ⚠️
            </div>
            <div class="text-center space-y-0.5">
              <h3 class="text-sm font-bold text-slate-800">พบนามบัตรบุคคลนี้ในระบบแล้ว</h3>
              <p id="mobBcDupMsg" class="text-[11px] text-slate-500"></p>
            </div>
            <div class="p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs space-y-1.5">
              <div class="flex justify-between items-center">
                <span class="font-bold text-slate-800 text-xs" id="mobBcDupCardName">-</span>
                <span class="font-mono text-[9px] bg-violet-100 text-violet-700 px-1.5 py-0.5 rounded font-bold" id="mobBcDupCardId">-</span>
              </div>
              <div class="text-violet-700 font-semibold text-[11px]" id="mobBcDupCardCompany">-</div>
              <div class="pt-1.5 border-t border-slate-200">
                <div class="text-[9px] font-bold text-slate-400">แฮชแท็กเดิม:</div>
                <div id="mobBcDupExistingTags" class="flex flex-wrap gap-1 mt-0.5"></div>
              </div>
              <div class="pt-1">
                <div class="text-[9px] font-bold text-violet-600">แฮชแท็กที่จะเพิ่มใหม่:</div>
                <div id="mobBcDupNewTags" class="flex flex-wrap gap-1 mt-0.5"></div>
              </div>
            </div>
            <div class="space-y-2 pt-1">
              <button type="button" id="btnMobBcMergeTags" class="w-full py-2.5 px-4 rounded-xl bg-violet-600 text-white font-bold text-xs shadow-sm active:scale-95 transition">
                รวมและเพิ่มแฮชแท็กใหม่ (แนะนำ)
              </button>
              <button type="button" id="btnMobBcForceSave" class="w-full py-2 px-4 rounded-xl bg-slate-100 text-slate-700 font-bold text-xs border border-slate-200 active:scale-95 transition">
                บันทึกแยกเป็นใบใหม่
              </button>
              <button type="button" onclick="closeMobileBcDuplicateModal()" class="w-full py-1.5 text-slate-400 text-xs font-semibold">
                ยกเลิก
              </button>
            </div>
          </div>
        `;
        document.body.appendChild(div);
        modal = div;
      }

      modal.classList.remove('hidden');
      const msgEl = document.getElementById('mobBcDupMsg');
      const nameEl = document.getElementById('mobBcDupCardName');
      const compEl = document.getElementById('mobBcDupCardCompany');
      const idEl = document.getElementById('mobBcDupCardId');
      const exTagsEl = document.getElementById('mobBcDupExistingTags');
      const newTagsEl = document.getElementById('mobBcDupNewTags');

      if (msgEl) msgEl.innerText = `รหัส ${existingCard.cardId} มีอยู่ในคลังส่วนกลางแล้ว ต้องการรวมแฮชแท็กหรือไม่?`;
      if (nameEl) nameEl.innerText = existingCard.contactName || 'ไม่ระบุชื่อ';
      if (compEl) compEl.innerText = existingCard.companyName || '-';
      if (idEl) idEl.innerText = existingCard.cardId;

      if (exTagsEl) {
        const exTags = Array.isArray(existingCard.tags) ? existingCard.tags : [];
        exTagsEl.innerHTML = exTags.length > 0 
          ? exTags.map(t => `<span class="px-1.5 py-0.5 rounded text-[9px] bg-slate-200 text-slate-700 font-medium">#${t}</span>`).join('') 
          : '<span class="text-[9px] text-slate-400 italic">ไม่มี</span>';
      }

      if (newTagsEl) {
        const newTags = Array.isArray(payload.tags) ? payload.tags : [];
        newTagsEl.innerHTML = newTags.length > 0 
          ? newTags.map(t => `<span class="px-1.5 py-0.5 rounded text-[9px] bg-violet-100 text-violet-700 font-bold">#${t}</span>`).join('') 
          : '<span class="text-[9px] text-slate-400 italic">ไม่มี</span>';
      }

      const mergeBtn = document.getElementById('btnMobBcMergeTags');
      if (mergeBtn) {
        mergeBtn.onclick = async function() {
          mergeBtn.disabled = true;
          mergeBtn.innerText = 'กำลังรวมแฮชแท็ก...';
          try {
            const res = await postApiRequest({
              action: 'mergeMobileBusinessCardTags',
              cardId: existingCard.cardId,
              tags: payload.tags,
              notes: payload.notes,
              callerEmpId: payload.callerEmpId
            });
            closeMobileBcDuplicateModal();
            if (res && res.status === 'success') {
              showToast(res.message || 'รวมแฮชแท็กสำเร็จ', 'success');
              closeAddMobileBcModal();
              await loadMobileBusinessCards();
            } else {
              showToast((res && res.message) || 'รวมแฮชแท็กล้มเหลว', 'error');
            }
          } catch(err) {
            closeMobileBcDuplicateModal();
            showToast('เกิดข้อผิดพลาดในการรวมแฮชแท็ก', 'error');
          }
        };
      }

      const forceBtn = document.getElementById('btnMobBcForceSave');
      if (forceBtn) {
        forceBtn.onclick = async function() {
          closeMobileBcDuplicateModal();
          payload.forceSave = true;
          const submitBtn = document.getElementById('btnSubmitMobileBc');
          if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.innerHTML = '<span>⏳ กำลังบันทึก...</span>';
          }
          try {
            const res = await postApiRequest(payload);
            if (res && res.status === 'success') {
              showToast('บันทึกนามบัตรเรียบร้อยแล้ว', 'success');
              closeAddMobileBcModal();
              await loadMobileBusinessCards();
            } else {
              showToast((res && res.message) ? res.message : 'เกิดข้อผิดพลาดในการบันทึก', 'error');
            }
          } catch(err) {
            showToast('บันทึกล้มเหลว: ' + err.message, 'error');
          } finally {
            if (submitBtn) {
              submitBtn.disabled = false;
              submitBtn.innerHTML = '<span>บันทึกนามบัตร</span>';
            }
          }
        };
      }
    }

    function closeMobileBcDuplicateModal() {
      const modal = document.getElementById('modalMobileBcDuplicate');
      if (modal) modal.classList.add('hidden');
    }

    // Modal: View Business Card Detail
    function openMobileBcDetailModal(cardId) {
      const card = mobileBusinessCards.find(c => c.cardId === cardId);
      if (!card) return;
      currentMobileBcViewingCard = card;

      const modal = document.getElementById('modalViewMobileBcDetail');
      const titleEl = document.getElementById('mobBcDetailTitle');
      const subtitleEl = document.getElementById('mobBcDetailSubtitle');
      const contactEl = document.getElementById('mobBcDetailContact');
      const positionEl = document.getElementById('mobBcDetailPosition');
      const companyEl = document.getElementById('mobBcDetailCompany');
      const addressEl = document.getElementById('mobBcDetailAddress');
      const webEl = document.getElementById('mobBcDetailWeb');
      const notesEl = document.getElementById('mobBcDetailNotes');
      const tagsEl = document.getElementById('mobBcDetailTags');
      const actionRowEl = document.getElementById('mobBcDetailActionRow');
      const imageBoxEl = document.getElementById('mobBcDetailImageBox');
      const createdByEl = document.getElementById('mobBcDetailCreatedBy');
      const dateEl = document.getElementById('mobBcDetailDate');

      if (titleEl) titleEl.innerText = card.contactName || 'นามบัตร';
      if (subtitleEl) subtitleEl.innerText = card.companyName || '-';
      if (contactEl) contactEl.innerText = card.contactName || '-';
      if (positionEl) positionEl.innerText = card.position || card.department || '-';
      if (companyEl) companyEl.innerText = card.companyName || '-';
      if (addressEl) addressEl.innerText = card.address || '-';

      const webRow = document.getElementById('mobBcDetailWebRow');
      if (webRow) {
        if (card.website || card.lineId) {
          webRow.classList.remove('hidden');
          webEl.innerText = card.website || card.lineId || '';
        } else {
          webRow.classList.add('hidden');
        }
      }

      const notesRow = document.getElementById('mobBcDetailNotesRow');
      if (notesRow) {
        if (card.notes) {
          notesRow.classList.remove('hidden');
          notesEl.innerText = card.notes;
        } else {
          notesRow.classList.add('hidden');
        }
      }

      // Actions (Call & Email)
      if (actionRowEl) {
        let actHtml = '';
        const rawModalPhones = Array.isArray(card.phones) ? card.phones : (card.phone ? [card.phone] : []);
        const phones = normalizeAndPrioritizePhones(rawModalPhones);
        const emails = Array.isArray(card.emails) ? card.emails : (card.email ? [card.email] : []);

        if (phones.length > 0) {
          const dialNum = cleanDialNumber(phones[0]);
          actHtml += `
            <a href="tel:${dialNum}" class="flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-emerald-600 text-white font-bold text-xs shadow-xs active:scale-95 transition">
              <span>📞 โทร ${phones[0]}</span>
            </a>
          `;
        }
        if (emails.length > 0) {
          actHtml += `
            <a href="mailto:${emails[0]}" class="flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-violet-600 text-white font-bold text-xs shadow-xs active:scale-95 transition">
              <span>✉️ ส่งอีเมล</span>
            </a>
          `;
        }
        actionRowEl.innerHTML = actHtml;
      }

      // Images
      if (imageBoxEl) {
        if (card.imgFrontRef) {
          imageBoxEl.classList.remove('hidden');
          switchMobileBcSide('front');
          const backBtn = document.getElementById('mobBcSideBackBtn');
          if (backBtn) {
            if (card.imgBackRef) backBtn.classList.remove('hidden');
            else backBtn.classList.add('hidden');
          }
        } else {
          imageBoxEl.classList.add('hidden');
        }
      }

      // Tags
      if (tagsEl) {
        const tags = Array.isArray(card.tags) ? card.tags : [];
        if (tags.length === 0) {
          tagsEl.innerHTML = '<span class="text-[10px] text-slate-400 italic">ไม่มีแฮชแท็ก</span>';
        } else {
          let tHtml = '';
          tags.forEach(t => {
            tHtml += `<span class="px-2 py-0.5 rounded-md text-[10px] font-medium bg-violet-100 text-violet-800">#${t}</span>`;
          });
          tagsEl.innerHTML = tHtml;
        }
      }

      if (createdByEl) createdByEl.innerText = 'ผู้บันทึก: ' + (card.createdByName || card.createdBy || '-');
      if (dateEl) dateEl.innerText = 'วันที่: ' + (card.createdAt ? card.createdAt.slice(0, 10) : '-');

      if (modal) modal.classList.remove('hidden');
    }

    function switchMobileBcSide(side) {
      if (!currentMobileBcViewingCard) return;
      const imgEl = document.getElementById('mobBcDetailImg');
      const frontBtn = document.getElementById('mobBcSideFrontBtn');
      const backBtn = document.getElementById('mobBcSideBackBtn');
      if (side === 'front') {
        if (imgEl) imgEl.src = currentMobileBcViewingCard.imgFrontRef || '';
        if (frontBtn) { frontBtn.className = 'px-3 py-1 rounded-lg text-xs font-bold bg-violet-600 text-white'; }
        if (backBtn) { backBtn.className = 'px-3 py-1 rounded-lg text-xs font-bold bg-slate-100 text-slate-600'; }
      } else {
        if (imgEl) imgEl.src = currentMobileBcViewingCard.imgBackRef || '';
        if (frontBtn) { frontBtn.className = 'px-3 py-1 rounded-lg text-xs font-bold bg-slate-100 text-slate-600'; }
        if (backBtn) { backBtn.className = 'px-3 py-1 rounded-lg text-xs font-bold bg-violet-600 text-white'; }
      }
    }

    function closeMobileBcDetailModal() {
      const modal = document.getElementById('modalViewMobileBcDetail');
      if (modal) modal.classList.add('hidden');
    }

    // ============================================================================
    // SUPPORT THREAD & AI KNOWLEDGE BASE HUB (LINE LIFF MOBILE)
    // ============================================================================
    const mobileSupportState = {
      activeTab: 'kb',
      threads: [],
      knowledgeBase: [],
      isStaff: false,
      isSystemAdmin: false,
      selectedThreadId: null,
      newImageBase64: '',
      newImageName: '',
      replyImageBase64: '',
      replyImageName: ''
    };

    function escapeMobSupportHtml(str) {
      if (str === null || str === undefined) return '';
      return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    function getMobSupportCatLabel(cat) {
      return String(cat || '').toUpperCase() === 'SYSTEM_IT'
        ? { text: '🛠️ ระบบ & สิทธิ์', cls: 'bg-indigo-100 text-indigo-800' }
        : { text: '👩‍💼 บุคคล & ธุรการ', cls: 'bg-sky-100 text-sky-800' };
    }

    function getMobSupportStatusBadge(st) {
      const s = String(st || 'OPEN').toUpperCase();
      if (s === 'ANSWERED') return { text: '🟢 ตอบกลับแล้ว', cls: 'bg-emerald-100 text-emerald-800' };
      if (s === 'CLOSED') return { text: '🔒 ปิดแล้ว', cls: 'bg-slate-200 text-slate-700' };
      return { text: '🟡 รอเจ้าหน้าที่ตอบ', cls: 'bg-amber-100 text-amber-800' };
    }

    function initMobileSupportView() {
      switchMobileSupportTab(mobileSupportState.activeTab || 'kb');
      loadMobileSupportData();
    }

    function switchMobileSupportTab(tab) {
      mobileSupportState.activeTab = tab === 'threads' ? 'threads' : 'kb';
      const btnKb = document.getElementById('mobSupportTabKb');
      const btnTh = document.getElementById('mobSupportTabThreads');
      const pKb = document.getElementById('mobSupportPanelKb');
      const pTh = document.getElementById('mobSupportPanelThreads');

      if (mobileSupportState.activeTab === 'kb') {
        if (btnKb) btnKb.className = 'py-2 rounded-lg bg-white text-sky-700 shadow-sm font-bold text-center transition';
        if (btnTh) btnTh.className = 'py-2 rounded-lg text-slate-600 font-medium text-center transition';
        if (pKb) pKb.classList.remove('hidden');
        if (pTh) pTh.classList.add('hidden');
      } else {
        if (btnTh) btnTh.className = 'py-2 rounded-lg bg-white text-sky-700 shadow-sm font-bold text-center transition';
        if (btnKb) btnKb.className = 'py-2 rounded-lg text-slate-600 font-medium text-center transition';
        if (pTh) pTh.classList.remove('hidden');
        if (pKb) pKb.classList.add('hidden');
      }
    }

    async function loadMobileSupportData() {
      const empId = state.currentUser ? (state.currentUser.employeeCode || state.currentUser.employeeId || '') : '';
      try {
        const res = await jsonpRequest({ action: 'getSupportHubData', empId: empId, callerEmpId: empId });
        if (!res || !res.success || !res.data) {
          showToast((res && (res.error || res.message)) || 'โหลดข้อมูลไม่สำเร็จ', 'error');
          return;
        }
        const d = res.data;
        mobileSupportState.threads = Array.isArray(d.threads) ? d.threads : [];
        mobileSupportState.knowledgeBase = Array.isArray(d.knowledgeBase) ? d.knowledgeBase : [];
        mobileSupportState.isStaff = d.isStaff === true;
        mobileSupportState.isSystemAdmin = d.isSystemAdmin === true;

        const hintEl = document.getElementById('mobSupportRoleHint');
        if (hintEl) {
          hintEl.innerText = mobileSupportState.isSystemAdmin
            ? 'โหมดผู้ดูแลระบบ (ตอบได้ทุกหมวด)'
            : (mobileSupportState.isStaff ? 'โหมดเจ้าหน้าที่ HR/ธุรการ' : 'คำถามพบบ่อย & กระทู้ถึงเจ้าหน้าที่');
        }

        const addKbBtn = document.getElementById('btnMobSupportAddKb');
        if (addKbBtn) {
          if (mobileSupportState.isStaff) addKbBtn.classList.remove('hidden');
          else addKbBtn.classList.add('hidden');
        }

        const kbCountEl = document.getElementById('mobSupportKbCount');
        if (kbCountEl) kbCountEl.innerText = mobileSupportState.knowledgeBase.length;
        const openCount = mobileSupportState.threads.filter(t => t.status === 'OPEN').length;
        const openCountEl = document.getElementById('mobSupportOpenCount');
        if (openCountEl) openCountEl.innerText = openCount;

        renderMobileSupportKb();
        renderMobileSupportThreads();

        if (mobileSupportState.selectedThreadId) {
          const detailModal = document.getElementById('modalMobileSupportDetail');
          if (detailModal && !detailModal.classList.contains('hidden')) {
            openMobileSupportThreadDetail(mobileSupportState.selectedThreadId);
          }
        }
      } catch (err) {
        showToast('เชื่อมต่อศูนย์ช่วยเหลือล้มเหลว: ' + err.message, 'error');
      }
    }

    function renderMobileSupportKb() {
      const container = document.getElementById('mobSupportKbList');
      if (!container) return;
      const q = String((document.getElementById('mobSupportKbSearch') || {}).value || '').trim().toLowerCase();
      const items = mobileSupportState.knowledgeBase.filter(k => {
        if (!q) return true;
        return `${k.kbId} ${k.question} ${k.answer} ${k.keywords}`.toLowerCase().includes(q);
      });

      if (items.length === 0) {
        container.innerHTML = `
          <div class="p-6 text-center rounded-2xl border border-dashed border-slate-200 bg-slate-50 space-y-2">
            <p class="text-xs font-bold text-slate-600">ไม่พบหัวข้อที่ค้นหา</p>
            <button type="button" onclick="openMobileSupportNewModal()" class="px-3 py-1.5 rounded-xl bg-sky-600 text-white text-xs font-bold">+ ตั้งกระทู้สอบถามเจ้าหน้าที่</button>
          </div>
        `;
        return;
      }

      container.innerHTML = items.map(k => {
        const cat = getMobSupportCatLabel(k.category);
        const staffOps = mobileSupportState.isStaff ? `
          <div class="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button type="button" onclick="openMobileSupportStarKbModal(null, '${escapeMobSupportHtml(k.kbId)}')" class="px-2 py-1 rounded-lg bg-slate-100 text-slate-700 text-[10px] font-bold">✏️ แก้ไข</button>
            <button type="button" onclick="handleMobileSupportDeleteKb('${escapeMobSupportHtml(k.kbId)}')" class="px-2 py-1 rounded-lg bg-rose-50 text-rose-600 text-[10px] font-bold">🗑️ ลบ</button>
          </div>
        ` : '';
        return `
          <details class="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
            <summary class="p-3 cursor-pointer flex items-start justify-between gap-2 list-none">
              <div class="space-y-1 min-w-0">
                <div class="flex items-center gap-1.5">
                  <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${cat.cls}">${cat.text}</span>
                  <span class="text-[10px] font-mono text-slate-400">${escapeMobSupportHtml(k.kbId)}</span>
                </div>
                <div class="text-xs font-bold text-slate-800">${escapeMobSupportHtml(k.question)}</div>
              </div>
              <span class="text-slate-400 text-xs mt-1">▾</span>
            </summary>
            <div class="px-3 pb-3 pt-2 border-t border-slate-100 bg-slate-50/70 space-y-2">
              <p class="text-xs text-slate-700 whitespace-pre-line leading-relaxed">${escapeMobSupportHtml(k.answer)}</p>
              ${staffOps}
            </div>
          </details>
        `;
      }).join('');
    }

    function renderMobileSupportThreads() {
      const container = document.getElementById('mobSupportThreadList');
      if (!container) return;
      const stFilter = String((document.getElementById('mobSupportThreadStatus') || {}).value || 'ALL').toUpperCase();
      const items = mobileSupportState.threads.filter(t => stFilter === 'ALL' || t.status === stFilter);

      if (items.length === 0) {
        container.innerHTML = `
          <div class="p-6 text-center rounded-2xl border border-dashed border-slate-200 bg-slate-50 space-y-2">
            <p class="text-xs font-bold text-slate-600">ยังไม่มีกระทู้ในสถานะนี้</p>
            <button type="button" onclick="openMobileSupportNewModal()" class="px-3 py-1.5 rounded-xl bg-sky-600 text-white text-xs font-bold">+ ตั้งกระทู้ใหม่</button>
          </div>
        `;
        return;
      }

      container.innerHTML = items.map(t => {
        const cat = getMobSupportCatLabel(t.category);
        const st = getMobSupportStatusBadge(t.status);
        return `
          <div onclick="openMobileSupportThreadDetail('${escapeMobSupportHtml(t.threadId)}')" class="p-3 bg-white rounded-xl border border-slate-200 hover:border-sky-400 shadow-xs space-y-1.5 cursor-pointer active:scale-99 transition">
            <div class="flex items-center justify-between gap-2">
              <span class="text-[10px] font-mono font-bold text-sky-700">${escapeMobSupportHtml(t.threadId)}</span>
              <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${st.cls}">${st.text}</span>
            </div>
            <div class="text-xs font-bold text-slate-800">${escapeMobSupportHtml(t.title)}</div>
            <div class="flex items-center justify-between gap-2 text-[10px] text-slate-500">
              <span class="truncate">👤 ${escapeMobSupportHtml(t.requesterName)}</span>
              <span class="px-1.5 py-0.5 rounded font-bold ${cat.cls} shrink-0">${cat.text}</span>
            </div>
            <div class="flex items-center justify-between text-[10px] text-slate-400 pt-1 border-t border-slate-100">
              <span>💬 ${t.messageCount} ข้อความ ${t.isStarredToKb ? '• ⭐ เข้าคลังความรู้แล้ว' : ''}</span>
              <span>${escapeMobSupportHtml((t.updatedAt || t.createdAt || '').slice(0, 16))}</span>
            </div>
          </div>
        `;
      }).join('');
    }

    function openMobileSupportNewModal() {
      const modal = document.getElementById('modalMobileSupportNew');
      if (!modal) return;
      document.getElementById('mobSupportNewTitle').value = '';
      document.getElementById('mobSupportNewContent').value = '';
      clearMobileSupportImage('new');
      modal.classList.remove('hidden');
    }

    function closeMobileSupportNewModal() {
      const modal = document.getElementById('modalMobileSupportNew');
      if (modal) modal.classList.add('hidden');
    }

    function handleMobileSupportImageSelect(e, target) {
      const file = e.target && e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = function(evt) {
        const img = new Image();
        img.onload = function() {
          const maxDim = 1024;
          let width = img.width;
          let height = img.height;
          if (width > maxDim || height > maxDim) {
            if (width > height) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
          if (target === 'reply') {
            mobileSupportState.replyImageBase64 = dataUrl;
            mobileSupportState.replyImageName = file.name || 'reply.jpg';
            const badge = document.getElementById('mobSupportReplyImgBadge');
            if (badge) {
              badge.innerText = '📎 ' + mobileSupportState.replyImageName;
              badge.classList.remove('hidden');
            }
          } else {
            mobileSupportState.newImageBase64 = dataUrl;
            mobileSupportState.newImageName = file.name || 'support.jpg';
            const prevImg = document.getElementById('mobSupportNewImgPreview');
            const prevWrap = document.getElementById('mobSupportNewImgPreviewWrap');
            if (prevImg) prevImg.src = dataUrl;
            if (prevWrap) prevWrap.classList.remove('hidden');
          }
        };
        img.src = evt.target.result;
      };
      reader.readAsDataURL(file);
    }

    function clearMobileSupportImage(target) {
      if (target === 'reply') {
        mobileSupportState.replyImageBase64 = '';
        mobileSupportState.replyImageName = '';
        const inp = document.getElementById('mobSupportReplyImageInput');
        if (inp) inp.value = '';
        const badge = document.getElementById('mobSupportReplyImgBadge');
        if (badge) badge.classList.add('hidden');
      } else {
        mobileSupportState.newImageBase64 = '';
        mobileSupportState.newImageName = '';
        const inp = document.getElementById('mobSupportNewImageInput');
        if (inp) inp.value = '';
        const wrap = document.getElementById('mobSupportNewImgPreviewWrap');
        if (wrap) wrap.classList.add('hidden');
      }
    }

    async function submitMobileSupportThread(e) {
      e.preventDefault();
      const catEl = document.querySelector('input[name="mobSupportCat"]:checked');
      const category = catEl ? catEl.value : 'HR_ADMIN';
      const title = document.getElementById('mobSupportNewTitle').value.trim();
      const content = document.getElementById('mobSupportNewContent').value.trim();
      if (!title || !content) {
        showToast('กรุณากรอกหัวข้อและรายละเอียด', 'error');
        return;
      }

      const empId = state.currentUser ? (state.currentUser.employeeCode || state.currentUser.employeeId || '') : '';
      const btn = document.getElementById('btnMobSubmitSupportNew');
      if (btn) { btn.disabled = true; btn.innerText = 'กำลังส่ง...'; }

      try {
        const res = await postApiRequest({
          action: 'createSupportThread',
          callerEmpId: empId,
          category: category,
          title: title,
          content: content,
          deviceSource: 'LIFF',
          attachmentBase64: mobileSupportState.newImageBase64 || '',
          attachmentName: mobileSupportState.newImageName || '',
          attachmentMimeType: 'image/jpeg'
        });
        if (res && (res.status === 'success' || res.success)) {
          showToast(res.message || 'ตั้งกระทู้เรียบร้อยแล้ว');
          closeMobileSupportNewModal();
          switchMobileSupportTab('threads');
          await loadMobileSupportData();
        } else {
          showToast((res && (res.error || res.message)) || 'ส่งกระทู้ไม่สำเร็จ', 'error');
        }
      } catch (err) {
        showToast('เกิดข้อผิดพลาด: ' + err.message, 'error');
      } finally {
        if (btn) { btn.disabled = false; btn.innerText = 'ส่งกระทู้'; }
      }
    }

    function openMobileSupportThreadDetail(threadId) {
      const t = mobileSupportState.threads.find(x => x.threadId === threadId);
      if (!t) return;
      mobileSupportState.selectedThreadId = threadId;
      clearMobileSupportImage('reply');

      const modal = document.getElementById('modalMobileSupportDetail');
      document.getElementById('mobSupportDetailId').innerText = t.threadId;
      document.getElementById('mobSupportDetailTitle').innerText = t.title;

      const cat = getMobSupportCatLabel(t.category);
      const st = getMobSupportStatusBadge(t.status);
      document.getElementById('mobSupportDetailMeta').innerHTML = `
        <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${cat.cls}">${cat.text}</span>
        <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${st.cls}">${st.text}</span>
        <span>👤 ${escapeMobSupportHtml(t.requesterName)} (${escapeMobSupportHtml(t.requesterDept || '-')})</span>
      `;

      const msgBox = document.getElementById('mobSupportDetailMessages');
      msgBox.innerHTML = (t.messages || []).map(m => {
        const isStaffMsg = String(m.senderRole || '').toUpperCase() === 'STAFF';
        const imgHtml = m.attachmentUrl ? `<a href="${escapeMobSupportHtml(m.attachmentUrl)}" target="_blank" class="block mt-1.5"><img src="${escapeMobSupportHtml(m.attachmentUrl)}" class="max-h-36 rounded-xl border border-slate-200 object-cover"></a>` : '';
        return `
          <div class="p-2.5 rounded-xl border text-xs space-y-1 ${isStaffMsg ? 'bg-sky-50 border-sky-200 ml-3' : 'bg-slate-50 border-slate-200 mr-3'}">
            <div class="flex items-center justify-between text-[10px]">
              <span class="font-bold ${isStaffMsg ? 'text-sky-800' : 'text-slate-700'}">
                ${isStaffMsg ? '🛡️ เจ้าหน้าที่: ' : '👤 ผู้ถาม: '}${escapeMobSupportHtml(m.senderName || m.senderId)}
              </span>
              <span class="text-slate-400">${escapeMobSupportHtml((m.createdAt || '').slice(0, 16))}</span>
            </div>
            <div class="text-slate-800 whitespace-pre-line">${escapeMobSupportHtml(m.text)}</div>
            ${imgHtml}
          </div>
        `;
      }).join('');

      const footer = document.getElementById('mobSupportDetailFooter');
      let footerHtml = '';
      if (t.status !== 'CLOSED') {
        footerHtml += `
          <form onsubmit="submitMobileSupportReply(event, '${escapeMobSupportHtml(t.threadId)}')" class="space-y-2">
            <textarea id="mobSupportReplyInput" rows="2" required placeholder="พิมพ์ข้อความตอบกลับหรือถามเพิ่มเติม..." class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs outline-none focus:ring-2 focus:ring-sky-500"></textarea>
            <div class="flex items-center justify-between gap-2">
              <label class="cursor-pointer px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-[11px] font-bold">
                📎 รูปภาพ
                <input type="file" id="mobSupportReplyImageInput" accept="image/jpeg,image/png,image/webp,image/gif" onchange="handleMobileSupportImageSelect(event, 'reply')" class="hidden">
              </label>
              <span id="mobSupportReplyImgBadge" class="hidden text-[10px] text-sky-700 font-bold truncate"></span>
              <button type="submit" id="btnMobSubmitSupportReply" class="px-4 py-1.5 rounded-xl bg-sky-600 text-white text-xs font-bold shadow-xs ml-auto">ส่งข้อความ</button>
            </div>
          </form>
        `;
      } else {
        footerHtml += `<div class="p-2 rounded-xl bg-slate-100 text-center text-[11px] text-slate-500 font-semibold">🔒 กระทู้นี้ถูกปิดแล้ว ${t.kbId ? '(คลังความรู้ ' + escapeMobSupportHtml(t.kbId) + ')' : ''}</div>`;
      }

      if (mobileSupportState.isStaff) {
        footerHtml += `
          <div class="flex flex-wrap items-center gap-1.5 pt-1">
            ${t.status !== 'CLOSED' ? `<button type="button" onclick="handleMobileSupportCloseThread('${escapeMobSupportHtml(t.threadId)}')" class="px-2.5 py-1.5 rounded-xl bg-slate-700 text-white text-[11px] font-bold">🔒 ปิดส่วนตัว</button>` : ''}
            <button type="button" onclick="openMobileSupportStarKbModal('${escapeMobSupportHtml(t.threadId)}')" class="px-2.5 py-1.5 rounded-xl bg-amber-500 text-white text-[11px] font-bold">⭐ เข้าคลัง AI</button>
            <button type="button" onclick="handleMobileSupportDeleteThread('${escapeMobSupportHtml(t.threadId)}')" class="px-2.5 py-1.5 rounded-xl bg-rose-50 text-rose-600 text-[11px] font-bold ml-auto">🗑️ ลบ</button>
          </div>
        `;
      } else if (t.status !== 'CLOSED') {
        footerHtml += `
          <div class="flex justify-end pt-1">
            <button type="button" onclick="handleMobileSupportCloseThread('${escapeMobSupportHtml(t.threadId)}')" class="px-3 py-1.5 rounded-xl bg-slate-100 text-slate-700 text-[11px] font-bold">🔒 ปิดกระทู้ (ได้คำตอบแล้ว)</button>
          </div>
        `;
      }

      footer.innerHTML = footerHtml;
      if (modal) modal.classList.remove('hidden');
    }

    function closeMobileSupportDetailModal() {
      const modal = document.getElementById('modalMobileSupportDetail');
      if (modal) modal.classList.add('hidden');
    }

    async function submitMobileSupportReply(e, threadId) {
      e.preventDefault();
      const inp = document.getElementById('mobSupportReplyInput');
      const text = inp ? inp.value.trim() : '';
      if (!text) return;

      const empId = state.currentUser ? (state.currentUser.employeeCode || state.currentUser.employeeId || '') : '';
      const btn = document.getElementById('btnMobSubmitSupportReply');
      if (btn) { btn.disabled = true; btn.innerText = 'กำลังส่ง...'; }

      try {
        const res = await postApiRequest({
          action: 'replySupportThread',
          threadId: threadId,
          callerEmpId: empId,
          message: text,
          attachmentBase64: mobileSupportState.replyImageBase64 || '',
          attachmentName: mobileSupportState.replyImageName || '',
          attachmentMimeType: 'image/jpeg'
        });
        if (res && (res.status === 'success' || res.success)) {
          showToast(res.message || 'ส่งข้อความเรียบร้อยแล้ว');
          clearMobileSupportImage('reply');
          await loadMobileSupportData();
        } else {
          showToast((res && (res.error || res.message)) || 'ส่งไม่สำเร็จ', 'error');
        }
      } catch (err) {
        showToast('เกิดข้อผิดพลาด: ' + err.message, 'error');
      } finally {
        if (btn) { btn.disabled = false; btn.innerText = 'ส่งข้อความ'; }
      }
    }

    async function handleMobileSupportCloseThread(threadId) {
      if (!confirm(`ยืนยันปิดกระทู้ ${threadId} และเก็บเป็นประวัติส่วนตัว?`)) return;
      const empId = state.currentUser ? (state.currentUser.employeeCode || state.currentUser.employeeId || '') : '';
      try {
        const res = await postApiRequest({
          action: 'closeSupportThread',
          threadId: threadId,
          callerEmpId: empId,
          saveToKb: false
        });
        if (res && (res.status === 'success' || res.success)) {
          showToast(res.message || 'ปิดกระทู้เรียบร้อยแล้ว');
          await loadMobileSupportData();
        } else {
          showToast((res && (res.error || res.message)) || 'ปิดกระทู้ไม่สำเร็จ', 'error');
        }
      } catch (err) {
        showToast('เกิดข้อผิดพลาด: ' + err.message, 'error');
      }
    }

    function openMobileSupportStarKbModal(threadId, kbId) {
      const modal = document.getElementById('modalMobileSupportStarKb');
      if (!modal) return;
      const editIdEl = document.getElementById('mobSupportKbEditId');
      const threadIdEl = document.getElementById('mobSupportKbThreadId');
      const catEl = document.getElementById('mobSupportKbCat');
      const qEl = document.getElementById('mobSupportKbQuestion');
      const aEl = document.getElementById('mobSupportKbAnswer');
      const kwEl = document.getElementById('mobSupportKbKeywords');

      editIdEl.value = '';
      threadIdEl.value = '';
      catEl.value = 'HR_ADMIN';
      qEl.value = '';
      aEl.value = '';
      kwEl.value = '';

      if (kbId) {
        const kb = mobileSupportState.knowledgeBase.find(k => k.kbId === kbId);
        if (kb) {
          editIdEl.value = kb.kbId;
          catEl.value = kb.category || 'HR_ADMIN';
          qEl.value = kb.question || '';
          aEl.value = kb.answer || '';
          kwEl.value = kb.keywords || '';
        }
      } else if (threadId) {
        const t = mobileSupportState.threads.find(x => x.threadId === threadId);
        if (t) {
          threadIdEl.value = t.threadId;
          editIdEl.value = t.kbId || '';
          catEl.value = t.category || 'HR_ADMIN';
          qEl.value = t.title || '';
          const staffMsgs = (t.messages || []).filter(m => String(m.senderRole || '').toUpperCase() === 'STAFF');
          aEl.value = staffMsgs.length > 0 ? staffMsgs[staffMsgs.length - 1].text : '';
        }
      }
      modal.classList.remove('hidden');
    }

    function closeMobileSupportStarKbModal() {
      const modal = document.getElementById('modalMobileSupportStarKb');
      if (modal) modal.classList.add('hidden');
    }

    async function submitMobileSupportKbModal(e) {
      e.preventDefault();
      const kbId = document.getElementById('mobSupportKbEditId').value.trim();
      const threadId = document.getElementById('mobSupportKbThreadId').value.trim();
      const category = document.getElementById('mobSupportKbCat').value;
      const question = document.getElementById('mobSupportKbQuestion').value.trim();
      const answer = document.getElementById('mobSupportKbAnswer').value.trim();
      const keywords = document.getElementById('mobSupportKbKeywords').value.trim();
      const empId = state.currentUser ? (state.currentUser.employeeCode || state.currentUser.employeeId || '') : '';

      const btn = document.getElementById('btnMobSubmitSupportKb');
      if (btn) { btn.disabled = true; btn.innerText = 'กำลังบันทึก...'; }

      try {
        const payload = threadId ? {
          action: 'closeSupportThread',
          threadId: threadId,
          callerEmpId: empId,
          saveToKb: true,
          kbCategory: category,
          kbQuestion: question,
          kbAnswer: answer,
          kbKeywords: keywords
        } : {
          action: 'saveSupportKbItem',
          kbId: kbId,
          callerEmpId: empId,
          category: category,
          question: question,
          answer: answer,
          keywords: keywords
        };
        const res = await postApiRequest(payload);
        if (res && (res.status === 'success' || res.success)) {
          showToast(res.message || 'บันทึกเข้าคลังความรู้เรียบร้อยแล้ว');
          closeMobileSupportStarKbModal();
          await loadMobileSupportData();
        } else {
          showToast((res && (res.error || res.message)) || 'บันทึกไม่สำเร็จ', 'error');
        }
      } catch (err) {
        showToast('เกิดข้อผิดพลาด: ' + err.message, 'error');
      } finally {
        if (btn) { btn.disabled = false; btn.innerText = '⭐ บันทึกความรู้'; }
      }
    }
    const confirmMobileSupportStarKb = submitMobileSupportKbModal;

    async function handleMobileSupportDeleteThread(threadId) {
      if (!confirm(`ยืนยันลบกระทู้ขยะ ${threadId}?`)) return;
      const empId = state.currentUser ? (state.currentUser.employeeCode || state.currentUser.employeeId || '') : '';
      try {
        const res = await postApiRequest({
          action: 'deleteSupportThread',
          threadId: threadId,
          callerEmpId: empId
        });
        if (res && (res.status === 'success' || res.success)) {
          showToast(res.message || 'ลบกระทู้เรียบร้อยแล้ว');
          closeMobileSupportDetailModal();
          mobileSupportState.selectedThreadId = null;
          await loadMobileSupportData();
        } else {
          showToast((res && (res.error || res.message)) || 'ลบไม่สำเร็จ', 'error');
        }
      } catch (err) {
        showToast('เกิดข้อผิดพลาด: ' + err.message, 'error');
      }
    }

    async function handleMobileSupportDeleteKb(kbId) {
      if (!confirm(`ยืนยันลบรายการคลังความรู้ ${kbId}?`)) return;
      const empId = state.currentUser ? (state.currentUser.employeeCode || state.currentUser.employeeId || '') : '';
      try {
        const res = await postApiRequest({
          action: 'deleteSupportKbItem',
          kbId: kbId,
          callerEmpId: empId
        });
        if (res && (res.status === 'success' || res.success)) {
          showToast(res.message || 'ลบคลังความรู้เรียบร้อยแล้ว');
          await loadMobileSupportData();
        } else {
          showToast((res && (res.error || res.message)) || 'ลบไม่สำเร็จ', 'error');
        }
      } catch (err) {
        showToast('เกิดข้อผิดพลาด: ' + err.message, 'error');
      }
    }

    window.initMobileSupportView = initMobileSupportView;
    window.switchMobileSupportTab = switchMobileSupportTab;
    window.loadMobileSupportData = loadMobileSupportData;
    window.renderMobileSupportKb = renderMobileSupportKb;
    window.renderMobileSupportThreads = renderMobileSupportThreads;
    window.openMobileSupportNewModal = openMobileSupportNewModal;
    window.closeMobileSupportNewModal = closeMobileSupportNewModal;
    window.handleMobileSupportImageSelect = handleMobileSupportImageSelect;
    window.clearMobileSupportImage = clearMobileSupportImage;
    window.submitMobileSupportThread = submitMobileSupportThread;
    window.openMobileSupportThreadDetail = openMobileSupportThreadDetail;
    window.closeMobileSupportDetailModal = closeMobileSupportDetailModal;
    window.submitMobileSupportReply = submitMobileSupportReply;
    window.handleMobileSupportCloseThread = handleMobileSupportCloseThread;
    window.openMobileSupportStarKbModal = openMobileSupportStarKbModal;
    window.closeMobileSupportStarKbModal = closeMobileSupportStarKbModal;
    window.submitMobileSupportKbModal = submitMobileSupportKbModal;
    window.confirmMobileSupportStarKb = confirmMobileSupportStarKb;
    window.handleMobileSupportDeleteThread = handleMobileSupportDeleteThread;
    window.handleMobileSupportDeleteKb = handleMobileSupportDeleteKb;

    // =========================================================================
    // SMART AI MEETING MINUTES & CONTINUITY HUB (MOBILE LINE LIFF COMPANION)
    // =========================================================================
    const MobileMeetingState = {
      activeTab: 'APPT',
      initialData: null,
      _cachedGeminiKey: '',
      appointments: [],
      minutes: [],
      actionItems: [],
      actionScope: 'MY_TASKS',
      createAttendeeSelected: new Set(),
      carryOverContext: null,
      studio: {
        minutesNo: '',
        appointmentNo: '',
        seriesId: '',
        sessionNo: 1,
        parentMinutesNo: '',
        organizerId: '',
        organizerName: '',
        organizerDept: '',
        status: 'DRAFT',
        previousContextSummary: '',
        actualAttendees: new Map(),
        externalParties: [],
        speakerLog: [],
        canViewSpeakerLog: true,
        agendas: [],
        actionItems: [],
        whiteboardItems: [],
        audioUrl: '',
        audioFileName: '',
        recordedAudioBlob: null,
        recordedAudioMime: '',
        isRecording: false,
        liveWs: null,
        wsSetupDone: false,
        transcribeFallbackUsed: false,
        pendingTranscribeText: '',
        _mrStopPromise: null,
        _mrStopResolver: null,
        _autoTranscribingPromise: null,
        liveStream: null,
        liveAudioCtx: null,
        liveProcessor: null,
        mediaRecorder: null,
        mediaChunks: [],
        recTimer: null,
        recSeconds: 0,
        wsRenewTimer: null,
        wakeLockSentinel: null
      }
    };

    function getMobMeetEmpId_() {
      return state.currentUser ? (state.currentUser.employeeCode || state.currentUser.employeeId || '') : '';
    }

    function escMobMeet_(str) {
      return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    async function ensureMobileMeetingInitialData_() {
      if (MobileMeetingState.initialData && Array.isArray(MobileMeetingState.initialData.employees)) {
        return MobileMeetingState.initialData;
      }
      try {
        const res = await postApiRequest({
          action: 'getMeetingAppointmentsInitialData',
          empId: getMobMeetEmpId_()
        });
        if (res && res.status === 'success' && res.data) {
          MobileMeetingState.initialData = res.data;
          const dl = document.getElementById('mobMeetEmpDatalist');
          if (dl && Array.isArray(res.data.employees)) {
            dl.innerHTML = res.data.employees.map(e => {
              const nick = e.nickname && e.nickname !== '-' ? ` (${e.nickname})` : '';
              return `<option value="${escMobMeet_(e.code)}">${escMobMeet_(e.code)} - ${escMobMeet_(e.name)}${escMobMeet_(nick)} [${escMobMeet_(e.dept)}]</option>`;
            }).join('');
          }
          return res.data;
        }
      } catch (e) {}
      return null;
    }

    async function initMobileMeetingHubView() {
      ensureMobileMeetingInitialData_();
      switchMobileMeetingTab(MobileMeetingState.activeTab || 'APPT');
    }

    function switchMobileMeetingTab(tab) {
      MobileMeetingState.activeTab = tab;
      const tabs = {
        APPT: { btn: 'mobMeetTabAppt', panel: 'mobMeetPanelAppt' },
        MINUTES: { btn: 'mobMeetTabMinutes', panel: 'mobMeetPanelMinutes' },
        ACTIONS: { btn: 'mobMeetTabActions', panel: 'mobMeetPanelActions' }
      };
      Object.keys(tabs).forEach(k => {
        const b = document.getElementById(tabs[k].btn);
        const p = document.getElementById(tabs[k].panel);
        if (b) {
          b.className = (k === tab)
            ? 'py-1.5 px-2 rounded-lg bg-white text-sky-700 shadow-2xs transition'
            : 'py-1.5 px-2 rounded-lg text-slate-500 transition';
        }
        if (p) p.classList.toggle('hidden', k !== tab);
      });
      if (tab === 'APPT') loadMobileMeetingAppointments();
      else if (tab === 'MINUTES') loadMobileMeetingMinutes();
      else if (tab === 'ACTIONS') loadMobileMeetingActions();
    }

    let mobMeetSearchTimer_ = null;
    function onMobileMeetingSearch() {
      clearTimeout(mobMeetSearchTimer_);
      mobMeetSearchTimer_ = setTimeout(() => {
        loadMobileMeetingMinutes();
      }, 250);
    }

    async function loadMobileMeetingAppointments() {
      const box = document.getElementById('mobMeetApptList');
      if (box) box.innerHTML = '<div class="text-center py-6 text-xs text-slate-400">กำลังโหลดนัดหมายการประชุม...</div>';
      try {
        const res = await postApiRequest({
          action: 'getAllMeetingAppointmentsList',
          empId: getMobMeetEmpId_()
        });
        if (res && res.status === 'success') {
          MobileMeetingState.appointments = res.data || [];
          renderMobileMeetingAppointments_();
        } else if (box) {
          box.innerHTML = `<div class="p-4 text-center text-xs text-rose-600 bg-rose-50 rounded-xl">${escMobMeet_(res ? res.message : 'โหลดข้อมูลไม่สำเร็จ')}</div>`;
        }
      } catch (err) {
        if (box) box.innerHTML = `<div class="p-4 text-center text-xs text-rose-600 bg-rose-50 rounded-xl">${escMobMeet_(err.message)}</div>`;
      }
    }

    function renderMobileMeetingAppointments_() {
      const box = document.getElementById('mobMeetApptList');
      if (!box) return;
      const list = (MobileMeetingState.appointments || []).filter(m => m.status !== 'CANCELLED').slice(0, 40);
      if (list.length === 0) {
        box.innerHTML = '<div class="p-6 text-center text-xs text-slate-400 bg-slate-50 rounded-2xl border border-slate-200">ยังไม่มีรายการนัดหมายการประชุม</div>';
        return;
      }

      box.innerHTML = list.map(m => {
        const epBadge = (m.sessionNo && m.sessionNo > 1)
          ? `<span class="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700 text-[10px] font-bold">ครั้งที่ ${m.sessionNo}</span>`
          : '';
        const minBadge = m.minutesNo
          ? `<span class="px-1.5 py-0.5 rounded bg-teal-100 text-teal-800 text-[10px] font-bold">📝 ${escMobMeet_(m.minutesNo)}</span>`
          : '';
        const rsvpControls = (m.myStatus === 'PENDING') ? `
          <div class="grid grid-cols-2 gap-1.5 pt-1.5">
            <button type="button" onclick="respondMobileApptQuick('${escMobMeet_(m.appointmentNo)}', 'ACCEPTED')" class="py-1.5 rounded-xl bg-emerald-600 text-white text-[11px] font-bold">✅ เข้าร่วม</button>
            <button type="button" onclick="respondMobileApptQuick('${escMobMeet_(m.appointmentNo)}', 'DECLINED')" class="py-1.5 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-bold">❌ ไม่สะดวก</button>
          </div>
        ` : '';

        return `
          <div class="p-3.5 rounded-2xl bg-white border border-slate-200 shadow-2xs space-y-2">
            <div class="flex items-start justify-between gap-2">
              <div class="min-w-0 space-y-1">
                <div class="flex items-center gap-1.5 flex-wrap">
                  <span class="text-[10px] font-mono font-bold text-slate-500">${escMobMeet_(m.appointmentNo)}</span>
                  ${epBadge}
                  ${minBadge}
                </div>
                <div class="text-xs font-bold text-slate-800 leading-snug">${escMobMeet_(m.title)}</div>
              </div>
              <button type="button" onclick="openMobileMinutesForAppt('${escMobMeet_(m.appointmentNo)}', '${escMobMeet_(m.minutesNo || '')}')" class="px-2.5 py-1.5 rounded-xl ${m.minutesNo ? 'bg-teal-50 text-teal-700 border border-teal-200' : 'bg-teal-600 text-white'} text-[11px] font-bold shrink-0">
                ${m.minutesNo ? '📖 ดูสรุปมติ' : '🎙️ จดบันทึก AI'}
              </button>
            </div>
            <div class="text-[11px] text-slate-500 flex flex-wrap gap-x-3 gap-y-0.5">
              <span>🕒 ${escMobMeet_(m.startDateTime)}</span>
              <span>📍 ${escMobMeet_(m.location)}</span>
              <span>👥 เข้าร่วม ${m.acceptedCount || 0}/${m.totalAttendees || 0}</span>
            </div>
            ${rsvpControls}
          </div>
        `;
      }).join('');
    }

    async function respondMobileApptQuick(apptNo, rsvpStatus) {
      let reason = '';
      if (rsvpStatus === 'DECLINED') {
        const inp = prompt('ระบุเหตุผลที่ไม่สามารถเข้าร่วมประชุมได้:', 'ติดปัญหาหน้างานด่วน');
        if (inp === null) return;
        reason = inp;
      }
      try {
        const res = await postApiRequest({
          action: 'respondMeetingAppointmentRsvp',
          appointmentNo: apptNo,
          employeeId: getMobMeetEmpId_(),
          lineUserId: state.lineUserId || '',
          status: rsvpStatus,
          declineReason: reason
        });
        if (res && res.status === 'success') {
          showToast(res.message || 'บันทึกการตอบรับแล้ว');
          await loadMobileMeetingAppointments();
        } else {
          showToast((res && res.message) || 'ตอบรับไม่สำเร็จ', 'error');
        }
      } catch (err) {
        showToast('เกิดข้อผิดพลาด: ' + err.message, 'error');
      }
    }

    async function loadMobileMeetingMinutes() {
      const box = document.getElementById('mobMeetMinutesList');
      if (box) box.innerHTML = '<div class="text-center py-6 text-xs text-slate-400">กำลังโหลดคลังบันทึกการประชุม...</div>';
      const q = document.getElementById('mobMeetSearchInput') ? document.getElementById('mobMeetSearchInput').value.trim() : '';
      const vis = document.getElementById('mobMeetVisFilter') ? document.getElementById('mobMeetVisFilter').value : 'ALL';
      try {
        const res = await postApiRequest({
          action: 'getMeetingMinutesList',
          callerEmpId: getMobMeetEmpId_(),
          query: q,
          visibility: vis
        });
        if (res && res.status === 'success') {
          MobileMeetingState.minutes = res.data || [];
          renderMobileMeetingMinutes_();
        } else if (box) {
          box.innerHTML = `<div class="p-4 text-center text-xs text-rose-600 bg-rose-50 rounded-xl">${escMobMeet_(res ? res.message : 'โหลดข้อมูลไม่สำเร็จ')}</div>`;
        }
      } catch (err) {
        if (box) box.innerHTML = `<div class="p-4 text-center text-xs text-rose-600 bg-rose-50 rounded-xl">${escMobMeet_(err.message)}</div>`;
      }
    }

    function renderMobileMeetingMinutes_() {
      const box = document.getElementById('mobMeetMinutesList');
      if (!box) return;
      const list = MobileMeetingState.minutes || [];
      if (list.length === 0) {
        box.innerHTML = '<div class="p-6 text-center text-xs text-slate-400 bg-slate-50 rounded-2xl border border-slate-200">ไม่พบบันทึกการประชุมที่เข้าถึงได้</div>';
        return;
      }
      box.innerHTML = list.map(m => {
        const isPub = m.status === 'PUBLISHED';
        return `
          <div onclick="openMobileMinutesByNo('${escMobMeet_(m.minutesNo)}')" class="p-3.5 rounded-2xl bg-white border border-slate-200 hover:border-teal-400 shadow-2xs space-y-2 cursor-pointer">
            <div class="flex items-start justify-between gap-2">
              <div class="min-w-0 space-y-1">
                <div class="flex items-center gap-1.5 flex-wrap">
                  <span class="px-1.5 py-0.5 rounded-full text-[10px] font-bold ${isPub ? 'bg-teal-100 text-teal-800' : 'bg-amber-100 text-amber-800'}">${escMobMeet_(m.status)}</span>
                  <span class="text-[10px] font-mono font-bold text-slate-500">${escMobMeet_(m.minutesNo)}</span>
                  <span class="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700 text-[10px] font-bold">ครั้งที่ ${m.sessionNo || 1}</span>
                </div>
                <div class="text-xs font-bold text-slate-800">${escMobMeet_(m.title)}</div>
              </div>
              <span class="text-xs font-bold text-teal-700 shrink-0">เปิด ➔</span>
            </div>
            <p class="text-[11px] text-slate-600 line-clamp-2">${escMobMeet_(m.summaryTh || '-')}</p>
            <div class="flex flex-wrap items-center justify-between gap-1 text-[10px] text-slate-500 pt-1 border-t border-slate-100">
              <span>📅 ${escMobMeet_(m.meetingDate)} • ${escMobMeet_(m.organizerDept || '-')}</span>
              <span>${m.extractedPartCodes ? '🔩 ' + escMobMeet_(m.extractedPartCodes) + ' • ' : ''}งานค้าง ${m.openActionsCount}/${m.actionItemsCount}</span>
            </div>
          </div>
        `;
      }).join('');
    }

    async function askMobileMeetingHistoryAi() {
      const inp = document.getElementById('mobMeetAskInput');
      const box = document.getElementById('mobMeetAskResultBox');
      const ansEl = document.getElementById('mobMeetAskAnswer');
      const citEl = document.getElementById('mobMeetAskCitations');
      const btn = document.getElementById('btnMobMeetAskAi');
      const q = inp ? inp.value.trim() : '';
      if (!q) {
        showToast('กรุณาพิมพ์คำถามก่อนครับ', 'error');
        return;
      }

      if (btn) { btn.disabled = true; btn.innerText = 'กำลังค้น...'; }
      if (box) box.classList.remove('hidden');
      if (ansEl) ansEl.innerText = '🤖 Gemini AI กำลังค้นหาบันทึกที่คุณมีสิทธิ์เข้าถึง...';
      if (citEl) citEl.innerHTML = '';

      try {
        const res = await postApiRequest({
          action: 'askMeetingHistoryWithAi',
          question: q,
          callerEmpId: getMobMeetEmpId_()
        });
        if (res && res.status === 'success') {
          if (ansEl) ansEl.innerText = res.answer || '-';
          if (citEl && Array.isArray(res.citations)) {
            citEl.innerHTML = res.citations.map(c =>
              `<button type="button" onclick="openMobileMinutesByNo('${escMobMeet_(c.minutesNo)}')" class="px-2 py-1 rounded-lg bg-teal-50 text-teal-800 border border-teal-200 text-[10px] font-bold">📄 ${escMobMeet_(c.minutesNo)} (${escMobMeet_(c.meetingDate)})</button>`
            ).join('');
          }
        } else if (ansEl) {
          ansEl.innerText = (res && res.message) || 'ไม่สามารถสอบถาม AI ได้';
        }
      } catch (err) {
        if (ansEl) ansEl.innerText = 'เกิดข้อผิดพลาด: ' + err.message;
      } finally {
        if (btn) { btn.disabled = false; btn.innerText = 'ถาม AI'; }
      }
    }

    function setMobileMeetingActionScope(scope) {
      MobileMeetingState.actionScope = scope;
      const bMine = document.getElementById('btnMobActMine');
      const bAll = document.getElementById('btnMobActAll');
      if (bMine) bMine.className = scope === 'MY_TASKS' ? 'px-2.5 py-1.5 rounded-lg bg-sky-600 text-white text-[11px] font-bold' : 'px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-600 text-[11px] font-bold';
      if (bAll) bAll.className = scope === 'ALL_VISIBLE' ? 'px-2.5 py-1.5 rounded-lg bg-sky-600 text-white text-[11px] font-bold' : 'px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-600 text-[11px] font-bold';
      loadMobileMeetingActions();
    }

    async function loadMobileMeetingActions() {
      const box = document.getElementById('mobMeetActionsList');
      if (box) box.innerHTML = '<div class="text-center py-6 text-xs text-slate-400">กำลังโหลดงานมอบหมาย...</div>';
      const st = document.getElementById('mobMeetActionStatus') ? document.getElementById('mobMeetActionStatus').value : 'ALL';
      try {
        const res = await postApiRequest({
          action: 'getMeetingActionItems',
          callerEmpId: getMobMeetEmpId_(),
          scope: MobileMeetingState.actionScope || 'MY_TASKS',
          statusFilter: st
        });
        if (res && res.status === 'success') {
          MobileMeetingState.actionItems = res.data || [];
          renderMobileMeetingActions_();
        } else if (box) {
          box.innerHTML = `<div class="p-4 text-center text-xs text-rose-600 bg-rose-50 rounded-xl">${escMobMeet_(res ? res.message : 'โหลดข้อมูลไม่สำเร็จ')}</div>`;
        }
      } catch (err) {
        if (box) box.innerHTML = `<div class="p-4 text-center text-xs text-rose-600 bg-rose-50 rounded-xl">${escMobMeet_(err.message)}</div>`;
      }
    }

    function renderMobileMeetingActions_() {
      const box = document.getElementById('mobMeetActionsList');
      if (!box) return;
      const list = MobileMeetingState.actionItems || [];
      if (list.length === 0) {
        box.innerHTML = '<div class="p-6 text-center text-xs text-slate-400 bg-slate-50 rounded-2xl border border-slate-200">ไม่มีรายการงานค้างในหมวดนี้</div>';
        return;
      }
      box.innerHTML = list.map(a => {
        const st = String(a.status || 'OPEN').toUpperCase();
        const badge = st === 'DONE'
          ? '<span class="px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">🟢 DONE</span>'
          : (st === 'IN_PROGRESS'
              ? '<span class="px-1.5 py-0.5 rounded-full bg-sky-100 text-sky-800 text-[10px] font-bold">🔵 กำลังทำ</span>'
              : '<span class="px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">🟡 OPEN</span>');
        return `
          <div class="p-3 rounded-2xl bg-white border border-slate-200 shadow-2xs space-y-2">
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-1.5">
                ${badge}
                <button type="button" onclick="openMobileMinutesByNo('${escMobMeet_(a.minutesNo)}')" class="text-[10px] font-mono font-bold text-teal-700 underline">${escMobMeet_(a.minutesNo)}</button>
              </div>
              <span class="text-[10px] text-rose-600 font-bold">ส่ง: ${escMobMeet_(a.dueDate || '-')}</span>
            </div>
            <div class="text-xs font-bold text-slate-800">${escMobMeet_(a.taskDescription)}</div>
            <div class="text-[11px] text-slate-500">👤 ${escMobMeet_(a.assigneeName || a.assigneeEmpId || '-')} • ${escMobMeet_(a.meetingTitle)}</div>
            <div class="flex items-center gap-1.5 pt-1">
              ${st === 'OPEN' ? `<button type="button" onclick="updateMobileMeetingActionStatus('${escMobMeet_(a.actionId)}', 'IN_PROGRESS')" class="flex-1 py-1.5 rounded-xl bg-sky-50 text-sky-700 border border-sky-200 text-[11px] font-bold">🔵 กำลังทำ</button>` : ''}
              ${st !== 'DONE' ? `<button type="button" onclick="updateMobileMeetingActionStatus('${escMobMeet_(a.actionId)}', 'DONE')" class="flex-1 py-1.5 rounded-xl bg-emerald-600 text-white text-[11px] font-bold">✓ ปิดงาน</button>` : `<button type="button" onclick="updateMobileMeetingActionStatus('${escMobMeet_(a.actionId)}', 'OPEN')" class="flex-1 py-1.5 rounded-xl bg-slate-100 text-slate-600 text-[11px] font-bold">เปิดงานใหม่</button>`}
            </div>
          </div>
        `;
      }).join('');
    }

    async function updateMobileMeetingActionStatus(actionId, newStatus) {
      let note = undefined;
      if (newStatus === 'DONE') {
        const inp = prompt('หมายเหตุผลการดำเนินการ (เว้นว่างได้):', '');
        if (inp === null) return;
        note = inp;
      }
      try {
        const res = await postApiRequest({
          action: 'updateMeetingActionItemStatus',
          actionId: actionId,
          newStatus: newStatus,
          progressNote: note,
          callerEmpId: getMobMeetEmpId_()
        });
        if (res && res.status === 'success') {
          showToast(res.message || 'อัปเดตสถานะแล้ว');
          await loadMobileMeetingActions();
        } else {
          showToast((res && res.message) || 'อัปเดตไม่สำเร็จ', 'error');
        }
      } catch (err) {
        showToast('เกิดข้อผิดพลาด: ' + err.message, 'error');
      }
    }

    // -------------------------------------------------------------------------
    // MOBILE MINUTES STUDIO (TABLETOP VOICE + WAKE LOCK + WHITEBOARD + AI)
    // -------------------------------------------------------------------------
    async function openMobileMinutesForAppt(apptNo, minutesNo) {
      if (minutesNo) {
        await openMobileMinutesByNo(minutesNo);
        return;
      }
      try {
        const res = await postApiRequest({
          action: 'getMeetingAppointmentDetails',
          appointmentNo: apptNo
        });
        if (res && res.status === 'success' && res.data) {
          openMobileMinutesStudioModal({ fromDetail: res.data });
        } else {
          showToast((res && res.message) || 'ไม่พบข้อมูลนัดหมาย', 'error');
        }
      } catch (err) {
        showToast('เกิดข้อผิดพลาด: ' + err.message, 'error');
      }
    }

    function extractMobDateYmd_(val) {
      if (!val) return '';
      const s = String(val).trim();
      const iso = s.match(/(\d{4}-\d{2}-\d{2})/);
      if (iso) return iso[1];
      const dmy = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
      if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
      return s.replace(/\s+00:00:00$/, '').trim();
    }

    function extractMobTimeHm_(val) {
      if (!val) return '';
      const s = String(val).trim()
        .replace(/^\d{4}-\d{2}-\d{2}[T\s]+/, '')
        .replace(/^\d{2}\/\d{2}\/\d{4}\s+/, '');
      const m = s.match(/(\d{1,2}):(\d{2})/);
      return m ? `${String(m[1]).padStart(2, '0')}:${m[2]}` : '';
    }

    function canMobUserEditMinutes_(m) {
      if (!m || !m.minutesNo) return true;
      const myEmp = getMobMeetEmpId_().toUpperCase();
      const u = state.currentUser || {};
      const role = String(u.role || '').toUpperCase();
      if (role === 'SUPER_ADMIN' || role === 'ADMIN' || u.isSuperAdmin === true || u.isSuperAdmin === 'TRUE') return true;
      if (myEmp && m.recorderId && String(m.recorderId).trim().toUpperCase() === myEmp) return true;
      if (myEmp && m.organizerId && String(m.organizerId).trim().toUpperCase() === myEmp) return true;
      return false;
    }

    async function openMobileMinutesByNo(minutesNo, forceEdit) {
      try {
        const res = await postApiRequest({
          action: 'getMeetingMinutesDetail',
          minutesNo: minutesNo,
          callerEmpId: getMobMeetEmpId_()
        });
        if (res && res.status === 'success' && res.data) {
          const m = res.data.minutes || {};
          const st = String(m.status || 'DRAFT').toUpperCase();
          if (!forceEdit && (st === 'PUBLISHED' || !canMobUserEditMinutes_(m))) {
            openMobileMinutesReaderModal(res.data);
          } else {
            openMobileMinutesStudioModal({ existingDetail: res.data });
          }
        } else {
          showToast((res && res.message) || 'ไม่สามารถเปิดบันทึกนี้ได้', 'error');
        }
      } catch (err) {
        showToast('เกิดข้อผิดพลาด: ' + err.message, 'error');
      }
    }

    function openMobileMinutesReaderModal(detailData) {
      MobileMeetingState._readerDetail = detailData;
      MobileMeetingState._readerLang = 'TH';
      const modal = document.getElementById('modalMobileMinutesReader');
      if (!modal) {
        openMobileMinutesStudioModal({ existingDetail: detailData });
        return;
      }
      modal.classList.remove('hidden');

      const m = detailData.minutes || {};
      const actions = detailData.actionItems || [];
      const timeline = detailData.seriesTimeline || [];

      document.getElementById('mobReaderBadgeNo').innerText = m.minutesNo || '-';
      document.getElementById('mobReaderBadgeSeries').innerText = `ครั้งที่ ${m.sessionNo || 1}`;
      document.getElementById('mobReaderBadgeStatus').innerText = m.status || 'PUBLISHED';
      document.getElementById('mobReaderApptLabel').innerText = m.appointmentNo ? `เชื่อมโยงนัดหมาย: ${m.appointmentNo}` : 'การประชุมด่วนนอกตาราง';
      document.getElementById('mobReaderTitle').innerText = m.title || '-';

      const mDate = extractMobDateYmd_(m.meetingDate) || '-';
      const sTime = extractMobTimeHm_(m.startTime) || '-';
      const eTime = extractMobTimeHm_(m.endTime) || '-';
      document.getElementById('mobReaderMeta').innerHTML = `
        <div>📅 ${escMobMeet_(mDate)} (${escMobMeet_(sTime)} - ${escMobMeet_(eTime)} น.) • 📍 ${escMobMeet_(m.location || '-')}</div>
        <div>👤 ผู้จัด: ${escMobMeet_(m.organizerName || '-')} (${escMobMeet_(m.organizerDept || '-')}) • ✍️ ผู้จด: ${escMobMeet_(m.recorderName || m.organizerName || '-')}</div>
      `;

      const attList = m.attendeesActual || [];
      const extList = m.externalParties || [];
      let attHtml =
        `<span class="font-bold text-slate-700">👥 ผู้เข้าร่วม (${attList.length}):</span> ` +
        (attList.length > 0 ? attList.map(a => escMobMeet_(typeof a === 'string' ? a : (a.employeeName || a.name || a.employeeId))).join(', ') : '-');
      if (extList.length > 0) {
        attHtml += `<div class="mt-1.5 text-[11px] text-purple-800 bg-purple-50 border border-purple-200 rounded-xl px-2 py-1"><span class="font-bold">🏢 บริษัทภายนอก (${extList.length}):</span> ${extList.map(ep => escMobMeet_(ep.partyName || ep.name)).join(', ')}</div>`;
      }
      document.getElementById('mobReaderAttendees').innerHTML = attHtml;

      const ptBox = document.getElementById('mobReaderPartsTags');
      if (ptBox) {
        if (m.extractedPartCodes || m.tags) {
          ptBox.classList.remove('hidden');
          let h = '';
          if (m.extractedPartCodes) h += m.extractedPartCodes.split(',').map(s => s.trim()).filter(Boolean).map(p => `<span class="px-2 py-0.5 rounded bg-sky-50 text-sky-800 border border-sky-200 font-mono text-[10px]">🔩 ${escMobMeet_(p)}</span>`).join('');
          if (m.tags) h += m.tags.split(',').map(s => s.trim()).filter(Boolean).map(t => `<span class="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px]">🏷️ ${escMobMeet_(t)}</span>`).join('');
          ptBox.innerHTML = h;
        } else {
          ptBox.classList.add('hidden');
          ptBox.innerHTML = '';
        }
      }

      const sBar = document.getElementById('mobReaderSeriesBar');
      const sChips = document.getElementById('mobReaderSeriesChips');
      if (sBar && sChips) {
        if (timeline.length <= 1) {
          sBar.classList.add('hidden');
        } else {
          sBar.classList.remove('hidden');
          sChips.innerHTML = timeline.map(item => {
            const cls = item.isCurrent ? 'bg-indigo-600 text-white border-indigo-700' : 'bg-white text-indigo-800 border-indigo-200';
            const clk = item.minutesNo ? `onclick="openMobileMinutesByNo('${escMobMeet_(item.minutesNo)}')"` : '';
            return `<button type="button" ${clk} class="px-2 py-1 rounded-lg border text-[10px] font-bold ${cls}">Ep.${item.sessionNo} (${escMobMeet_(extractMobDateYmd_(item.meetingDate))})</button>`;
          }).join(' <span class="text-indigo-400 self-center">→</span> ');
        }
      }

      switchMobileReaderLang('TH');

      const agSec = document.getElementById('mobReaderAgendasSec');
      const agList = document.getElementById('mobReaderAgendasList');
      const agendas = m.agendas || [];
      if (agSec && agList) {
        if (agendas.length === 0) {
          agSec.classList.add('hidden');
        } else {
          agSec.classList.remove('hidden');
          agList.innerHTML = agendas.map((ag, i) => `
            <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <div class="flex items-center justify-between gap-1">
                <span class="font-bold text-slate-800">${i + 1}. ${escMobMeet_(ag.title)}</span>
                <span class="px-1.5 py-0.5 rounded text-[10px] font-bold ${ag.status === 'CARRY_OVER' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}">${ag.status === 'CARRY_OVER' ? '🔁 ยกยอด' : '✓ ปิดวาระ'}</span>
              </div>
              ${ag.discussion ? `<div class="text-[11px] text-slate-600">หารือ: ${escMobMeet_(ag.discussion)}</div>` : ''}
              ${ag.resolution ? `<div class="text-[11px] font-semibold text-teal-800">มติ: ${escMobMeet_(ag.resolution)}</div>` : ''}
            </div>
          `).join('');
        }
      }

      const actList = document.getElementById('mobReaderActionsList');
      if (actList) {
        if (actions.length === 0) {
          actList.innerHTML = '<div class="text-[11px] text-slate-400 text-center py-2">- ไม่มีงานมอบหมายเพิ่มเติม -</div>';
        } else {
          const myEmp = getMobMeetEmpId_().toUpperCase();
          actList.innerHTML = actions.map((a, i) => {
            const st = String(a.status || 'OPEN').toUpperCase();
            const due = extractMobDateYmd_(a.dueDate) || '-';
            const canAct = a.actionId && ((myEmp && String(a.assigneeEmpId || '').toUpperCase() === myEmp) || canMobUserEditMinutes_(m));
            return `
              <div class="p-2.5 rounded-xl bg-sky-50/50 border border-sky-200 space-y-1.5">
                <div class="flex items-start justify-between gap-2">
                  <div class="font-bold text-slate-800">${i + 1}. ${escMobMeet_(a.taskDescription)}</div>
                  <span class="px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 ${st === 'DONE' ? 'bg-emerald-100 text-emerald-800' : (st === 'IN_PROGRESS' ? 'bg-sky-100 text-sky-800' : 'bg-amber-100 text-amber-800')}">${escMobMeet_(st)}</span>
                </div>
                <div class="text-[11px] text-slate-600">
                  ${a.externalOwnerParty ? `<span class="inline-block px-1.5 py-0.5 rounded bg-purple-100 text-purple-800 font-bold mr-1">🏢 ${escMobMeet_(a.externalOwnerParty)}</span>` : ''}
                  👤 ${a.externalOwnerParty ? 'PIC: ' : ''}${escMobMeet_(a.assigneeName || a.assigneeEmpId || '-')} • 📅 ส่ง: ${escMobMeet_(due)}
                </div>
                ${canAct && st !== 'DONE' ? `
                  <div class="flex gap-1.5 pt-0.5">
                    ${st === 'OPEN' ? `<button type="button" onclick="quickUpdateMobReaderAction('${escMobMeet_(a.actionId)}', 'IN_PROGRESS')" class="flex-1 py-1 rounded-lg bg-sky-100 text-sky-800 text-[10px] font-bold">🔵 กำลังทำ</button>` : ''}
                    <button type="button" onclick="quickUpdateMobReaderAction('${escMobMeet_(a.actionId)}', 'DONE')" class="flex-1 py-1 rounded-lg bg-emerald-600 text-white text-[10px] font-bold">✓ ปิดงาน</button>
                  </div>
                ` : ''}
              </div>
            `;
          }).join('');
        }
      }

      const medSec = document.getElementById('mobReaderMediaSec');
      const medBody = document.getElementById('mobReaderMediaBody');
      const wbs = (m.whiteboardUrls || []).filter(Boolean);
      if (medSec && medBody) {
        if (!m.audioUrl && wbs.length === 0) {
          medSec.classList.add('hidden');
        } else {
          medSec.classList.remove('hidden');
          let mh = '';
          if (m.audioUrl) mh += `<div><a href="${escMobMeet_(m.audioUrl)}" target="_blank" class="inline-block px-3 py-1.5 rounded-xl bg-teal-50 text-teal-800 border border-teal-200 font-bold text-[11px]">🔊 เปิดฟังไฟล์เสียง ↗</a></div>`;
          if (wbs.length > 0) mh += `<div class="flex flex-wrap gap-2">${wbs.map(u => `<a href="${escMobMeet_(typeof u === 'string' ? u : (u.url || u.thumbnailUrl))}" target="_blank"><img src="${escMobMeet_(typeof u === 'string' ? u : (u.thumbnailUrl || u.url))}" class="h-20 w-20 object-cover rounded-xl border border-slate-200"></a>`).join('')}</div>`;
          medBody.innerHTML = mh;
        }
      }

      const canEdit = canMobUserEditMinutes_(m);
      const spkSec = document.getElementById('mobReaderSpeakerLogSec');
      const spkBody = document.getElementById('mobReaderSpeakerLogBody');
      const spkLog = (detailData.canViewSpeakerLog || m.canViewSpeakerLog) ? (m.speakerLog || []) : [];
      if (spkSec && spkBody) {
        if (spkLog.length === 0) {
          spkSec.classList.add('hidden');
        } else {
          spkSec.classList.remove('hidden');
          spkBody.innerHTML = spkLog.map(sp => `
            <div class="p-2 rounded-xl bg-white border border-purple-200/80 space-y-0.5">
              <div class="flex items-center justify-between text-[10px]">
                <span class="font-bold text-purple-800">${escMobMeet_(sp.speakerLabel || sp.speakerKey || 'ผู้พูด')}</span>
                <span class="font-mono text-slate-400">[${escMobMeet_(sp.timeHm || sp.elapsed || '-')}]</span>
              </div>
              <div class="text-slate-800">${escMobMeet_(sp.srcText || '')}</div>
              ${sp.outText ? `<div class="text-indigo-700 text-[10px]">🌐 ${escMobMeet_(sp.outText)}</div>` : ''}
            </div>
          `).join('');
        }
      }

      const btnEdit = document.getElementById('btnMobReaderEdit');
      const btnFollow = document.getElementById('btnMobReaderFollowUp');
      if (btnEdit) btnEdit.classList.toggle('hidden', !canEdit);
      if (btnFollow) btnFollow.classList.toggle('hidden', !m.minutesNo || !canEdit);
    }

    function closeMobileMinutesReaderModal() {
      const modal = document.getElementById('modalMobileMinutesReader');
      if (modal) modal.classList.add('hidden');
    }

    function switchMobileReaderLang(lang) {
      MobileMeetingState._readerLang = lang;
      const m = (MobileMeetingState._readerDetail && MobileMeetingState._readerDetail.minutes) || {};
      const tTh = document.getElementById('mobReaderTabTh');
      const tJa = document.getElementById('mobReaderTabJa');
      const tEn = document.getElementById('mobReaderTabEn');
      if (tTh) tTh.className = lang === 'TH' ? 'px-2.5 py-1 rounded-lg bg-white text-teal-700 shadow-2xs' : 'px-2.5 py-1 rounded-lg text-slate-500';
      if (tJa) tJa.className = lang === 'JA' ? 'px-2.5 py-1 rounded-lg bg-white text-indigo-700 shadow-2xs' : 'px-2.5 py-1 rounded-lg text-slate-500';
      if (tEn) tEn.className = lang === 'EN' ? 'px-2.5 py-1 rounded-lg bg-white text-sky-700 shadow-2xs' : 'px-2.5 py-1 rounded-lg text-slate-500';

      const box = document.getElementById('mobReaderSummaryBox');
      if (box) {
        const txt = lang === 'JA' ? (m.summaryJa || '') : (lang === 'EN' ? (m.summaryEn || '') : (m.summaryTh || ''));
        box.innerText = txt.trim() || (lang === 'TH' ? '- ยังไม่มีสรุปสาระสำคัญ -' : '- ยังไม่มีคำแปลในภาษานี้ -');
      }
    }

    function editMobileMinutesFromReader() {
      const detail = MobileMeetingState._readerDetail;
      closeMobileMinutesReaderModal();
      if (detail) openMobileMinutesStudioModal({ existingDetail: detail });
    }

    async function followUpMobileFromReader() {
      const m = (MobileMeetingState._readerDetail && MobileMeetingState._readerDetail.minutes) || {};
      if (!m.minutesNo) return;
      closeMobileMinutesReaderModal();
      MobileMeetingState.studio.minutesNo = m.minutesNo;
      await triggerMobileFollowUpMeeting();
    }

    async function quickUpdateMobReaderAction(actionId, newStatus) {
      await updateMobileMeetingActionStatus(actionId, newStatus);
      const m = (MobileMeetingState._readerDetail && MobileMeetingState._readerDetail.minutes) || {};
      if (m.minutesNo) {
        await openMobileMinutesByNo(m.minutesNo);
      }
    }

    window.openMobileMinutesReaderModal = openMobileMinutesReaderModal;
    window.closeMobileMinutesReaderModal = closeMobileMinutesReaderModal;
    window.switchMobileReaderLang = switchMobileReaderLang;
    window.editMobileMinutesFromReader = editMobileMinutesFromReader;
    window.followUpMobileFromReader = followUpMobileFromReader;
    window.quickUpdateMobReaderAction = quickUpdateMobReaderAction;

    function openMobileMinutesStudioModal(options) {
      const opts = options || {};
      stopMobileMeetingLiveMic();
      if (typeof stopMobileLiveTranslate === 'function') stopMobileLiveTranslate();
      const mobTrFeed = document.getElementById('mobLiveTranslateFeed');
      if (mobTrFeed) { mobTrFeed.innerHTML = ''; mobTrFeed.classList.add('hidden'); }
      const mobTrInt = document.getElementById('mobLiveTranslateInterim');
      if (mobTrInt) { mobTrInt.innerText = ''; mobTrInt.classList.add('hidden'); }
      ensureMobileMeetingInitialData_();

      const modal = document.getElementById('modalMobileMinutesStudio');
      if (!modal) return;
      modal.classList.remove('hidden');

      const st = MobileMeetingState.studio;
      const myEmpId = getMobMeetEmpId_();
      const myName = state.currentUser ? (state.currentUser.fullName || myEmpId) : myEmpId;
      const myDept = state.currentUser ? (state.currentUser.department || '') : '';
      const now = new Date();
      const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

      st.actualAttendees.clear();
      st.externalParties = [];
      st.speakerLog = [];
      st.canViewSpeakerLog = true;
      st.agendas = [];
      st.actionItems = [];
      st.whiteboardItems = [];
      st.audioUrl = '';
      st.audioFileName = '';
      st.recordedAudioBlob = null;
      st.recordedAudioMime = '';
      st.previousContextSummary = '';

      const chk = document.getElementById('chkMobSaveAudioDrive');
      if (chk) chk.checked = false;
      const audLink = document.getElementById('mobSavedAudioLink');
      if (audLink) { audLink.innerHTML = ''; audLink.classList.add('hidden'); }
      const audSt = document.getElementById('mobAudioUploadStatus');
      if (audSt) { audSt.innerText = ''; audSt.classList.add('hidden'); }

      let timeline = [];
      if (opts.existingDetail && opts.existingDetail.minutes) {
        const m = opts.existingDetail.minutes;
        st.minutesNo = m.minutesNo || '';
        st.appointmentNo = m.appointmentNo || '';
        st.seriesId = m.seriesId || '';
        st.sessionNo = m.sessionNo || 1;
        st.parentMinutesNo = m.parentMinutesNo || '';
        st.organizerId = m.organizerId || '';
        st.organizerName = m.organizerName || '';
        st.organizerDept = m.organizerDept || '';
        st.status = m.status || 'DRAFT';

        document.getElementById('mobMinTitle').value = m.title || '';
        document.getElementById('mobMinDate').value = extractMobDateYmd_(m.meetingDate) || todayIso;
        document.getElementById('mobMinStart').value = extractMobTimeHm_(m.startTime) || '09:00';
        document.getElementById('mobMinEnd').value = extractMobTimeHm_(m.endTime) || '10:00';
        document.getElementById('mobMinLocation').value = m.location || '';
        document.getElementById('mobMinVisibility').value = m.visibility || 'ATTENDEES_ONLY';
        document.getElementById('mobMinRawNotes').value = m.rawNotes || '';
        document.getElementById('mobMinTranscript').value = m.transcriptText || '';
        document.getElementById('mobMinSummaryTh').value = m.summaryTh || '';
        document.getElementById('mobMinSummaryJa').value = m.summaryJa || '';
        document.getElementById('mobMinSummaryEn').value = m.summaryEn || '';
        document.getElementById('mobMinPartCodes').value = m.extractedPartCodes || '';
        document.getElementById('mobMinTags').value = m.tags || '';

        (m.attendeesActual || []).forEach(a => {
          const code = (typeof a === 'string') ? a : (a.employeeId || a.code || '');
          if (code) st.actualAttendees.set(code, { code: code, name: (a.employeeName || a.name || code), dept: (a.department || a.dept || '') });
        });
        st.agendas = Array.isArray(m.agendas) ? JSON.parse(JSON.stringify(m.agendas)) : [];
        st.externalParties = Array.isArray(m.externalParties) ? JSON.parse(JSON.stringify(m.externalParties)) : [];
        st.speakerLog = Array.isArray(m.speakerLog) ? JSON.parse(JSON.stringify(m.speakerLog)) : [];
        st.canViewSpeakerLog = Boolean(opts.existingDetail.canViewSpeakerLog || m.canViewSpeakerLog);
        st.actionItems = Array.isArray(opts.existingDetail.actionItems)
          ? opts.existingDetail.actionItems.map(a => Object.assign({}, a, { dueDate: extractMobDateYmd_(a.dueDate) }))
          : [];
        st.whiteboardItems = (m.whiteboardUrls || []).map(u => (typeof u === 'string' ? { url: u, thumbnailUrl: u, base64: '' } : u));
        if (m.audioUrl) {
          st.audioUrl = m.audioUrl;
          st.audioFileName = m.audioFileName || 'ไฟล์เสียงประชุม';
          if (audLink) {
            audLink.innerHTML = `<a href="${escMobMeet_(m.audioUrl)}" target="_blank" class="text-teal-300 underline font-bold">🔊 เปิดฟังไฟล์เสียง (${escMobMeet_(st.audioFileName)}) ↗</a>`;
            audLink.classList.remove('hidden');
          }
        }
        timeline = opts.existingDetail.seriesTimeline || [];
      } else if (opts.fromDetail && opts.fromDetail.appointment) {
        const app = opts.fromDetail.appointment;
        const atts = opts.fromDetail.attendees || {};
        st.minutesNo = '';
        st.appointmentNo = app.appointmentNo || '';
        st.seriesId = app.seriesId || '';
        st.sessionNo = app.sessionNo || 1;
        st.parentMinutesNo = '';
        st.organizerId = app.organizerId || myEmpId;
        st.organizerName = app.organizerName || myName;
        st.organizerDept = app.organizerDept || myDept;
        st.status = 'DRAFT';

        const sParts = String(app.startDateTime || '').replace('T', ' ').split(' ');
        const eParts = String(app.endDateTime || '').replace('T', ' ').split(' ');
        document.getElementById('mobMinTitle').value = app.title || '';
        document.getElementById('mobMinDate').value = extractMobDateYmd_(app.startDateTime) || todayIso;
        document.getElementById('mobMinStart').value = extractMobTimeHm_(app.startDateTime) || '09:00';
        document.getElementById('mobMinEnd').value = extractMobTimeHm_(app.endDateTime) || '10:00';
        document.getElementById('mobMinLocation').value = app.location || '';
        document.getElementById('mobMinVisibility').value = 'ATTENDEES_ONLY';
        document.getElementById('mobMinRawNotes').value = app.description || '';
        document.getElementById('mobMinTranscript').value = '';
        document.getElementById('mobMinSummaryTh').value = '';
        document.getElementById('mobMinSummaryJa').value = '';
        document.getElementById('mobMinSummaryEn').value = '';
        document.getElementById('mobMinPartCodes').value = '';
        document.getElementById('mobMinTags').value = '';

        const seedAtts = (atts.accepted && atts.accepted.length > 0) ? atts.accepted : (atts.all || []);
        seedAtts.forEach(a => {
          const code = a.employeeId || a.EmployeeId || '';
          if (code) st.actualAttendees.set(code, { code: code, name: a.employeeName || a.EmployeeName || code, dept: a.department || a.Department || '' });
        });
        if (app.parentAppointmentNo) {
          postApiRequest({ action: 'getMeetingMinutesDetail', appointmentNo: app.parentAppointmentNo, callerEmpId: myEmpId }).then(pRes => {
            if (pRes && pRes.status === 'success' && pRes.data && pRes.data.minutes) {
              const pm = pRes.data.minutes;
              st.previousContextSummary = `ครั้งที่ ${pm.sessionNo} (${pm.meetingDate}): ${pm.summaryTh || '-'}`;
              const pb = document.getElementById('mobMinPrevContextBox');
              const pt = document.getElementById('mobMinPrevContextText');
              if (pb && pt) { pt.innerText = st.previousContextSummary; pb.classList.remove('hidden'); }
            }
          }).catch(() => {});
        }
      } else {
        st.minutesNo = '';
        st.appointmentNo = '';
        st.seriesId = '';
        st.sessionNo = 1;
        st.parentMinutesNo = '';
        st.organizerId = myEmpId;
        st.organizerName = myName;
        st.organizerDept = myDept;
        st.status = 'DRAFT';

        document.getElementById('mobMinTitle').value = '';
        document.getElementById('mobMinDate').value = todayIso;
        document.getElementById('mobMinStart').value = `${String(now.getHours()).padStart(2, '0')}:00`;
        document.getElementById('mobMinEnd').value = `${String((now.getHours() + 1) % 24).padStart(2, '0')}:00`;
        document.getElementById('mobMinLocation').value = '';
        document.getElementById('mobMinVisibility').value = 'ATTENDEES_ONLY';
        document.getElementById('mobMinRawNotes').value = '';
        document.getElementById('mobMinTranscript').value = '';
        document.getElementById('mobMinSummaryTh').value = '';
        document.getElementById('mobMinSummaryJa').value = '';
        document.getElementById('mobMinSummaryEn').value = '';
        document.getElementById('mobMinPartCodes').value = '';
        document.getElementById('mobMinTags').value = '';
        if (myEmpId) st.actualAttendees.set(myEmpId, { code: myEmpId, name: myName, dept: myDept });
      }

      document.getElementById('mobMinBadgeNo').innerText = st.minutesNo || 'NEW';
      document.getElementById('mobMinBadgeSeries').innerText = `ครั้งที่ ${st.sessionNo || 1}`;
      document.getElementById('mobMinBadgeStatus').innerText = st.status || 'DRAFT';
      document.getElementById('mobMinApptLabel').innerText = st.appointmentNo ? `เชื่อมโยงนัดหมาย: ${st.appointmentNo}` : 'การประชุมด่วนนอกตาราง (Ad-hoc)';

      const btnFollow = document.getElementById('btnMobFollowUpMeeting');
      if (btnFollow) btnFollow.classList.toggle('hidden', !st.minutesNo);
      const prevBox = document.getElementById('mobMinPrevContextBox');
      if (prevBox) prevBox.classList.toggle('hidden', !st.previousContextSummary);

      renderMobileSeriesTimeline_(timeline);
      renderMobileMinutesAttendees_();
      renderMobileMinutesWhiteboard_();
      renderMobileMinutesAgendas_();
      renderMobileMinutesActions_();
      switchMobileMinutesLangTab('TH');
      // Pre-warm Gemini API Key silently so tapping Mic has zero async delay before AudioContext
      getEffectiveMobileGeminiApiKey(false, true).catch(() => {});
    }

    function closeMobileMinutesStudioModal() {
      stopMobileMeetingLiveMic();
      if (typeof stopMobileLiveTranslate === 'function') stopMobileLiveTranslate();
      const modal = document.getElementById('modalMobileMinutesStudio');
      if (modal) modal.classList.add('hidden');
    }

    function renderMobileSeriesTimeline_(timeline) {
      const bar = document.getElementById('mobMinSeriesBar');
      const chips = document.getElementById('mobMinSeriesChips');
      if (!bar || !chips) return;
      if (!Array.isArray(timeline) || timeline.length <= 1) {
        bar.classList.add('hidden');
        return;
      }
      bar.classList.remove('hidden');
      chips.innerHTML = timeline.map(item => {
        const cls = item.isCurrent ? 'bg-indigo-600 text-white border-indigo-700' : 'bg-white text-indigo-800 border-indigo-200';
        const clk = item.minutesNo ? `onclick="openMobileMinutesByNo('${escMobMeet_(item.minutesNo)}')"` : '';
        return `<button type="button" ${clk} class="px-2 py-1 rounded-lg border text-[10px] font-bold ${cls}">Ep.${item.sessionNo} (${escMobMeet_(item.meetingDate)})</button>`;
      }).join(' <span class="text-indigo-400 self-center">→</span> ');
    }

    function renderMobileMinutesAttendees_() {
      const box = document.getElementById('mobMinAttendeesBox');
      const cnt = document.getElementById('mobMinAttendeesCount');
      const list = Array.from(MobileMeetingState.studio.actualAttendees.values());
      if (cnt) cnt.innerText = list.length;
      if (!box) return;
      if (list.length === 0) {
        box.innerHTML = '<span class="text-[11px] text-slate-400">ยังไม่ได้ระบุผู้เข้าประชุม</span>';
        return;
      }
      box.innerHTML = list.map(a => `
        <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-teal-50 border border-teal-200 text-teal-800 text-[11px] font-semibold">
          <span>${escMobMeet_(a.name || a.code)}</span>
          <button type="button" onclick="removeMobileMinutesAttendee('${escMobMeet_(a.code)}')" class="text-rose-500 font-bold">×</button>
        </span>
      `).join('');
    }

    function removeMobileMinutesAttendee(code) {
      MobileMeetingState.studio.actualAttendees.delete(code);
      renderMobileMinutesAttendees_();
    }

    function addMobileMinutesAttendeeFromInput() {
      const inp = document.getElementById('mobMinAddAttendeeInput');
      if (!inp) return;
      const raw = inp.value.trim().toUpperCase();
      if (!raw) return;
      const staff = (MobileMeetingState.initialData && MobileMeetingState.initialData.employees) ? MobileMeetingState.initialData.employees : [];
      const emp = staff.find(e => String(e.code || '').toUpperCase() === raw || String(e.name || '').toUpperCase().includes(raw));
      if (emp) {
        MobileMeetingState.studio.actualAttendees.set(emp.code, { code: emp.code, name: emp.name, dept: emp.dept });
      } else {
        MobileMeetingState.studio.actualAttendees.set(raw, { code: raw, name: raw, dept: '' });
      }
      inp.value = '';
      renderMobileMinutesAttendees_();
    }

    function switchMobileMinutesLangTab(lang) {
      const th = document.getElementById('mobMinSummaryTh');
      const ja = document.getElementById('mobMinSummaryJa');
      const en = document.getElementById('mobMinSummaryEn');
      const bTh = document.getElementById('mobTabLangTh');
      const bJa = document.getElementById('mobTabLangJa');
      const bEn = document.getElementById('mobTabLangEn');
      if (th) th.classList.toggle('hidden', lang !== 'TH');
      if (ja) ja.classList.toggle('hidden', lang !== 'JA');
      if (en) en.classList.toggle('hidden', lang !== 'EN');
      if (bTh) bTh.className = lang === 'TH' ? 'px-2.5 py-1 rounded-lg bg-white text-teal-700 shadow-2xs' : 'px-2.5 py-1 rounded-lg text-slate-500';
      if (bJa) bJa.className = lang === 'JA' ? 'px-2.5 py-1 rounded-lg bg-white text-indigo-700 shadow-2xs' : 'px-2.5 py-1 rounded-lg text-slate-500';
      if (bEn) bEn.className = lang === 'EN' ? 'px-2.5 py-1 rounded-lg bg-white text-sky-700 shadow-2xs' : 'px-2.5 py-1 rounded-lg text-slate-500';
    }

    function renderMobileMinutesAgendas_() {
      const box = document.getElementById('mobMinAgendasList');
      if (!box) return;
      const list = MobileMeetingState.studio.agendas;
      if (list.length === 0) {
        box.innerHTML = '<div class="p-3 text-center text-[11px] text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200">ยังไม่มีวาระ — กด "+ เพิ่มวาระ" หรือให้ AI สกัดให้</div>';
        return;
      }
      box.innerHTML = list.map((ag, idx) => `
        <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
          <div class="flex items-center justify-between gap-1">
            <span class="text-[11px] font-bold text-teal-700">วาระ #${idx + 1}</span>
            <div class="flex items-center gap-1.5">
              <select onchange="MobileMeetingState.studio.agendas[${idx}].status=this.value" class="px-2 py-0.5 rounded-lg border border-slate-200 text-[10px] font-bold bg-white">
                <option value="RESOLVED" ${ag.status !== 'CARRY_OVER' ? 'selected' : ''}>✅ ปิดวาระ</option>
                <option value="CARRY_OVER" ${ag.status === 'CARRY_OVER' ? 'selected' : ''}>⏳ ยกยอดครั้งหน้า</option>
              </select>
              <button type="button" onclick="MobileMeetingState.studio.agendas.splice(${idx},1);renderMobileMinutesAgendas_();" class="text-rose-500 font-bold text-xs px-1">×</button>
            </div>
          </div>
          <input type="text" value="${escMobMeet_(ag.title)}" oninput="MobileMeetingState.studio.agendas[${idx}].title=this.value" placeholder="หัวข้อวาระ..." class="w-full px-2 py-1.5 rounded-lg border border-slate-200 text-xs font-bold bg-white outline-none">
          <textarea rows="2" oninput="MobileMeetingState.studio.agendas[${idx}].resolution=this.value" placeholder="มติ / ข้อสรุป..." class="w-full px-2 py-1.5 rounded-lg border border-slate-200 text-xs bg-white outline-none">${escMobMeet_(ag.resolution || ag.discussion || '')}</textarea>
        </div>
      `).join('');
    }

    function addMobileMinutesAgenda() {
      const list = MobileMeetingState.studio.agendas;
      list.push({ agendaNo: list.length + 1, title: '', discussion: '', resolution: '', status: 'RESOLVED' });
      renderMobileMinutesAgendas_();
    }

    function renderMobileMinutesActions_() {
      const box = document.getElementById('mobMinActionsList');
      if (!box) return;
      const list = MobileMeetingState.studio.actionItems;
      if (list.length === 0) {
        box.innerHTML = '<div class="p-3 text-center text-[11px] text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200">ยังไม่มีงานมอบหมาย</div>';
        return;
      }
      box.innerHTML = list.map((act, idx) => `
        <div class="p-2.5 rounded-xl bg-sky-50/60 border border-sky-200 space-y-1.5">
          <div class="flex items-center gap-1.5">
            <input type="text" value="${escMobMeet_(act.taskDescription)}" oninput="MobileMeetingState.studio.actionItems[${idx}].taskDescription=this.value" placeholder="งานที่ต้องทำ..." class="flex-1 px-2 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold bg-white outline-none">
            <button type="button" onclick="MobileMeetingState.studio.actionItems.splice(${idx},1);renderMobileMinutesActions_();" class="text-rose-500 font-bold px-1">×</button>
          </div>
          <div class="grid grid-cols-3 gap-1.5">
            <input type="text" list="mobMeetEmpDatalist" value="${escMobMeet_(act.assigneeEmpId || '')}" oninput="MobileMeetingState.studio.actionItems[${idx}].assigneeEmpId=this.value.toUpperCase()" placeholder="รหัสพนักงาน" class="px-2 py-1 rounded-lg border border-slate-200 text-[11px] bg-white outline-none">
            <input type="date" value="${escMobMeet_(act.dueDate || '')}" oninput="MobileMeetingState.studio.actionItems[${idx}].dueDate=this.value" class="px-1.5 py-1 rounded-lg border border-slate-200 text-[11px] bg-white outline-none">
            <select onchange="MobileMeetingState.studio.actionItems[${idx}].status=this.value" class="px-1.5 py-1 rounded-lg border border-slate-200 text-[11px] font-bold bg-white">
              <option value="OPEN" ${act.status === 'OPEN' || !act.status ? 'selected' : ''}>OPEN</option>
              <option value="IN_PROGRESS" ${act.status === 'IN_PROGRESS' ? 'selected' : ''}>กำลังทำ</option>
              <option value="DONE" ${act.status === 'DONE' ? 'selected' : ''}>DONE</option>
            </select>
          </div>
        </div>
      `).join('');
    }

    function addMobileMinutesActionItem() {
      MobileMeetingState.studio.actionItems.push({
        actionId: '',
        taskDescription: '',
        assigneeEmpId: '',
        assigneeName: '',
        dueDate: '',
        status: 'OPEN'
      });
      renderMobileMinutesActions_();
    }

    // -------------------------------------------------------------------------
    // MOBILE WAKE LOCK + LIVE TRANSCRIBE (gemini-3.5-transcribe-live) + AUDIO/PHOTO
    // -------------------------------------------------------------------------
    function float32ToPcm16Base64Mob_(float32Arr, inputSampleRate) {
      const targetRate = 16000;
      let samples = float32Arr;
      if (inputSampleRate && inputSampleRate !== targetRate) {
        const ratio = inputSampleRate / targetRate;
        const newLen = Math.floor(float32Arr.length / ratio);
        samples = new Float32Array(newLen);
        for (let i = 0; i < newLen; i++) {
          const start = Math.floor(i * ratio);
          const end = Math.min(float32Arr.length, Math.max(start + 1, Math.floor((i + 1) * ratio)));
          let acc = 0;
          for (let j = start; j < end; j++) acc += float32Arr[j];
          samples[i] = acc / (end - start);
        }
      }
      const buffer = new ArrayBuffer(samples.length * 2);
      const view = new DataView(buffer);
      for (let i = 0; i < samples.length; i++) {
        const s = Math.max(-1, Math.min(1, samples[i]));
        view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
      }
      const bytes = new Uint8Array(buffer);
      let binary = '';
      for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
      return btoa(binary);
    }

    function calcMobAudioRms_(float32Arr) {
      let sumSq = 0;
      for (let i = 0; i < float32Arr.length; i++) sumSq += float32Arr[i] * float32Arr[i];
      return Math.sqrt(sumSq / Math.max(1, float32Arr.length));
    }

    function buildMobInterpreterPrompt_(targetLang) {
      if (targetLang === 'auto_th_ja') {
        return 'You are a strict real-time two-way simultaneous interpreter placed in the center of a Thai-Japanese manufacturing meeting. AUTOMATIC TWO-WAY RULE: When the speaker speaks THAI, translate directly into polite business JAPANESE (日本語 / 丁寧語). When the speaker speaks JAPANESE, translate directly into polite THAI. If spoken in English, translate into polite Thai. Output ONLY the opposite-language translation, never converse, never repeat the source language, and stay completely silent on noise or silence.';
      }
      const targetName = targetLang === 'ja'
        ? 'natural polite Japanese (日本語 / 丁寧語 suitable for factory meetings)'
        : (targetLang === 'th' ? 'natural polite Thai' : 'clear professional English');
      return `You are a strict simultaneous meeting interpreter for a Thai-Japanese factory. Incoming speech is Thai, Japanese, or English. ONLY translate what the speaker said into ${targetName}. Never chat, never answer questions, and on silence or background noise stay completely silent.`;
    }

    function isMobAiSpeakerPlaying_() {
      const tr = getMobileTranslatorState_();
      const chkVoice = document.getElementById('chkMobTranslateVoiceOut');
      if (chkVoice && !chkVoice.checked) return false;
      if (tr.activeSources && tr.activeSources.length > 0) return true;
      if (tr.outputCtx && tr.nextPlayTime > tr.outputCtx.currentTime) return true;
      if (tr.lastSpeakerEndedAt && (Date.now() - tr.lastSpeakerEndedAt) < 450) return true;
      return false;
    }

    function connectMobileLiveTranscribeWs_(apiKey, overrideModel) {
      const st = MobileMeetingState.studio;
      if (!apiKey || typeof WebSocket === 'undefined') return;
      try {
        if (st.liveWs) {
          try {
            st.liveWs._manualSwitch = true;
            st.liveWs.close();
          } catch (e) {}
        }
        st.wsSetupDone = false;
        st.pendingTranscribeText = '';
        const targetModel = overrideModel || 'models/gemini-3.5-transcribe-live';
        const isFallbackLive = targetModel.indexOf('gemini-3.8-live') !== -1;

        const ws = new WebSocket(`wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(apiKey)}`);
        st.liveWs = ws;

        ws.onopen = function() {
          if (isFallbackLive) {
            ws.send(JSON.stringify({
              setup: {
                model: 'models/gemini-3.8-live',
                generationConfig: { responseModalities: ['AUDIO'] },
                systemInstruction: {
                  parts: [{ text: 'You are a silent meeting transcription listener. Do not speak; remain silent.' }]
                },
                inputAudioTranscription: {}
              }
            }));
          } else {
            ws.send(JSON.stringify({
              setup: {
                model: targetModel,
                generationConfig: { responseModalities: ['TEXT'] },
                inputAudioTranscription: { mode: 'smart' }
              }
            }));
          }
          const sEl = document.getElementById('mobLiveMicStatus');
          if (sEl) sEl.innerText = '🔄 กำลังเชื่อมต่อไมค์รับเสียงสด...';
        };

        ws.onmessage = async function(ev) {
          try {
            const rawText = (typeof ev.data === 'string')
              ? ev.data
              : (ev.data && typeof ev.data.text === 'function' ? await ev.data.text() : '');
            if (!rawText) return;
            const msg = JSON.parse(rawText);
            if (msg.setupComplete !== undefined) {
              st.wsSetupDone = true;
              const sEl = document.getElementById('mobLiveMicStatus');
              if (sEl) sEl.innerText = '🟢 กำลังฟังสดและแกะคำพูดอัตโนมัติ...';
            }
            const sc = msg && msg.serverContent;
            if (!sc) return;
            const interim = sc.interimInputTranscription && sc.interimInputTranscription.text;
            const finalTxt = sc.inputTranscription && sc.inputTranscription.text;
            const ib = document.getElementById('mobLiveInterimBox');

            if (isFallbackLive) {
              if (finalTxt) st.pendingTranscribeText += finalTxt;
              const preview = (st.pendingTranscribeText || interim || '').trim();
              if (preview && ib) {
                ib.classList.remove('hidden');
                ib.innerText = '👂 กำลังฟัง: ' + preview;
              }
              if (sc.turnComplete && st.pendingTranscribeText.trim()) {
                if (ib) ib.classList.add('hidden');
                const ta = document.getElementById('mobMinTranscript');
                if (ta) {
                  ta.value = (ta.value ? ta.value.trim() + '\n' : '') + st.pendingTranscribeText.trim();
                  ta.scrollTop = ta.scrollHeight;
                }
                st.pendingTranscribeText = '';
              }
            } else {
              if (interim && ib) {
                ib.classList.remove('hidden');
                ib.innerText = '👂 กำลังฟัง: ' + interim;
              }
              if (finalTxt && finalTxt.trim()) {
                if (ib) ib.classList.add('hidden');
                const ta = document.getElementById('mobMinTranscript');
                if (ta) {
                  ta.value = (ta.value ? ta.value.trim() + '\n' : '') + finalTxt.trim();
                  ta.scrollTop = ta.scrollHeight;
                }
              }
            }
          } catch (e) {}
        };

        ws.onclose = function() {
          if (!ws._manualSwitch && st.isRecording && !st.wsSetupDone && !st.transcribeFallbackUsed) {
            st.transcribeFallbackUsed = true;
            connectMobileLiveTranscribeWs_(apiKey, 'models/gemini-3.8-live');
          }
        };

        ws.onerror = function() {
          const sEl = document.getElementById('mobLiveMicStatus');
          if (sEl && st.isRecording) sEl.innerText = '🎙️ กำลังอัดเสียง (พร้อมถอดเสียงอัตโนมัติหลังหยุด)';
        };
      } catch (err) {}
    }

    function toggleMobileMeetingLiveMic() {
      if (MobileMeetingState.studio.isRecording) stopMobileMeetingLiveMic();
      else startMobileMeetingLiveMic();
    }

    async function startMobileMeetingLiveMic() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        showToast('อุปกรณ์นี้ไม่รองรับการอัดเสียงจากไมโครโฟน', 'error');
        return;
      }
      if (typeof stopMobileLiveTranslate === 'function') stopMobileLiveTranslate();

      // Synchronously create & unlock AudioContext inside tap handler BEFORE awaits (iOS/LINE WebView guardrail)
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      let unlockedCtx = null;
      try {
        if (AudioCtx) {
          unlockedCtx = new AudioCtx();
          if (unlockedCtx.state === 'suspended') unlockedCtx.resume().catch(() => {});
        }
      } catch (e) { unlockedCtx = null; }

      const apiKey = await getEffectiveMobileGeminiApiKey();
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const st = MobileMeetingState.studio;
        st.isRecording = true;
        st.liveStream = stream;
        st.recSeconds = 0;
        st.mediaChunks = [];
        st.recordedAudioBlob = null;
        st.wsSetupDone = false;
        st.transcribeFallbackUsed = false;
        st.pendingTranscribeText = '';
        st._autoTranscribingPromise = null;
        st._mrStopPromise = new Promise(resolve => { st._mrStopResolver = resolve; });

        // Request Screen Wake Lock so mobile screen stays awake on meeting table
        if (navigator.wakeLock && typeof navigator.wakeLock.request === 'function') {
          try {
            st.wakeLockSentinel = await navigator.wakeLock.request('screen');
          } catch (wlErr) {}
        }

        const btn = document.getElementById('btnMobLiveMic');
        const lbl = document.getElementById('mobLiveMicLabel');
        const timerEl = document.getElementById('mobLiveMicTimer');
        const sEl = document.getElementById('mobLiveMicStatus');
        const audSt = document.getElementById('mobAudioUploadStatus');
        if (audSt) { audSt.innerText = ''; audSt.classList.add('hidden'); }
        if (btn) btn.className = 'w-full py-3 px-4 rounded-2xl bg-slate-700 text-white font-bold text-xs shadow-md flex items-center justify-center gap-2 animate-pulse transition';
        if (lbl) lbl.innerText = '⏹️ หยุดฟัง & หยุดอัดเสียง';
        if (timerEl) { timerEl.classList.remove('hidden'); timerEl.innerText = '00:00'; }
        if (sEl) sEl.innerText = '🔴 กำลังอัดเสียง (ล็อกหน้าจอไม่ให้ดับอัตโนมัติ)';

        st.recTimer = setInterval(() => {
          st.recSeconds++;
          if (timerEl) {
            const mm = String(Math.floor(st.recSeconds / 60)).padStart(2, '0');
            const ss = String(st.recSeconds % 60).padStart(2, '0');
            timerEl.innerText = `${mm}:${ss}`;
          }
        }, 1000);

        // Cross-platform MediaRecorder (Android Chrome Opus + iOS Safari audio/mp4 fallback)
        if (typeof MediaRecorder !== 'undefined') {
          try {
            const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
              ? 'audio/webm;codecs=opus'
              : (MediaRecorder.isTypeSupported('audio/mp4') ? 'audio/mp4' : '');
            const mrOpts = mime ? { mimeType: mime, audioBitsPerSecond: 24000 } : {};
            const mr = new MediaRecorder(stream, mrOpts);
            mr.ondataavailable = (e) => { if (e.data && e.data.size > 0) st.mediaChunks.push(e.data); };
            mr.onstop = () => {
              if (st.mediaChunks.length > 0) {
                const rawMime = mime || (mr.mimeType || 'audio/webm');
                const cleanMime = String(rawMime).split(';')[0].trim() || 'audio/webm';
                st.recordedAudioBlob = new Blob(st.mediaChunks, { type: cleanMime });
                st.recordedAudioMime = cleanMime;
                const ext = cleanMime.includes('mp4') ? 'm4a' : 'webm';
                st.audioFileName = `mobile_meeting_${Date.now()}.${ext}`;
              }
              if (typeof st._mrStopResolver === 'function') {
                st._mrStopResolver();
                st._mrStopResolver = null;
              }
            };
            mr.start(1000);
            st.mediaRecorder = mr;
          } catch (mrErr) {
            if (typeof st._mrStopResolver === 'function') { st._mrStopResolver(); st._mrStopResolver = null; }
          }
        } else if (typeof st._mrStopResolver === 'function') {
          st._mrStopResolver();
          st._mrStopResolver = null;
        }

        if (apiKey) {
          connectMobileLiveTranscribeWs_(apiKey);
          st.wsRenewTimer = setInterval(() => {
            if (st.isRecording) connectMobileLiveTranscribeWs_(apiKey);
          }, 540000);
        }

        const ctx = unlockedCtx || (AudioCtx ? new AudioCtx() : null);
        if (ctx) {
          if (ctx.state === 'suspended') { try { await ctx.resume(); } catch (e) {} }
          const source = ctx.createMediaStreamSource(stream);
          const proc = ctx.createScriptProcessor(4096, 1, 1);
          const zeroGain = ctx.createGain();
          zeroGain.gain.value = 0;
          let preRoll = [];
          let isSpeaking = false;
          let lastVoiceAt = 0;

          proc.onaudioprocess = (e) => {
            if (!st.isRecording) return;
            const rawCh = e.inputBuffer.getChannelData(0);
            const rms = calcMobAudioRms_(rawCh);
            const vuFill = document.getElementById('mobLiveVuFill');
            const vuPct = document.getElementById('mobLiveVuPct');
            const pctVal = Math.min(100, Math.round(rms * 900));
            if (vuFill) vuFill.style.width = pctVal + '%';
            if (vuPct) vuPct.innerText = pctVal + '%';

            if (!st.liveWs || st.liveWs.readyState !== 1 || !st.wsSetupDone) return;
            const b64 = float32ToPcm16Base64Mob_(rawCh, ctx.sampleRate);
            const now = Date.now();
            if (rms >= 0.008) {
              lastVoiceAt = now;
              if (!isSpeaking) {
                isSpeaking = true;
                while (preRoll.length > 0) {
                  st.liveWs.send(JSON.stringify({
                    realtimeInput: { audio: { data: preRoll.shift(), mimeType: 'audio/pcm;rate=16000' } }
                  }));
                }
              }
              st.liveWs.send(JSON.stringify({
                realtimeInput: { audio: { data: b64, mimeType: 'audio/pcm;rate=16000' } }
              }));
            } else if (isSpeaking) {
              if ((now - lastVoiceAt) < 950) {
                st.liveWs.send(JSON.stringify({
                  realtimeInput: { audio: { data: b64, mimeType: 'audio/pcm;rate=16000' } }
                }));
              } else {
                isSpeaking = false;
                preRoll = [];
                st.liveWs.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }));
              }
            } else {
              preRoll.push(b64);
              if (preRoll.length > 3) preRoll.shift();
            }
          };
          source.connect(proc);
          proc.connect(zeroGain);
          zeroGain.connect(ctx.destination);
          st.liveAudioCtx = ctx;
          st.liveProcessor = proc;
        }
      } catch (err) {
        if (unlockedCtx) { try { unlockedCtx.close(); } catch (e) {} }
        showToast('เปิดไมโครโฟนไม่สำเร็จ: ' + err.message, 'error');
      }
    }

    async function stopMobileMeetingLiveMic(opts) {
      const st = MobileMeetingState.studio;
      const wasRecording = Boolean(st.isRecording);
      st.isRecording = false;
      st.wsSetupDone = false;
      if (st.recTimer) { clearInterval(st.recTimer); st.recTimer = null; }
      if (st.wsRenewTimer) { clearInterval(st.wsRenewTimer); st.wsRenewTimer = null; }
      if (st.liveProcessor) { try { st.liveProcessor.disconnect(); } catch (e) {} st.liveProcessor = null; }
      if (st.liveAudioCtx) { try { st.liveAudioCtx.close(); } catch (e) {} st.liveAudioCtx = null; }

      if (st.pendingTranscribeText && st.pendingTranscribeText.trim()) {
        const ta = document.getElementById('mobMinTranscript');
        if (ta) {
          ta.value = (ta.value ? ta.value.trim() + '\n' : '') + st.pendingTranscribeText.trim();
          ta.scrollTop = ta.scrollHeight;
        }
        st.pendingTranscribeText = '';
      }

      const wsToClose = st.liveWs;
      st.liveWs = null;
      if (wsToClose) {
        try {
          wsToClose._manualSwitch = true;
          if (wsToClose.readyState === 1) {
            wsToClose.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }));
          }
          setTimeout(() => { try { wsToClose.close(); } catch (e) {} }, 250);
        } catch (e) {}
      }

      if (st.mediaRecorder && st.mediaRecorder.state !== 'inactive') {
        try { st.mediaRecorder.stop(); } catch (e) {}
      }
      if (st._mrStopPromise) {
        await Promise.race([
          st._mrStopPromise,
          new Promise(resolve => setTimeout(resolve, 600))
        ]);
      }
      if (st.liveStream) {
        try { st.liveStream.getTracks().forEach(t => t.stop()); } catch (e) {}
        st.liveStream = null;
      }
      if (st.wakeLockSentinel) {
        try { st.wakeLockSentinel.release(); } catch (e) {}
        st.wakeLockSentinel = null;
      }

      const btn = document.getElementById('btnMobLiveMic');
      const lbl = document.getElementById('mobLiveMicLabel');
      const sEl = document.getElementById('mobLiveMicStatus');
      const ib = document.getElementById('mobLiveInterimBox');
      const vuFill = document.getElementById('mobLiveVuFill');
      const vuPct = document.getElementById('mobLiveVuPct');
      if (btn) btn.className = 'w-full py-3 px-4 rounded-2xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs shadow-md flex items-center justify-center gap-2 active:scale-95 transition';
      if (lbl) lbl.innerText = '🎙️ วางไมค์ฟังเสียงสด (Live Transcribe)';
      if (sEl) sEl.innerText = 'พร้อมใช้งาน • จอไม่ดับอัตโนมัติขณะอัดเสียง';
      if (ib) ib.classList.add('hidden');
      if (vuFill) vuFill.style.width = '0%';
      if (vuPct) vuPct.innerText = '0%';

      if (wasRecording && !(opts && opts.skipAutoTranscribe)) {
        const ta = document.getElementById('mobMinTranscript');
        const hasTxt = Boolean(ta && ta.value.trim());
        if (!hasTxt && st.recordedAudioBlob && st.recordedAudioBlob.size > 500) {
          st._autoTranscribingPromise = transcribeMobileBlobToTextarea_(
            st.recordedAudioBlob,
            st.recordedAudioMime,
            st.audioFileName || 'mobile_recording.webm'
          );
          try {
            const transcribed = await st._autoTranscribingPromise;
            if (transcribed) {
              showToast('🎙️ ถอดเสียงที่บันทึกไว้เรียบร้อย! กด "✨ สรุปมติด้วย Gemini AI" ได้เลยครับ');
            }
          } finally {
            st._autoTranscribingPromise = null;
          }
        }
      }
    }

    // -------------------------------------------------------------------------
    // PHASE 4: MOBILE LIVE AI INTERPRETER (gemini-3.5-live-translate-preview)
    // -------------------------------------------------------------------------
    function getMobileTranslatorState_() {
      const st = MobileMeetingState.studio;
      if (!st.translator) {
        st.translator = {
          isTranslating: false,
          stream: null,
          ws: null,
          wsSetupDone: false,
          modelFallbackUsed: false,
          inputCtx: null,
          processor: null,
          outputCtx: null,
          nextPlayTime: 0,
          activeSources: [],
          recTimer: null,
          recSeconds: 0,
          wsRenewTimer: null,
          wakeLockSentinel: null,
          pendingInput: '',
          pendingOutput: ''
        };
      }
      return st.translator;
    }

    function clearMobileTranslatePlaybackQueue_() {
      const tr = getMobileTranslatorState_();
      if (Array.isArray(tr.activeSources)) {
        tr.activeSources.forEach(src => { try { src.stop(); } catch (e) {} });
      }
      tr.activeSources = [];
      tr.nextPlayTime = 0;
    }

    function playMobilePcm24kBase64_(base64Pcm) {
      if (!base64Pcm) return;
      const chkVoice = document.getElementById('chkMobTranslateVoiceOut');
      if (chkVoice && !chkVoice.checked) return;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;

      const tr = getMobileTranslatorState_();
      try {
        if (!tr.outputCtx) {
          tr.outputCtx = new AudioCtx({ sampleRate: 24000 });
        }
        if (tr.outputCtx.state === 'suspended') {
          tr.outputCtx.resume();
        }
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
        const buf = tr.outputCtx.createBuffer(1, sampleCount, 24000);
        buf.getChannelData(0).set(floats);
        const src = tr.outputCtx.createBufferSource();
        src.buffer = buf;
        src.connect(tr.outputCtx.destination);
        const startAt = Math.max(tr.outputCtx.currentTime + 0.015, tr.nextPlayTime || 0);
        src.start(startAt);
        tr.nextPlayTime = startAt + buf.duration;
        tr.activeSources.push(src);
        src.onended = () => {
          const idx = tr.activeSources.indexOf(src);
          if (idx >= 0) tr.activeSources.splice(idx, 1);
          if (tr.activeSources.length === 0) tr.lastSpeakerEndedAt = Date.now();
        };
      } catch (err) {}
    }

    function setMobileTranslateOutputMode(enableVoice) {
      const voiceOn = !!enableVoice;
      const chk = document.getElementById('chkMobTranslateVoiceOut');
      if (chk) chk.checked = voiceOn;

      const bVoice = document.getElementById('btnMobModeVoiceSub');
      const bSub = document.getElementById('btnMobModeSubOnly');
      if (bVoice && bSub) {
        bVoice.className = voiceOn
          ? 'flex-1 py-1 px-2 rounded-lg bg-indigo-500 text-white text-[10px] font-bold transition'
          : 'flex-1 py-1 px-2 rounded-lg bg-slate-800 text-slate-300 border border-white/15 text-[10px] font-bold transition';
        bSub.className = !voiceOn
          ? 'flex-1 py-1 px-2 rounded-lg bg-amber-500 text-slate-950 text-[10px] font-extrabold transition'
          : 'flex-1 py-1 px-2 rounded-lg bg-slate-800 text-slate-300 border border-white/15 text-[10px] font-bold transition';
      }
      if (!voiceOn) clearMobileTranslatePlaybackQueue_();
    }
    window.setMobileTranslateOutputMode = setMobileTranslateOutputMode;

    function flushMobileTranslateTurn_() {
      const tr = getMobileTranslatorState_();
      const srcText = String(tr.pendingInput || '').trim();
      const outText = String(tr.pendingOutput || '').trim();
      tr.pendingInput = '';
      tr.pendingOutput = '';

      const ib = document.getElementById('mobLiveTranslateInterim');
      if (ib) { ib.innerText = ''; ib.classList.add('hidden'); }
      if (!srcText && !outText) return;

      const sel = document.getElementById('mobTranslateTargetLang');
      const targetLang = sel ? sel.value : 'auto_th_ja';
      let langTag = targetLang === 'ja' ? '🇯🇵 JP' : (targetLang === 'th' ? '🇹🇭 TH' : '🇬🇧 EN');
      let dirCode = targetLang.toUpperCase();
      if (targetLang === 'auto_th_ja') {
        if (/[\u3040-\u30ff\u4e00-\u9faf]/.test(outText)) {
          langTag = '🇹🇭 ➔ 🇯🇵 JP';
          dirCode = 'TH➔JA';
        } else if (/[\u0e00-\u0e7f]/.test(outText)) {
          langTag = '🇯🇵 ➔ 🇹🇭 TH';
          dirCode = 'JA➔TH';
        } else {
          langTag = '🔄 TH↔JP';
          dirCode = 'AUTO';
        }
      }

      const cBox = document.getElementById('mobLiveCinemaBox');
      const cSrc = document.getElementById('mobLiveCinemaSrc');
      const cOut = document.getElementById('mobLiveCinemaOut');
      if (cBox) cBox.classList.remove('hidden');
      if (cSrc && srcText) cSrc.innerText = '🎙️ ' + srcText;
      if (cOut) cOut.innerText = outText || srcText;

      const feed = document.getElementById('mobLiveTranslateFeed');
      if (feed) {
        feed.classList.remove('hidden');
        const row = document.createElement('div');
        row.className = 'p-2 rounded-lg bg-white/10 border border-indigo-400/20 space-y-0.5';
        row.innerHTML =
          (srcText ? `<div class="text-[10px] text-slate-300">👂 ${escMobMeet_(srcText)}</div>` : '') +
          (outText ? `<div class="text-[11px] font-bold text-indigo-200">${langTag}: ${escMobMeet_(outText)}</div>` : '');
        feed.appendChild(row);
        feed.scrollTop = feed.scrollHeight;
      }

      const chkSync = document.getElementById('chkMobTranslateSyncTranscript');
      if (!chkSync || chkSync.checked) {
        const ta = document.getElementById('mobMinTranscript');
        if (ta) {
          const line = (srcText && outText)
            ? `[👂 ต้นทาง] ${srcText} ➔ [${dirCode}] ${outText}`
            : (outText ? `[${dirCode}] ${outText}` : `[👂 ต้นทาง] ${srcText}`);
          ta.value = (ta.value ? ta.value.trim() + '\n' : '') + line;
          ta.scrollTop = ta.scrollHeight;
        }
      }
    }

    function connectMobileLiveTranslateWs_(apiKey, overrideModel) {
      const tr = getMobileTranslatorState_();
      if (!apiKey || typeof WebSocket === 'undefined') return;
      try {
        if (tr.ws) {
          try {
            tr.ws._manualSwitch = true;
            tr.ws.close();
          } catch (e) {}
        }
        tr.wsSetupDone = false;
        const sel = document.getElementById('mobTranslateTargetLang');
        const targetLang = sel ? sel.value : 'auto_th_ja';
        const engSel = document.getElementById('mobTranslateEngine');
        if (targetLang === 'auto_th_ja' && !overrideModel && engSel) {
          engSel.value = 'gemini-3.8-live';
        }
        const activeEngine = (engSel && engSel.value) ? engSel.value : 'gemini-3.8-live';
        const activeModel = overrideModel || (activeEngine === 'gemini-3.5-live-translate-preview'
          ? 'models/gemini-3.5-live-translate-preview'
          : 'models/gemini-3.8-live');
        const ws = new WebSocket(`wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(apiKey)}`);
        tr.ws = ws;

        ws.onopen = function() {
          if (activeModel.indexOf('gemini-3.8-live') !== -1) {
            ws.send(JSON.stringify({
              setup: {
                model: 'models/gemini-3.8-live',
                generationConfig: { responseModalities: ['AUDIO'] },
                systemInstruction: {
                  parts: [{ text: buildMobInterpreterPrompt_(targetLang) }]
                },
                inputAudioTranscription: {},
                outputAudioTranscription: {}
              }
            }));
          } else {
            const bcpTarget = targetLang === 'auto_th_ja' ? 'ja' : targetLang;
            ws.send(JSON.stringify({
              setup: {
                model: activeModel,
                generationConfig: {
                  responseModalities: ['AUDIO'],
                  translationConfig: {
                    targetLanguageCode: bcpTarget,
                    echoTargetLanguage: false
                  }
                },
                inputAudioTranscription: {},
                outputAudioTranscription: {}
              }
            }));
          }
          const sEl = document.getElementById('mobLiveTranslateStatus');
          if (sEl) sEl.innerText = targetLang === 'auto_th_ja' ? '🔄 ตั้งค่าล่าม 2 ทาง TH ↔ JP...' : ('🔄 ตั้งค่าล่าม ' + targetLang.toUpperCase() + '...');
        };

        ws.onmessage = async function(ev) {
          try {
            const rawText = (typeof ev.data === 'string') ? ev.data : (ev.data && typeof ev.data.text === 'function' ? await ev.data.text() : '');
            if (!rawText) return;
            const msg = JSON.parse(rawText);

            if (msg.setupComplete !== undefined) {
              tr.wsSetupDone = true;
              const sEl = document.getElementById('mobLiveTranslateStatus');
              if (sEl) sEl.innerText = '🟢 แปลสด ➔ ' + targetLang.toUpperCase();
            }

            const sc = msg.serverContent;
            if (!sc) return;

            if (sc.interrupted) clearMobileTranslatePlaybackQueue_();

            if (sc.modelTurn && Array.isArray(sc.modelTurn.parts)) {
              sc.modelTurn.parts.forEach(part => {
                if (part && part.inlineData && part.inlineData.data) {
                  playMobilePcm24kBase64_(part.inlineData.data);
                }
              });
            }

            const interimTxt = sc.interimInputTranscription && sc.interimInputTranscription.text;
            const inTxt = sc.inputTranscription && sc.inputTranscription.text;
            const outTxt = sc.outputTranscription && sc.outputTranscription.text;
            if (inTxt) tr.pendingInput += inTxt;
            if (outTxt) tr.pendingOutput += outTxt;

            const pIn = (tr.pendingInput || interimTxt || '').trim();
            const pOut = tr.pendingOutput.trim();
            if (pIn || pOut) {
              const cBox = document.getElementById('mobLiveCinemaBox');
              const cSrc = document.getElementById('mobLiveCinemaSrc');
              const cOut = document.getElementById('mobLiveCinemaOut');
              if (cBox) cBox.classList.remove('hidden');
              if (cSrc && pIn) cSrc.innerText = '🎙️ ' + pIn;
              if (cOut && pOut) cOut.innerText = pOut;
              const ib = document.getElementById('mobLiveTranslateInterim');
              if (ib) {
                ib.classList.remove('hidden');
                ib.innerText = (pIn ? '🎙️ ' + pIn : '') + (pOut ? '  ➔  🌐 ' + pOut : '');
              }
            }

            if (sc.turnComplete) flushMobileTranslateTurn_();
          } catch (e) {}
        };

        ws.onclose = function() {
          if (!ws._manualSwitch && tr.isTranslating && !tr.wsSetupDone && !tr.modelFallbackUsed) {
            tr.modelFallbackUsed = true;
            connectMobileLiveTranslateWs_(apiKey, 'models/gemini-3.5-live-translate');
          }
        };

        ws.onerror = function() {
          const sEl = document.getElementById('mobLiveTranslateStatus');
          if (sEl) sEl.innerText = '⚠️ กำลังเชื่อมต่อล่ามใหม่...';
        };
      } catch (err) {}
    }

    function toggleMobileLiveTranslate() {
      const tr = getMobileTranslatorState_();
      if (tr.isTranslating) stopMobileLiveTranslate();
      else startMobileLiveTranslate();
    }

    async function startMobileLiveTranslate() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        showToast('อุปกรณ์นี้ไม่รองรับไมโครโฟน', 'error');
        return;
      }
      stopMobileMeetingLiveMic();

      const tr = getMobileTranslatorState_();
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      // Unlock audio output directly on user tap (required for iOS Safari / LINE WebView)
      if (AudioCtx) {
        try {
          if (!tr.outputCtx) tr.outputCtx = new AudioCtx({ sampleRate: 24000 });
          if (tr.outputCtx.state === 'suspended') await tr.outputCtx.resume();
        } catch (e) {}
      }

      const apiKey = await getEffectiveMobileGeminiApiKey();
      if (!apiKey) {
        showToast('ไม่พบ Gemini API Key สำหรับล่ามแปลสด', 'error');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        tr.isTranslating = true;
        tr.stream = stream;
        tr.recSeconds = 0;
        tr.modelFallbackUsed = false;
        tr.pendingInput = '';
        tr.pendingOutput = '';

        if (navigator.wakeLock && typeof navigator.wakeLock.request === 'function') {
          try { tr.wakeLockSentinel = await navigator.wakeLock.request('screen'); } catch (wlErr) {}
        }

        const btn = document.getElementById('btnMobLiveTranslate');
        const lbl = document.getElementById('mobLiveTranslateLabel');
        const timerEl = document.getElementById('mobLiveTranslateTimer');
        const sEl = document.getElementById('mobLiveTranslateStatus');
        if (btn) btn.className = 'w-full py-2.5 px-3 rounded-xl bg-rose-600 text-white font-bold text-xs shadow-sm flex items-center justify-center gap-2 animate-pulse transition';
        if (lbl) lbl.innerText = '⏹️ หยุดล่ามแปลสด';
        if (timerEl) { timerEl.classList.remove('hidden'); timerEl.innerText = '00:00'; }
        if (sEl) sEl.innerText = '🔴 เชื่อมต่อล่ามสด...';

        tr.recTimer = setInterval(() => {
          tr.recSeconds++;
          if (timerEl) {
            const mm = String(Math.floor(tr.recSeconds / 60)).padStart(2, '0');
            const ss = String(tr.recSeconds % 60).padStart(2, '0');
            timerEl.innerText = `${mm}:${ss}`;
          }
        }, 1000);

        connectMobileLiveTranslateWs_(apiKey);
        tr.wsRenewTimer = setInterval(() => {
          if (tr.isTranslating) connectMobileLiveTranslateWs_(apiKey);
        }, 540000);

        if (AudioCtx) {
          const ctx = new AudioCtx();
          const source = ctx.createMediaStreamSource(stream);
          const proc = ctx.createScriptProcessor(4096, 1, 1);
          const zeroGain = ctx.createGain();
          zeroGain.gain.value = 0;
          let preRoll = [];
          let isSpeaking = false;
          let lastVoiceAt = 0;

          proc.onaudioprocess = (e) => {
            if (!tr.isTranslating) return;
            if (isMobAiSpeakerPlaying_()) {
              if (isSpeaking) {
                isSpeaking = false;
                preRoll = [];
                if (tr.ws && tr.ws.readyState === 1 && tr.wsSetupDone) {
                  tr.ws.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }));
                }
              }
              return;
            }
            const rawCh = e.inputBuffer.getChannelData(0);
            const rms = calcMobAudioRms_(rawCh);
            const vuFill = document.getElementById('mobLiveVuFill');
            const vuPct = document.getElementById('mobLiveVuPct');
            const pctVal = Math.min(100, Math.round(rms * 900));
            if (vuFill) vuFill.style.width = pctVal + '%';
            if (vuPct) vuPct.innerText = pctVal + '%';

            if (!tr.ws || tr.ws.readyState !== 1 || !tr.wsSetupDone) return;
            const b64 = float32ToPcm16Base64Mob_(rawCh, ctx.sampleRate);
            const now = Date.now();
            if (rms >= 0.011) {
              lastVoiceAt = now;
              if (!isSpeaking) {
                isSpeaking = true;
                while (preRoll.length > 0) {
                  tr.ws.send(JSON.stringify({
                    realtimeInput: { audio: { data: preRoll.shift(), mimeType: 'audio/pcm;rate=16000' } }
                  }));
                }
              }
              tr.ws.send(JSON.stringify({
                realtimeInput: { audio: { data: b64, mimeType: 'audio/pcm;rate=16000' } }
              }));
            } else if (isSpeaking) {
              if ((now - lastVoiceAt) < 950) {
                tr.ws.send(JSON.stringify({
                  realtimeInput: { audio: { data: b64, mimeType: 'audio/pcm;rate=16000' } }
                }));
              } else {
                isSpeaking = false;
                preRoll = [];
                tr.ws.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }));
              }
            } else {
              preRoll.push(b64);
              if (preRoll.length > 3) preRoll.shift();
            }
          };
          source.connect(proc);
          proc.connect(zeroGain);
          zeroGain.connect(ctx.destination);
          tr.inputCtx = ctx;
          tr.processor = proc;
        }
      } catch (err) {
        showToast('เปิดล่ามแปลสดไม่สำเร็จ: ' + err.message, 'error');
      }
    }

    function stopMobileLiveTranslate() {
      const tr = getMobileTranslatorState_();
      tr.isTranslating = false;
      tr.wsSetupDone = false;
      if (tr.recTimer) { clearInterval(tr.recTimer); tr.recTimer = null; }
      if (tr.wsRenewTimer) { clearInterval(tr.wsRenewTimer); tr.wsRenewTimer = null; }
      if (tr.processor) { try { tr.processor.disconnect(); } catch (e) {} tr.processor = null; }
      if (tr.inputCtx) { try { tr.inputCtx.close(); } catch (e) {} tr.inputCtx = null; }
      if (tr.ws) {
        try {
          tr.ws._manualSwitch = true;
          if (tr.ws.readyState === 1) tr.ws.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }));
          tr.ws.close();
        } catch (e) {}
        tr.ws = null;
      }
      if (tr.stream) {
        try { tr.stream.getTracks().forEach(t => t.stop()); } catch (e) {}
        tr.stream = null;
      }
      if (tr.wakeLockSentinel) {
        try { tr.wakeLockSentinel.release(); } catch (e) {}
        tr.wakeLockSentinel = null;
      }
      clearMobileTranslatePlaybackQueue_();
      flushMobileTranslateTurn_();

      const btn = document.getElementById('btnMobLiveTranslate');
      const lbl = document.getElementById('mobLiveTranslateLabel');
      const sEl = document.getElementById('mobLiveTranslateStatus');
      if (btn) btn.className = 'w-full py-2.5 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs shadow-sm flex items-center justify-center gap-2 active:scale-95 transition';
      if (lbl) lbl.innerText = '🌐 เปิดล่ามแปลสดในห้องประชุม (Live Translate)';
      if (sEl) sEl.innerText = 'พร้อมแปลสด';
    }

    async function onChangeMobileTranslateLang() {
      const tr = getMobileTranslatorState_();
      if (!tr.isTranslating) return;
      flushMobileTranslateTurn_();
      clearMobileTranslatePlaybackQueue_();
      const apiKey = await getEffectiveMobileGeminiApiKey();
      if (apiKey && tr.isTranslating) {
        connectMobileLiveTranslateWs_(apiKey);
      }
    }

    function onChangeMobileTranslateEngine() {
      const tr = getMobileTranslatorState_();
      tr.modelFallbackUsed = false;
      onChangeMobileTranslateLang();
    }
    window.onChangeMobileTranslateEngine = onChangeMobileTranslateEngine;

    function swapMobileLiveTranslateLang() {
      const sel = document.getElementById('mobTranslateTargetLang');
      if (!sel) return;
      if (sel.value === 'auto_th_ja') {
        sel.value = 'ja';
        showToast('โหมดทางเดียว: 🇯🇵 แปลเป็นญี่ปุ่น');
      } else if (sel.value === 'ja') {
        sel.value = 'th';
        showToast('โหมดทางเดียว: 🇹🇭 แปลเป็นไทย');
      } else {
        sel.value = 'auto_th_ja';
        showToast('โหมดอัตโนมัติ 2 ทาง: 🔄 ไทย ↔ ญี่ปุ่น');
      }
      onChangeMobileTranslateLang();
    }

    window.toggleMobileLiveTranslate = toggleMobileLiveTranslate;
    window.stopMobileLiveTranslate = stopMobileLiveTranslate;
    window.onChangeMobileTranslateLang = onChangeMobileTranslateLang;
    window.swapMobileLiveTranslateLang = swapMobileLiveTranslateLang;

    async function transcribeMobileBlobToTextarea_(blob, mimeType, fileName) {
      if (!blob || !blob.size) return '';
      const statusEl = document.getElementById('mobAudioUploadStatus');
      const cleanMime = String(mimeType || blob.type || 'audio/webm').split(';')[0].trim() || 'audio/webm';
      const displayName = fileName || `mobile_audio_${Date.now()}.webm`;
      if (statusEl) {
        statusEl.classList.remove('hidden');
        statusEl.innerText = `⏳ กำลังถอดเสียงที่บันทึกไว้ด้วย Gemini AI...`;
      }

      const apiKey = await getEffectiveMobileGeminiApiKey();
      if (!apiKey) {
        if (statusEl) statusEl.innerText = '⚠️ ไม่พบ Gemini API Key';
        return '';
      }

      try {
        let partObj = null;
        if (blob.size <= 12 * 1024 * 1024) {
          const dataUrl = await new Promise((resolve, reject) => {
            const r = new FileReader();
            r.onload = () => resolve(r.result);
            r.onerror = reject;
            r.readAsDataURL(blob);
          });
          partObj = { inline_data: { mime_type: cleanMime, data: String(dataUrl).split(';base64,')[1] } };
        } else {
          const initResp = await fetch(`https://generativelanguage.googleapis.com/upload/v1beta/files?key=${encodeURIComponent(apiKey)}`, {
            method: 'POST',
            headers: {
              'X-Goog-Upload-Protocol': 'resumable',
              'X-Goog-Upload-Command': 'start',
              'X-Goog-Upload-Header-Content-Length': String(blob.size),
              'X-Goog-Upload-Header-Content-Type': cleanMime,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({ file: { display_name: displayName } })
          });
          const uploadUrl = initResp.headers.get('x-goog-upload-url');
          if (uploadUrl) {
            const finResp = await fetch(uploadUrl, {
              method: 'POST',
              headers: { 'Content-Length': String(blob.size), 'X-Goog-Upload-Offset': '0', 'X-Goog-Upload-Command': 'upload, finalize' },
              body: blob
            });
            const fInfo = await finResp.json();
            if (fInfo && fInfo.file && fInfo.file.uri) partObj = { file_data: { mime_type: cleanMime, file_uri: fInfo.file.uri } };
          }
        }

        if (partObj) {
          const models = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.8-flash'];
          for (const model of models) {
            try {
              const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  contents: [{ parts: [partObj, { text: 'ถอดเสียงการประชุมนี้เป็นข้อความภาษาไทยที่อ่านเข้าใจง่าย คงรหัสชิ้นงาน ชื่อคน และศัพท์เทคนิคญี่ปุ่น/อังกฤษให้ครบถ้วน (ไม่ต้องใส่คำทักทายหรือคำอธิบายนำ)' }] }],
                  generationConfig: { temperature: 0.1 }
                })
              });
              if (resp.ok) {
                const j = await resp.json();
                const txt = j && j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts && j.candidates[0].content.parts[0] && j.candidates[0].content.parts[0].text;
                if (txt && txt.trim()) {
                  const cleanTxt = txt.trim();
                  const ta = document.getElementById('mobMinTranscript');
                  if (ta) {
                    ta.value = (ta.value ? ta.value.trim() + '\n\n' : '') + cleanTxt;
                    ta.scrollTop = ta.scrollHeight;
                  }
                  if (statusEl) statusEl.innerText = `✅ ถอดเสียงสำเร็จ (${model}) — กดปุ่ม "✨ สรุปมติด้วย Gemini AI" เพื่อวิเคราะห์ต่อได้เลย`;
                  return cleanTxt;
                }
              }
            } catch (e) {}
          }
        }
        if (statusEl) statusEl.innerText = '⚠️ ถอดเสียงไม่สำเร็จ กรุณาลองใหม่หรือพิมพ์โน้ตย่อ';
      } catch (err) {
        if (statusEl) statusEl.innerText = '❌ ผิดพลาด: ' + err.message;
      }
      return '';
    }

    async function handleMobileMeetingAudioFile(event) {
      const file = event.target.files && event.target.files[0];
      if (!file) return;
      const st = MobileMeetingState.studio;
      const cleanMime = String(file.type || 'audio/webm').split(';')[0].trim() || 'audio/webm';
      st.recordedAudioBlob = file;
      st.recordedAudioMime = cleanMime;
      st.audioFileName = file.name;
      await transcribeMobileBlobToTextarea_(file, cleanMime, file.name);
      event.target.value = '';
    }

    function compressMobileMeetingImage_(file, maxDim, quality) {
      return new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = (ev) => {
          const img = new Image();
          img.onload = () => {
            let w = img.width, h = img.height;
            if (w > maxDim || h > maxDim) {
              if (w >= h) { h = Math.round(h * (maxDim / w)); w = maxDim; }
              else { w = Math.round(w * (maxDim / h)); h = maxDim; }
            }
            const c = document.createElement('canvas');
            c.width = w; c.height = h;
            c.getContext('2d').drawImage(img, 0, 0, w, h);
            resolve(c.toDataURL('image/jpeg', quality));
          };
          img.src = ev.target.result;
        };
        reader.readAsDataURL(file);
      });
    }

    async function handleMobileMeetingWhiteboard(event) {
      const files = Array.from(event.target.files || []);
      if (files.length === 0) return;
      for (const file of files) {
        const b64 = await compressMobileMeetingImage_(file, 1200, 0.75);
        const item = { base64: b64, url: '', thumbnailUrl: b64, name: file.name, uploading: true };
        MobileMeetingState.studio.whiteboardItems.push(item);
        renderMobileMinutesWhiteboard_();
        postApiRequest({
          action: 'uploadMeetingMinutesMedia',
          base64Data: b64,
          fileName: file.name,
          mimeType: 'image/jpeg',
          mediaType: 'WHITEBOARD'
        }).then(res => {
          item.uploading = false;
          if (res && res.status === 'success') {
            item.url = res.url || '';
            item.thumbnailUrl = res.thumbnailUrl || b64;
          }
          renderMobileMinutesWhiteboard_();
        }).catch(() => {
          item.uploading = false;
          renderMobileMinutesWhiteboard_();
        });
      }
      event.target.value = '';
    }

    function renderMobileMinutesWhiteboard_() {
      const box = document.getElementById('mobMinWbGallery');
      if (!box) return;
      const items = MobileMeetingState.studio.whiteboardItems;
      if (items.length === 0) {
        box.innerHTML = '';
        return;
      }
      box.innerHTML = items.map((it, idx) => `
        <div class="relative w-14 h-14 rounded-xl overflow-hidden border border-white/20 bg-slate-800">
          <img src="${escMobMeet_(it.thumbnailUrl || it.url)}" alt="Whiteboard" class="w-full h-full object-cover">
          ${it.uploading ? '<div class="absolute inset-0 bg-black/60 flex items-center justify-center text-[9px] text-white">อัปโหลด...</div>' : ''}
          <button type="button" onclick="MobileMeetingState.studio.whiteboardItems.splice(${idx},1);renderMobileMinutesWhiteboard_();" class="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center">×</button>
        </div>
      `).join('');
    }

    async function runMobileMeetingAiSynthesis() {
      const st = MobileMeetingState.studio;
      const btn = document.getElementById('btnMobRunAiSummary');

      if (st.isRecording) {
        if (btn) { btn.disabled = true; btn.innerText = '⏳ กำลังหยุดอัดและวิเคราะห์เสียง...'; }
        await stopMobileMeetingLiveMic({ skipAutoTranscribe: true });
      }
      if (st._autoTranscribingPromise) {
        if (btn) { btn.disabled = true; btn.innerText = '⏳ Gemini AI กำลังถอดเสียงและสรุปมติ...'; }
        try { await st._autoTranscribingPromise; } catch (e) {}
      }

      const title = document.getElementById('mobMinTitle').value.trim();
      const rawNotes = document.getElementById('mobMinRawNotes').value.trim();
      let transcript = document.getElementById('mobMinTranscript').value.trim();
      const imgList = (st.whiteboardItems || []).map(it => it.base64).filter(Boolean);
      const hasRecordedAudio = Boolean(st.recordedAudioBlob && st.recordedAudioBlob.size > 500);

      if (!rawNotes && !transcript && imgList.length === 0 && !hasRecordedAudio) {
        if (btn) { btn.disabled = false; btn.innerText = '✨ สรุปมติด้วย Gemini AI'; }
        showToast('กรุณาอัดเสียง พิมพ์โน้ต หรือแนบรูปกระดานก่อนครับ', 'error');
        return;
      }

      if (btn) {
        btn.disabled = true;
        btn.innerText = (!transcript && hasRecordedAudio) ? '⏳ Gemini AI กำลังถอดเสียงและสรุปมติ...' : '⏳ Gemini AI กำลังสรุปมติ...';
      }

      const applyOut = (out, modelName) => {
        if (out.transcriptCleaned && !document.getElementById('mobMinTranscript').value.trim()) {
          document.getElementById('mobMinTranscript').value = out.transcriptCleaned;
        }
        if (out.summaryTh) document.getElementById('mobMinSummaryTh').value = out.summaryTh;
        if (Array.isArray(out.agendas) && out.agendas.length > 0) {
          MobileMeetingState.studio.agendas = out.agendas.map((ag, i) => ({
            agendaNo: ag.agendaNo || (i + 1),
            title: ag.title || '',
            discussion: ag.discussion || '',
            resolution: ag.resolution || '',
            status: String(ag.status || '').toUpperCase() === 'CARRY_OVER' ? 'CARRY_OVER' : 'RESOLVED'
          }));
          renderMobileMinutesAgendas_();
        }
        if (Array.isArray(out.actionItems) && out.actionItems.length > 0) {
          MobileMeetingState.studio.actionItems = out.actionItems.map(act => ({
            actionId: '',
            taskDescription: act.taskDescription || '',
            assigneeEmpId: String(act.assigneeEmpId || '').toUpperCase(),
            assigneeName: act.assigneeName || '',
            dueDate: act.dueDate || '',
            status: 'OPEN'
          }));
          renderMobileMinutesActions_();
        }
        if (Array.isArray(out.extractedPartCodes) && out.extractedPartCodes.length > 0) {
          const ex = document.getElementById('mobMinPartCodes').value.split(',').map(s => s.trim()).filter(Boolean);
          document.getElementById('mobMinPartCodes').value = Array.from(new Set(ex.concat(out.extractedPartCodes))).join(', ');
        }
        if (Array.isArray(out.tags) && out.tags.length > 0) {
          const exT = document.getElementById('mobMinTags').value.split(',').map(s => s.trim()).filter(Boolean);
          document.getElementById('mobMinTags').value = Array.from(new Set(exT.concat(out.tags))).join(', ');
        }
        const sumEl = document.getElementById('mobMinSummaryTh');
        if (sumEl) {
          try { sumEl.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) {}
        }
        showToast(`✨ AI (${modelName}) สรุปมติเรียบร้อย!`);
      };

      try {
        if (!transcript && hasRecordedAudio) {
          const transcribed = await transcribeMobileBlobToTextarea_(
            st.recordedAudioBlob,
            st.recordedAudioMime,
            st.audioFileName || 'mobile_recording.webm'
          );
          transcript = (transcribed || document.getElementById('mobMinTranscript').value || '').trim();
        }

        const apiKey = await getEffectiveMobileGeminiApiKey();
        if (apiKey) {
          const roster = (MobileMeetingState.initialData && MobileMeetingState.initialData.employees ? MobileMeetingState.initialData.employees : [])
            .slice(0, 80)
            .map(e => `${e.code}:${e.name}(${e.nickname || '-'},${e.dept || '-'})`)
            .join(', ');
          const promptText = [
            'คุณคือเลขานุการบริหารโรงงาน Minamida (Thailand) Co., Ltd.',
            'วิเคราะห์โน้ตย่อ บทถอดเสียง ไฟล์เสียง รูปกระดาน และบริบทครั้งก่อน แล้วตอบกลับเป็น JSON เท่านั้น:',
            `หัวข้อ: ${title || '-'}`,
            st.previousContextSummary ? `บริบทครั้งก่อน:\n${st.previousContextSummary}` : '',
            rawNotes ? `โน้ตย่อ:\n${rawNotes}` : '',
            transcript ? `บทถอดเสียง:\n${transcript}` : '',
            roster ? `รายชื่อพนักงาน: ${roster}` : '',
            'JSON: {"summaryTh":"สรุปผู้บริหารภาษาไทย 3-5 บรรทัด","transcriptCleaned":"บทถอดเสียงภาษาไทยจากไฟล์เสียง (ถ้ามี)","agendas":[{"agendaNo":1,"title":"วาระ","discussion":"ประเด็น","resolution":"มติ","status":"RESOLVED หรือ CARRY_OVER"}],"actionItems":[{"taskDescription":"งาน","assigneeEmpId":"รหัส","assigneeName":"ชื่อ","dueDate":"YYYY-MM-DD หรือว่าง"}],"extractedPartCodes":["รหัสพาร์ท"],"tags":["แท็ก"]}'
          ].filter(Boolean).join('\n\n');

          const parts = imgList.slice(0, 4).map(b64 => ({
            inline_data: { mime_type: 'image/jpeg', data: String(b64).split(';base64,')[1] || b64 }
          }));

          // Direct multimodal audio fallback if text transcription wasn't populated
          if (!transcript && hasRecordedAudio && st.recordedAudioBlob.size <= 12 * 1024 * 1024) {
            try {
              const cleanAudioMime = String(st.recordedAudioMime || st.recordedAudioBlob.type || 'audio/webm').split(';')[0].trim() || 'audio/webm';
              const audioDataUrl = await new Promise((resolve, reject) => {
                const r = new FileReader();
                r.onload = () => resolve(r.result);
                r.onerror = reject;
                r.readAsDataURL(st.recordedAudioBlob);
              });
              const cleanAudioB64 = String(audioDataUrl || '').split(';base64,')[1];
              if (cleanAudioB64) {
                parts.push({ inline_data: { mime_type: cleanAudioMime, data: cleanAudioB64 } });
              }
            } catch (audioReadErr) {}
          }
          parts.push({ text: promptText });

          const models = ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];
          for (const model of models) {
            try {
              const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  contents: [{ parts: parts }],
                  generationConfig: { temperature: 0.15, response_mime_type: 'application/json' }
                })
              });
              if (resp.ok) {
                const j = await resp.json();
                const txt = j && j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts && j.candidates[0].content.parts[0] && j.candidates[0].content.parts[0].text;
                if (txt) {
                  const parsed = JSON.parse(txt.replace(/^```json\s*/i, '').replace(/```\s*$/, '').trim());
                  applyOut(parsed, model);
                  if (btn) { btn.disabled = false; btn.innerText = '✨ สรุปมติด้วย Gemini AI'; }
                  return;
                }
              }
            } catch (e) {}
          }
        }

        if (!rawNotes && !transcript && imgList.length === 0) {
          showToast('ไม่สามารถถอดเสียงหรือเชื่อมต่อ Gemini API ได้ กรุณาตรวจสอบ API Key หรือพิมพ์โน้ตย่อครับ', 'error');
          return;
        }

        const fbRes = await postApiRequest({
          action: 'summarizeMeetingWithAi',
          title: title,
          rawNotes: rawNotes,
          transcriptText: transcript,
          previousContextSummary: st.previousContextSummary,
          imageBase64List: imgList
        });
        if (fbRes && fbRes.status === 'success' && fbRes.data) {
          applyOut(fbRes.data, fbRes.model || 'backend');
        } else {
          showToast((fbRes && fbRes.message) || 'AI สรุปไม่สำเร็จ', 'error');
        }
      } catch (err) {
        showToast('เกิดข้อผิดพลาด: ' + err.message, 'error');
      } finally {
        if (btn) { btn.disabled = false; btn.innerText = '✨ สรุปมติด้วย Gemini AI'; }
      }
    }

    async function translateMobileMinutesAi(targetLang) {
      const title = document.getElementById('mobMinTitle').value.trim();
      const summaryTh = document.getElementById('mobMinSummaryTh').value.trim();
      if (!summaryTh && MobileMeetingState.studio.agendas.length === 0) {
        showToast('กรุณากรอกสรุปภาษาไทยก่อนแปล', 'error');
        return;
      }
      showToast(`กำลังแปลเป็น ${targetLang === 'ja' ? 'ญี่ปุ่น' : 'อังกฤษ'}...`, 'info');
      try {
        const res = await postApiRequest({
          action: 'translateMeetingMinutesWithAi',
          minutesNo: MobileMeetingState.studio.minutesNo,
          targetLang: targetLang,
          title: title,
          summaryTh: summaryTh,
          agendas: MobileMeetingState.studio.agendas,
          actionItems: MobileMeetingState.studio.actionItems,
          persist: Boolean(MobileMeetingState.studio.minutesNo)
        });
        if (res && res.status === 'success') {
          if (targetLang === 'ja') {
            document.getElementById('mobMinSummaryJa').value = res.translatedText || '';
            switchMobileMinutesLangTab('JA');
          } else {
            document.getElementById('mobMinSummaryEn').value = res.translatedText || '';
            switchMobileMinutesLangTab('EN');
          }
          showToast(`แปลรายงาน (${res.model || 'AI'}) สำเร็จ`);
        } else {
          showToast((res && res.message) || 'แปลภาษาไม่สำเร็จ', 'error');
        }
      } catch (err) {
        showToast('เกิดข้อผิดพลาด: ' + err.message, 'error');
      }
    }

    async function saveMobileMeetingMinutes(targetStatus) {
      stopMobileMeetingLiveMic();
      const st = MobileMeetingState.studio;
      const title = document.getElementById('mobMinTitle').value.trim();
      if (!title) {
        showToast('กรุณาระบุหัวข้อการประชุม', 'error');
        return;
      }

      const bDraft = document.getElementById('btnMobMinSaveDraft');
      const bPub = document.getElementById('btnMobMinPublish');
      if (bDraft) bDraft.disabled = true;
      if (bPub) bPub.disabled = true;

      try {
        const chk = document.getElementById('chkMobSaveAudioDrive');
        if (chk && chk.checked && st.recordedAudioBlob && !st.audioUrl && st.recordedAudioBlob.size <= 25 * 1024 * 1024) {
          const audB64 = await new Promise((resolve, reject) => {
            const r = new FileReader();
            r.onload = () => resolve(r.result);
            r.onerror = reject;
            r.readAsDataURL(st.recordedAudioBlob);
          });
          const upRes = await postApiRequest({
            action: 'uploadMeetingMinutesMedia',
            base64Data: audB64,
            fileName: st.audioFileName || `mobile_audio_${Date.now()}.webm`,
            mimeType: st.recordedAudioMime || 'audio/webm',
            mediaType: 'AUDIO'
          });
          if (upRes && upRes.status === 'success') st.audioUrl = upRes.url || '';
        }

        const empId = getMobMeetEmpId_();
        const whiteboardUrls = (st.whiteboardItems || []).map(it => it.thumbnailUrl || it.url).filter(Boolean);
        const attendeesActual = Array.from(st.actualAttendees.values()).map(a => ({
          employeeId: a.code,
          employeeName: a.name,
          department: a.dept
        }));

        const res = await postApiRequest({
          action: 'saveMeetingMinutes',
          minutesNo: st.minutesNo,
          appointmentNo: st.appointmentNo,
          seriesId: st.seriesId,
          sessionNo: st.sessionNo,
          parentMinutesNo: st.parentMinutesNo,
          callerEmpId: empId,
          organizerId: st.organizerId || empId,
          organizerName: st.organizerName || (state.currentUser ? state.currentUser.fullName : empId),
          organizerDept: st.organizerDept || (state.currentUser ? state.currentUser.department : ''),
          title: title,
          meetingDate: document.getElementById('mobMinDate').value,
          startTime: document.getElementById('mobMinStart').value,
          endTime: document.getElementById('mobMinEnd').value,
          location: document.getElementById('mobMinLocation').value.trim(),
          visibility: document.getElementById('mobMinVisibility').value,
          status: targetStatus,
          attendeesActual: attendeesActual,
          externalParties: Array.isArray(st.externalParties) ? st.externalParties : [],
          speakerLog: Array.isArray(st.speakerLog) ? st.speakerLog : undefined,
          agendas: st.agendas,
          actionItems: st.actionItems,
          summaryTh: document.getElementById('mobMinSummaryTh').value.trim(),
          summaryJa: document.getElementById('mobMinSummaryJa').value.trim(),
          summaryEn: document.getElementById('mobMinSummaryEn').value.trim(),
          rawNotes: document.getElementById('mobMinRawNotes').value.trim(),
          transcriptText: document.getElementById('mobMinTranscript').value.trim(),
          whiteboardUrls: whiteboardUrls,
          audioUrl: st.audioUrl,
          audioFileName: st.audioFileName,
          extractedPartCodes: document.getElementById('mobMinPartCodes').value.trim(),
          tags: document.getElementById('mobMinTags').value.trim()
        });

        if (res && res.status === 'success') {
          st.minutesNo = res.minutesNo;
          st.seriesId = res.seriesId;
          st.sessionNo = res.sessionNo;
          st.status = res.recordStatus;
          document.getElementById('mobMinBadgeNo').innerText = res.minutesNo;
          document.getElementById('mobMinBadgeStatus').innerText = res.recordStatus;
          const btnFollow = document.getElementById('btnMobFollowUpMeeting');
          if (btnFollow) btnFollow.classList.remove('hidden');
          showToast(res.message || 'บันทึกเรียบร้อยแล้ว');
          if (MobileMeetingState.activeTab === 'MINUTES') loadMobileMeetingMinutes();
          else if (MobileMeetingState.activeTab === 'APPT') loadMobileMeetingAppointments();
        } else {
          showToast((res && res.message) || 'บันทึกไม่สำเร็จ', 'error');
        }
      } catch (err) {
        showToast('เกิดข้อผิดพลาด: ' + err.message, 'error');
      } finally {
        if (bDraft) bDraft.disabled = false;
        if (bPub) bPub.disabled = false;
      }
    }

    async function triggerMobileFollowUpMeeting() {
      const minNo = MobileMeetingState.studio.minutesNo;
      if (!minNo) return;
      try {
        const res = await postApiRequest({
          action: 'prepareFollowUpMeetingCarryOver',
          minutesNo: minNo,
          callerEmpId: getMobMeetEmpId_()
        });
        if (res && res.status === 'success' && res.data) {
          closeMobileMinutesStudioModal();
          openMobileCreateMeetingModal(res.data);
        } else {
          showToast((res && res.message) || 'เตรียมนัดต่อเนื่องไม่สำเร็จ', 'error');
        }
      } catch (err) {
        showToast('เกิดข้อผิดพลาด: ' + err.message, 'error');
      }
    }

    // -------------------------------------------------------------------------
    // MOBILE CREATE APPOINTMENT MODAL (WITH SERIES CARRY-OVER)
    // -------------------------------------------------------------------------
    async function openMobileCreateMeetingModal(carryData) {
      const modal = document.getElementById('modalMobileCreateMeeting');
      if (!modal) return;
      modal.classList.remove('hidden');

      const now = new Date();
      now.setDate(now.getDate() + 1);
      now.setHours(9, 0, 0, 0);
      const pad2 = n => String(n).padStart(2, '0');
      const toLocalIso = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
      document.getElementById('mobApptStart').value = toLocalIso(now);
      now.setHours(10, 0, 0, 0);
      document.getElementById('mobApptEnd').value = toLocalIso(now);

      MobileMeetingState.createAttendeeSelected.clear();
      const banner = document.getElementById('mobCreateCarryBanner');
      if (carryData && carryData.seriesId) {
        MobileMeetingState.carryOverContext = carryData;
        document.getElementById('mobApptTitle').value = carryData.suggestedTitle || '';
        document.getElementById('mobApptLocation').value = carryData.suggestedLocation || '';
        document.getElementById('mobApptDesc').value = carryData.suggestedDescription || '';
        (carryData.attendeeCodes || []).forEach(c => MobileMeetingState.createAttendeeSelected.add(String(c).toUpperCase()));
        if (banner) {
          banner.innerText = `🔁 นัดประชุมต่อเนื่อง ครั้งที่ ${carryData.nextSessionNo || 2} (${carryData.seriesId})`;
          banner.classList.remove('hidden');
        }
      } else {
        MobileMeetingState.carryOverContext = null;
        document.getElementById('mobApptTitle').value = '';
        document.getElementById('mobApptLocation').value = '';
        document.getElementById('mobApptDesc').value = '';
        if (banner) banner.classList.add('hidden');
      }

      await ensureMobileMeetingInitialData_();
      renderMobileCreateAttendeeList();
    }

    function closeMobileCreateMeetingModal() {
      const modal = document.getElementById('modalMobileCreateMeeting');
      if (modal) modal.classList.add('hidden');
    }

    function renderMobileCreateAttendeeList() {
      const box = document.getElementById('mobApptAttendeeList');
      const cnt = document.getElementById('mobApptAttendeeCount');
      const q = document.getElementById('mobApptAttendeeSearch') ? document.getElementById('mobApptAttendeeSearch').value.trim().toLowerCase() : '';
      if (cnt) cnt.innerText = MobileMeetingState.createAttendeeSelected.size;
      if (!box) return;

      const staff = (MobileMeetingState.initialData && MobileMeetingState.initialData.employees) ? MobileMeetingState.initialData.employees : [];
      const filtered = staff.filter(e => {
        if (!q && !e.isSupervisor && !MobileMeetingState.createAttendeeSelected.has(String(e.code).toUpperCase())) return false;
        if (!q) return true;
        return (e.code || '').toLowerCase().includes(q) ||
               (e.name || '').toLowerCase().includes(q) ||
               (e.nickname || '').toLowerCase().includes(q) ||
               (e.dept || '').toLowerCase().includes(q);
      }).slice(0, 60);

      box.innerHTML = filtered.map(e => {
        const codeUp = String(e.code || '').toUpperCase();
        const checked = MobileMeetingState.createAttendeeSelected.has(codeUp);
        const nick = e.nickname && e.nickname !== '-' ? ` (${e.nickname})` : '';
        return `
          <label class="flex items-center gap-2 p-2 rounded-xl border ${checked ? 'bg-sky-50 border-sky-300' : 'bg-white border-slate-200'} cursor-pointer text-[11px]">
            <input type="checkbox" onchange="toggleMobileCreateAttendee('${escMobMeet_(codeUp)}')" ${checked ? 'checked' : ''} class="rounded text-sky-600">
            <span class="font-bold text-slate-800 truncate">${escMobMeet_(e.name)}${escMobMeet_(nick)}</span>
            <span class="ml-auto text-[10px] text-slate-400 shrink-0">${escMobMeet_(e.dept)}</span>
          </label>
        `;
      }).join('') || '<div class="text-center text-[11px] text-slate-400 py-3">ไม่พบรายชื่อ</div>';
    }

    function toggleMobileCreateAttendee(codeUp) {
      if (MobileMeetingState.createAttendeeSelected.has(codeUp)) MobileMeetingState.createAttendeeSelected.delete(codeUp);
      else MobileMeetingState.createAttendeeSelected.add(codeUp);
      renderMobileCreateAttendeeList();
    }

    async function submitMobileCreateMeeting(e) {
      e.preventDefault();
      const attendees = Array.from(MobileMeetingState.createAttendeeSelected);
      if (attendees.length === 0) {
        showToast('กรุณาเลือกผู้เข้าร่วมประชุมอย่างน้อย 1 ท่าน', 'error');
        return;
      }
      const btn = document.getElementById('btnMobSubmitCreateAppt');
      if (btn) { btn.disabled = true; btn.innerText = 'กำลังบันทึก & ส่ง LINE...'; }

      const carry = MobileMeetingState.carryOverContext;
      try {
        const res = await postApiRequest({
          action: 'createMeetingAppointment',
          organizerId: getMobMeetEmpId_(),
          title: document.getElementById('mobApptTitle').value.trim(),
          startDateTime: document.getElementById('mobApptStart').value.replace('T', ' '),
          endDateTime: document.getElementById('mobApptEnd').value.replace('T', ' '),
          location: document.getElementById('mobApptLocation').value.trim(),
          description: document.getElementById('mobApptDesc').value.trim(),
          attendees: attendees,
          seriesId: carry ? carry.seriesId : '',
          sessionNo: carry ? carry.nextSessionNo : 1,
          parentAppointmentNo: carry ? carry.parentAppointmentNo : '',
          parentMinutesNo: carry ? carry.parentMinutesNo : ''
        });
        if (res && res.status === 'success') {
          MobileMeetingState.carryOverContext = null;
          showToast(res.message || 'สร้างนัดหมายเรียบร้อยแล้ว');
          closeMobileCreateMeetingModal();
          switchMobileMeetingTab('APPT');
        } else {
          showToast((res && res.message) || 'สร้างนัดหมายไม่สำเร็จ', 'error');
        }
      } catch (err) {
        showToast('เกิดข้อผิดพลาด: ' + err.message, 'error');
      } finally {
        if (btn) { btn.disabled = false; btn.innerText = '📅 สร้างนัดหมาย & แจ้ง LINE'; }
      }
    }

    window.MobileMeetingState = MobileMeetingState;
    window.initMobileMeetingHubView = initMobileMeetingHubView;
    window.switchMobileMeetingTab = switchMobileMeetingTab;
    window.onMobileMeetingSearch = onMobileMeetingSearch;
    window.loadMobileMeetingAppointments = loadMobileMeetingAppointments;
    window.respondMobileApptQuick = respondMobileApptQuick;
    window.loadMobileMeetingMinutes = loadMobileMeetingMinutes;
    window.askMobileMeetingHistoryAi = askMobileMeetingHistoryAi;
    window.setMobileMeetingActionScope = setMobileMeetingActionScope;
    window.loadMobileMeetingActions = loadMobileMeetingActions;
    window.updateMobileMeetingActionStatus = updateMobileMeetingActionStatus;
    window.openMobileMinutesForAppt = openMobileMinutesForAppt;
    window.openMobileMinutesByNo = openMobileMinutesByNo;
    window.openMobileMinutesStudioModal = openMobileMinutesStudioModal;
    window.closeMobileMinutesStudioModal = closeMobileMinutesStudioModal;
    window.removeMobileMinutesAttendee = removeMobileMinutesAttendee;
    window.addMobileMinutesAttendeeFromInput = addMobileMinutesAttendeeFromInput;
    window.switchMobileMinutesLangTab = switchMobileMinutesLangTab;
    window.addMobileMinutesAgenda = addMobileMinutesAgenda;
    window.addMobileMinutesActionItem = addMobileMinutesActionItem;
    window.toggleMobileMeetingLiveMic = toggleMobileMeetingLiveMic;
    window.stopMobileMeetingLiveMic = stopMobileMeetingLiveMic;
    window.handleMobileMeetingAudioFile = handleMobileMeetingAudioFile;
    window.handleMobileMeetingWhiteboard = handleMobileMeetingWhiteboard;
    window.renderMobileMinutesWhiteboard_ = renderMobileMinutesWhiteboard_;
    window.renderMobileMinutesAgendas_ = renderMobileMinutesAgendas_;
    window.renderMobileMinutesActions_ = renderMobileMinutesActions_;
    window.runMobileMeetingAiSynthesis = runMobileMeetingAiSynthesis;
    window.translateMobileMinutesAi = translateMobileMinutesAi;
    window.saveMobileMeetingMinutes = saveMobileMeetingMinutes;
    window.triggerMobileFollowUpMeeting = triggerMobileFollowUpMeeting;
    window.openMobileCreateMeetingModal = openMobileCreateMeetingModal;
    window.closeMobileCreateMeetingModal = closeMobileCreateMeetingModal;
    window.renderMobileCreateAttendeeList = renderMobileCreateAttendeeList;
    window.toggleMobileCreateAttendee = toggleMobileCreateAttendee;
    window.submitMobileCreateMeeting = submitMobileCreateMeeting;

