/**
 * SHANTAZ — Machine Tracker Google Sheet mirror  (Apps Script, V8, no libraries)
 *
 * ERP (Supabase) ──► the Sheet, about every minute. ONE WAY ONLY.
 * Nothing typed in the Sheet is ever sent back to the ERP.
 *
 * This is a STANDALONE Apps Script project owned by the owner only. It is NOT bound
 * to the spreadsheet, so people who can edit the spreadsheet cannot see this code or
 * its Script Properties (ERP key, sync secret).
 *
 * Script Properties the owner fills in (Project Settings → Script properties):
 *   SHEET_ID      – the id in the spreadsheet link  …/spreadsheets/d/<SHEET_ID>/edit
 *   SUPABASE_URL  – https://<ref>.supabase.co
 *   SUPABASE_KEY  – the PUBLISHABLE key (sb_publishable_… or legacy anon eyJ…). Never a secret key.
 * The script creates SYNC_SECRET itself and never prints it.
 *
 * Run from the editor (Run ▸ function), output appears in the Execution log:
 *   setup            – checks settings, builds every tab, prints the pairing code + approve SQL
 *   startAutoSync    – 1-minute sync, nightly backup (~23:30 IST), edit-time stamps
 *   refreshNow       – full rebuild now
 *   status           – last sync, last error, triggers
 *   showPairingCode  – prints the pairing code + approve SQL again
 *
 * Layout of the file
 *   1. Settings and design tokens
 *   2. Small pure helpers (dates, text)
 *   3. Pure transforms: ERP data -> rows        (tested in test/transform.test.mjs)
 *   4. Tab definitions + overview layout (pure)
 *   5. Sheet writing (SpreadsheetApp)
 *   6. Sync engine, owner functions, triggers, backup
 */

// ═════════════════════════════════════════════ 1. SETTINGS + DESIGN TOKENS
// Parts the ERP can send. 'recent' (newest 10 activity rows) shares the activity fingerprint.
var PARTS = ['machines', 'handovers', 'pending_items', 'receipts', 'bom_issues',
             'checklists', 'activity', 'recent', 'users', 'boms'];

var STAGES = ['BOM Issued', 'Assembly', 'Mechanical', 'Electrical', 'Trial', 'Ready'];
var WORK_DEPTS = ['Assembly', 'Mechanical', 'Electrical', 'Trial'];
var BASE_DEPTS = ['Stores', 'Assembly', 'Mechanical', 'Electrical', 'Trial', 'Ready'];

var TITLE_ROW = 1, SUB_ROW = 2, HEAD_ROW = 3, DATA_ROW = 4;  // synced tabs
var ENTRY_EXAMPLE_ROW = 4, ENTRY_FIRST_ROW = 5, ENTRY_ROWS = 500;  // entry tabs

var TIME_REFRESH_MIN = 15;     // rebuild time-based tabs (time in dept, late) this often
var ACTIVITY_EVERY_MIN = 15;   // the big activity part is refetched at most this often
var HEALTH_EVERY_MIN = 3;      // "last good sync" cell is written at most this often
var STALE_MIN = 5;             // banner turns red when the last good sync is older than this
var NIGHT_FROM = 21, NIGHT_TO = 7;   // IST hours with a slower sync (saves Apps Script quota)
var NIGHT_EVERY_MIN = 5;       // at night sync every N minutes (set 1 to sync every minute all night)
var NIGHT_STALE_MIN = 11;      // red banner threshold at night
var HEALTH_COL = 40;           // Overview column AN (hidden): AN2 = last good sync, AN3 = state
var BACKUP_KEEP = 14;
var BACKUP_FOLDER = 'SHANTAZ MT Sheet Backups';
var FONT = 'Roboto';

// Design tokens (DESIGN-V2.md §2). Change colours and sizes here only.
var C = {
  ink: '#16233B', inkSoft: '#4A5872', muted: '#7A869A', line: '#E3E8EF', paper: '#FFFFFF', band: '#F7F9FC',
  head: '#E8EDF5', headInk: '#16233B', page: '#F3F5F9',
  accent: '#F2A900', accentInk: '#9A5B00',
  ok: '#1E7F4F', okBg: '#E3F4EA', okStrong: '#1E7F4F',
  warn: '#9A5B00', warnBg: '#FEF1D6', warnStrong: '#B7791F',
  bad: '#A3231B', badBg: '#FBE3E1', badStrong: '#A3231B', badRow: '#FDF1F0',
  info: '#1F4E8C', infoBg: '#E1EEFB', grey: '#5B6577', greyBg: '#EEF1F5',
  input: '#FFF9DB', auto: '#EEF1F5', example: '#7A869A', navBg: '#16233B', navInk: '#FFFFFF', chart: '#2F6FD6',
  tile_neutral: '#FFFFFF', tile_info: '#E1EEFB', tile_ok: '#E3F4EA', tile_warn: '#FEF1D6', tile_bad: '#FBE3E1',
  stage: { 'BOM Issued': '#ECEFF3', 'Assembly': '#E1EEFB', 'Mechanical': '#ECE6F8',
           'Electrical': '#FFF4CF', 'Trial': '#DDF3F0', 'Ready': '#E2F3E6' },
  stageInk: { 'BOM Issued': '#44536B', 'Assembly': '#1F4E8C', 'Mechanical': '#4B3592',
              'Electrical': '#7A5A00', 'Trial': '#11645B', 'Ready': '#1C6B3A' },
  tab: { overview: '#16233B', find: '#F2A900', machines: '#2F6FD6', racks: '#5B6B86', stages: '#7B5BD6',
         pending: '#D4A100', received: '#2E9E5A', bom: '#1A9C8C', serial: '#7B5BD6', check: '#2E9E5A',
         hold: '#A3231B', cert: '#D4A100', activity: '#7A869A', emergency: '#A3231B', notes: '#F2A900', help: '#16233B' }
};
// Type sizes in pt (DESIGN-V2.md §2.3). Big numbers for people who read little.
var T = { body: 11, head: 10, small: 9, sub: 11, title: 18, ovTitle: 20, section: 12, banner: 13,
          tileLabel: 10, tileValue: 26, feed: 11, feedIcon: 14, nav: 10, cardValue: 13, prog: 12,
          findInput: 20, entry: 12, entryHead: 12, entryInput: 14, entrySub: 12, rowH: 30 };

var DATE_FMT = 'dd mmm, h:mm am/pm';      // 07 Dec, 3:40 pm
var DAY_FMT = 'dd mmm yyyy';
var TEXT_DATE = 'dd mmm, h:mm am/pm';

// ═════════════════════════════════════════════ 2. PURE HELPERS
var IST_OFFSET_MS = 330 * 60000;

function toDate_(v) {
  if (v === null || v === undefined || v === '') return '';
  var s = String(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) s += 'T00:00:00+05:30';
  var d = new Date(s);
  return isNaN(d.getTime()) ? '' : d;
}
function ms_(v) { var d = toDate_(v); return d ? d.getTime() : 0; }
function istDay_(msVal) { return new Date(msVal + IST_OFFSET_MS).toISOString().slice(0, 10); }
function istClock_(msVal) { return new Date(msVal + IST_OFFSET_MS).toISOString().slice(11, 19); }

function durText_(min) {
  if (min === null || min === undefined || min === '' || isNaN(min)) return '';
  min = Math.max(0, Math.round(Number(min)));
  if (min < 1) return '<1m';
  if (min < 60) return min + 'm';
  var d = Math.floor(min / 1440), h = Math.floor((min % 1440) / 60), m = min % 60;
  if (d > 0) return d + 'd' + (h ? ' ' + h + 'h' : '');
  return h + 'h' + (m ? ' ' + m + 'm' : '');   // same compact form in every tab: 45m · 4h 15m · 2d 6h
}
function pretty_(s) {
  if (!s) return '';
  s = String(s).replace(/_/g, ' ').trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}
function txt_(v) { return v === null || v === undefined ? '' : String(v); }
function num_(v) { return v === null || v === undefined || v === '' || isNaN(Number(v)) ? '' : Number(v); }
function yes_(b) { return b ? 'YES' : ''; }
function tick_(b) { return b === true ? '✔' : (b === false ? '✘' : txt_(b)); }
function short_(s, n) { s = txt_(s).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; }

/** Lookups shared by every transform. */
function buildIndex_(data) {
  var idx = { userName: {}, machine: {}, bom: {}, now: Date.now() };
  (data.users || []).forEach(function (u) { idx.userName[u.id] = u.full_name || u.username || ''; });
  (data.machines || []).forEach(function (m) { idx.machine[m.id] = m; });
  (data.boms || []).forEach(function (b) { idx.bom[b.key] = b; });
  return idx;
}
function who_(idx, id, fallback) { return (id && idx.userName[id]) || fallback || ''; }
function modelOf_(idx, bomKey, label) {
  return label || (idx.bom[bomKey] && idx.bom[bomKey].label) || bomKey || '';
}
function serialOf_(idx, machineId) { var m = idx.machine[machineId]; return m ? (m.serial_no || '') : (machineId ? '#' + machineId : ''); }
function machineModel_(idx, machineId) { var m = idx.machine[machineId]; return m ? modelOf_(idx, m.bom_key, m.bom_label) : ''; }

/** Rack slot "M-10-1#2" -> { rack: "M-10", slot: "2", label: "M-10 (2)" } (same rule as the ERP). */
function rackParts_(slotId) {
  var m = /^([A-Z])-([^-]+)-(\d+)#(\d+)$/.exec(txt_(slotId));
  if (!m) return { rack: txt_(slotId), slot: '', label: txt_(slotId) };
  var slot = m[3] === '1' ? m[4] : m[3] + '.' + m[4];
  return { rack: m[1] + '-' + m[2], slot: slot, label: m[1] + '-' + m[2] + ' (' + slot + ')' };
}

/** Minutes the machine is expected to stay in its current department (0 = unknown). */
function expectedMin_(idx, m) {
  var dept = m.current_department;
  var own = m.dept_durations && m.dept_durations[dept];
  if (own && own.minutes) return Number(own.minutes);
  var b = idx.bom[m.bom_key];
  var bd = b && b.dept_durations && b.dept_durations[dept];
  return bd && bd.minutes ? Number(bd.minutes) : 0;
}

/** Live state of one machine, used by Machines + Overview. */
function machineState_(idx, m) {
  var active = m.status !== 'completed' && m.stage !== 'Ready';
  var inDeptMin = m.department_entered_at ? Math.max(0, Math.round((idx.now - ms_(m.department_entered_at)) / 60000)) : null;
  var exp = expectedMin_(idx, m);
  var working = active && WORK_DEPTS.indexOf(m.current_department) >= 0 && m.stage !== 'BOM Issued';
  var lateBy = working && exp && inDeptMin !== null && inDeptMin > exp ? inDeptMin - exp : 0;
  var status;
  if (!active) status = 'Ready / completed';
  else if (m.stage === 'BOM Issued') status = m.rack_slot ? 'On rack' : 'BOM issued';
  else if (m.pending_handover_id) status = 'Waiting for accept';
  else status = 'In production';
  return { active: active, working: working, inDeptMin: inDeptMin, expected: exp, lateBy: lateBy,
           status: status, hold: !!m.hold_active };
}

// ═════════════════════════════════════════════ 3. TRANSFORMS (data -> rows)
// Each returns { headers, rows } and, for grouped tabs, groups: [{ band, n }]
// (band = row index of the machine band row, n = child rows under it).
// Every list is newest first. Dates are Date objects.

var STAGE_ICON = { 'BOM Issued': '📦', 'Assembly': '🔧', 'Mechanical': '⚙️', 'Electrical': '⚡', 'Trial': '🧪', 'Ready': '✅' };
var DEPT_ICON = { 'Stores': '🏬', 'Assembly': '🔧', 'Mechanical': '⚙️', 'Electrical': '⚡', 'Trial': '🧪', 'Ready': '✅', 'BOM Issued': '📦' };
function stageChip_(s) { return s ? (STAGE_ICON[s] || '•') + ' ' + s : ''; }
function deptChip_(d) { return d ? (DEPT_ICON[d] || '🏷️') + ' ' + d : ''; }

/** Short model for narrow columns: the BOM key ("SRM-20"), else the first words of the name. */
function shortModel_(idx, bomKey, label) {
  if (bomKey) return String(bomKey);
  var full = label || '';
  var words = full.split(/\s+/).filter(Boolean);
  var out = words.slice(0, 2).join(' ');
  return out.length > 14 ? words[0] : out;
}
function machineShort_(idx, machineId) { var m = idx.machine[machineId]; return m ? shortModel_(idx, m.bom_key, m.bom_label) : ''; }

/** Stage progress 0..5 (BOM Issued = 0, Ready = 5) and a bar people can read without words. */
function stageStep_(stage) { var i = STAGES.indexOf(stage); return i < 0 ? 0 : i; }
function progressBar_(stage) {
  var n = stageStep_(stage), bar = '';
  for (var i = 1; i <= 5; i++) bar += i <= n ? '▰' : '▱';
  return bar + '  ' + n + '/5';
}

/** One status chip per machine: icon + word, never colour alone. */
function machineChip_(s) {
  if (s.hold) return '⛔ On hold';
  if (s.lateBy) return '🔴 Late';
  if (s.status === 'Waiting for accept') return '🟡 Waiting accept';
  if (s.status === 'Ready / completed') return '🟢 Ready';
  if (s.status === 'On rack') return '⚪ On rack';
  if (s.status === 'BOM issued') return '📦 BOM issued';
  return '🔵 In production';
}

/** Work time of a hand-over; '' when the ERP could not know it (no start recorded). */
function workTook_(h) {
  var v = h.actual_duration_minutes;
  if (v === null || v === undefined || v === '') return '';
  if (Number(v) === 0) return (h.from_department === 'Assembly' || h.from_department === 'BOM Issued') ? '' : '<1m';
  return durText_(v);
}

var PART_TYPES = [['Motor', /motor/i], ['Gearbox', /gear\s*box|gearbox/i], ['Drive / VFD', /\bvfd\b|drive|inverter/i],
                  ['PLC', /\bplc\b/i], ['HMI', /\bhmi\b|display|touch/i], ['Controller', /controller|control card/i],
                  ['Pump', /pump/i], ['Heater', /heater/i], ['Sensor', /sensor/i]];
function partType_(name, code) {
  var s2 = (name || '') + ' ' + (code || '');
  for (var i = 0; i < PART_TYPES.length; i++) if (PART_TYPES[i][1].test(s2)) return PART_TYPES[i][0];
  return 'Other critical';
}
var JOURNEY = ['Assembly', 'Mechanical', 'Electrical', 'Trial', 'Ready'];
var CHECK_DEPTS = ['Assembly', 'Mechanical', 'Electrical', 'Trial'];

/**
 * 🏭 Machine Board: ONE row per machine, everything across columns (scroll sideways).
 * Groups: Identity · Now · Journey · Parts · Pending · Checks · Trial certificate.
 * Columns up to 'Step' are fixed (Find Machine reads them); part columns depend on the data.
 */
function tBoard_(data, idx) {
  var hoBy = {}, pendBy = {}, recBy = {}, chkBy = {}, serBy = {};
  (data.handovers || []).forEach(function (h) { (hoBy[h.machine_id] = hoBy[h.machine_id] || []).push(h); });
  (data.pending_items || []).forEach(function (p) { (pendBy[p.machine_id] = pendBy[p.machine_id] || []).push(p); });
  (data.receipts || []).forEach(function (r) { recBy[r.machine_id] = (recBy[r.machine_id] || 0) + 1; });
  (data.checklists || []).forEach(function (c) {
    var k = c.machine_id + '|' + c.department, a = Array.isArray(c.answers) ? c.answers : [];
    var o = chkBy[k] = chkBy[k] || { done: 0, total: 0 };
    a.forEach(function (x) { o.total++; if (x.checked) o.done++; });
  });
  var serialOfId = {};
  (data.machines || []).forEach(function (m) { serialOfId[m.serial_no] = m.id; });
  var types = [];
  function addSerial(mid, type, s) {
    if (mid === undefined || mid === null || !s) return;
    var o = serBy[mid] = serBy[mid] || {};
    (o[type] = o[type] || []).push(s);
    if (type !== 'Other critical' && types.indexOf(type) < 0) types.push(type);
  }
  (data.bom_issues || []).forEach(function (o) {
    (o.items || []).forEach(function (it) { bomSerials_(it).forEach(function (s) { addSerial(serialOfId[o.serial_no], partType_(it.name, it.code), s); }); });
  });
  (data.pending_items || []).forEach(function (p) { if (p.part_serial_no) addSerial(p.machine_id, partType_(p.item_name || p.description, p.item_code), p.part_serial_no); });
  (data.receipts || []).forEach(function (r) { verifSerials_(r.verification).forEach(function (s) { addSerial(r.machine_id, partType_(r.item_name, r.item_code), s); }); });
  types.sort(function (a, b) { return PART_TYPES.map(function (t) { return t[0]; }).indexOf(a) - PART_TYPES.map(function (t) { return t[0]; }).indexOf(b); });
  types.push('Other critical');

  var list = (data.machines || []).slice().sort(function (a, b) {
    var sa = machineState_(idx, a), sb = machineState_(idx, b);
    if (sa.active !== sb.active) return sa.active ? -1 : 1;
    return lastUpdate_(b, hoBy[b.id]) - lastUpdate_(a, hoBy[a.id]);
  });
  var headers = ['Machine serial', 'Model', 'Model name', 'Stage', 'Status', 'Department', 'Time in dept', 'Target',
                 'Late by', 'Hold reason', 'Rack', 'Last update', 'Last action', 'Step'];
  JOURNEY.forEach(function (st) { headers.push(st, st + ' · accepted', st + ' · took', st + ' · late by'); });
  types.forEach(function (t) { headers.push(t === 'Other critical' ? 'Other critical' : t + ' serial'); });
  headers.push('Open jobs', 'Open items', 'Parts received');
  CHECK_DEPTS.forEach(function (d) { headers.push('Checks · ' + d); });
  headers.push('Trial date', 'Checked by', 'Trial result');

  var rows = list.map(function (m) {
    var s = machineState_(idx, m), hos = (hoBy[m.id] || []).slice().sort(function (a, b) { return ms_(b.sent_at) - ms_(a.sent_at); });
    var step = stageStep_(m.stage);
    var row = [txt_(m.serial_no), shortModel_(idx, m.bom_key, m.bom_label), modelOf_(idx, m.bom_key, m.bom_label),
      stageChip_(m.stage), machineChip_(s), deptChip_(m.current_department), s.active ? durText_(s.inDeptMin) : '',
      s.working && s.expected ? durText_(s.expected) : '', s.lateBy ? '🔴 ' + durText_(s.lateBy) : '',
      s.hold ? '⛔ ' + txt_(m.hold_reason) : '', m.rack_slot ? rackParts_(m.rack_slot).label : '',
      toDate_(lastUpdate_(m, hoBy[m.id]) || ''), lastAction_(hos[0]), step];
    JOURNEY.forEach(function (st, i) {
      var k = i + 1;
      var into = hos.filter(function (h) { return h.to_department === st && h.status === 'accepted'; })[0];
      var out = hos.filter(function (h) { return h.from_department === st && h.status !== 'cancelled'; })[0];
      row.push(step > k || (k === 5 && step === 5) ? '✅' : step === k ? '👉' : '⬜',
               into ? toDate_(into.accepted_at) : '', out ? workTook_(out) : '',
               out && out.overrun_minutes > 0 ? '🔴 ' + durText_(out.overrun_minutes) : '');
    });
    var ser = serBy[m.id] || {};
    types.forEach(function (t) { row.push((ser[t] || []).join(', ')); });
    var open = (pendBy[m.id] || []).filter(function (p) { return p.status === 'open'; });
    row.push(open.length || '', open.map(function (p) { return p.item_name || p.description; }).filter(Boolean).join(', '),
             recBy[m.id] || '');
    CHECK_DEPTS.forEach(function (d) {
      var o = chkBy[m.id + '|' + d];
      row.push(o ? (o.done === o.total ? '✅ ' : '❌ ') + o.done + '/' + o.total : '');
    });
    var tc = m.trial_certificate && typeof m.trial_certificate === 'object' && Object.keys(m.trial_certificate).length ? m.trial_certificate : null;
    row.push(tc ? toDate_(tc.trialDate) : '', tc ? txt_(tc.checkByName).trim() : '', tc ? '✅ Certified' : '');
    return row;
  });
  return { headers: headers, rows: rows };
}
function lastUpdate_(m, hos) {
  var t = Math.max(ms_(m.updated_at), ms_(m.department_entered_at), ms_(m.hold_at));
  (hos || []).forEach(function (h) { t = Math.max(t, ms_(h.sent_at), ms_(h.accepted_at)); });
  return t || 0;
}
function lastAction_(h) {
  if (!h) return '';
  if (h.status === 'accepted') return '✅ Accepted in ' + h.to_department;
  if (h.status === 'cancelled') return '↩️ Pulled back to ' + h.from_department;
  return '🟡 Sent ' + h.from_department + ' → ' + h.to_department;
}
/** Board column groups for the colour band in row 2: [label, first header, colour]. */
function boardBands_(headers) {
  var out = [], marks = [['🏷️ Identity', 'Machine serial', C.head], ['📍 Now', 'Stage', C.infoBg]];
  JOURNEY.forEach(function (st) { marks.push(['🛤️ ' + st, st, C.stage[st]]); });
  var firstPart = headers.filter(function (h) { return / serial$/.test(h) && h !== 'Machine serial' || h === 'Other critical'; })[0];
  if (firstPart) marks.push(['🔩 Parts', firstPart, '#F3E8FF']);
  marks.push(['⏳ Pending', 'Open jobs', C.warnBg], ['✅ Checks', 'Checks · Assembly', C.okBg], ['📜 Trial', 'Trial date', '#FFF4CF']);
  marks.forEach(function (mk, i) {
    var c = headers.indexOf(mk[1]) + 1;
    var next = i + 1 < marks.length ? headers.indexOf(marks[i + 1][1]) + 1 : headers.length + 1;
    if (c > 0) out.push({ label: mk[0], col: c, n: next - c, color: mk[2] });
  });
  return out;
}

function tStageHistory_(data, idx) {
  var rows = (data.handovers || []).slice()
    .sort(function (a, b) { return ms_(b.accepted_at || b.sent_at) - ms_(a.accepted_at || a.sent_at) || b.id - a.id; })
    .map(function (h) {
      var waitMin = h.accepted_at && h.sent_at ? Math.round((ms_(h.accepted_at) - ms_(h.sent_at)) / 60000) : '';
      var status = h.status === 'accepted' ? '✅ Accepted' : h.status === 'cancelled' ? '↩️ Pulled back' : '🟡 Waiting';
      var m = idx.machine[h.machine_id];
      return [toDate_(h.accepted_at || h.sent_at), txt_(h.serial_no) || serialOf_(idx, h.machine_id),
              shortModel_(idx, h.bom_key || (m && m.bom_key), m && m.bom_label),
              deptChip_(h.from_department), deptChip_(h.to_department),
              status + (h.status === 'cancelled' && h.cancellation_reason ? ' — ' + h.cancellation_reason : ''),
              h.main_employee_name || who_(idx, h.sent_by), toDate_(h.sent_at),
              h.accepted_by_name || who_(idx, h.accepted_by), toDate_(h.accepted_at),
              workTook_(h), durText_(h.expected_duration_minutes),
              h.overrun_minutes > 0 ? '🔴 ' + durText_(h.overrun_minutes) : '', txt_(h.overrun_narration),
              waitMin === '' ? '' : durText_(waitMin)];
    });
  return { headers: ['Time', 'Machine serial', 'Model', 'From', 'To', 'Status', 'Sent by', 'Sent at', 'Accepted by',
                     'Accepted at', 'Work took', 'Target', 'Late by', 'Late reason', 'Waited to accept'], rows: rows };
}

function tPendingJobs_(data, idx) {
  var rows = (data.pending_items || []).slice()
    .sort(function (a, b) {
      var oa = a.status === 'open' ? 0 : 1, ob = b.status === 'open' ? 0 : 1;
      return oa - ob || ms_(b.received_at || b.resolved_at || b.raised_at) - ms_(a.received_at || a.resolved_at || a.raised_at);
    })
    .map(function (p) {
      var item = [p.item_code, p.item_name].filter(Boolean).join(' · ');
      var what = item ? item + (p.description && p.description !== p.item_name ? ' — ' + p.description : '') : txt_(p.description);
      var notes = [p.reason, p.received_notes, p.resolution_notes].filter(Boolean).join(' | ');
      return [
        p.status === 'open' ? '🟠 Open' : '🟢 Done', serialOf_(idx, p.machine_id), machineShort_(idx, p.machine_id),
        p.kind === 'fault' ? '⚠️ Problem' : '🔩 Owed', what, num_(p.qty), num_(p.received_qty),
        deptChip_(p.assigned_department), deptChip_(p.raised_in_department), who_(idx, p.raised_by), toDate_(p.raised_at),
        p.critical ? '🔴 Critical' : '', txt_(p.part_serial_no), toDate_(p.resolved_at || p.received_at), notes
      ];
    });
  return { headers: ['Status', 'Machine serial', 'Model', 'Type', 'What is pending', 'Qty', 'Received',
                     'Assigned to', 'Raised in', 'Raised by', 'Raised at', 'Critical', 'Part serial',
                     'Closed at', 'Notes'], rows: rows };
}

function verifSerials_(v) {
  if (!v || typeof v !== 'object') return [];
  var out = [];
  ['serial', 'serialNo', 'partSerialNo'].forEach(function (k) { if (v[k]) out.push(String(v[k])); });
  if (Array.isArray(v.serials)) v.serials.forEach(function (s) { if (s) out.push(String(s)); });
  return out;
}

function bomSerials_(it) {
  var ci = it && it.criticalInput;
  return ci && ci.type === 'serial' && Array.isArray(ci.serials) ? ci.serials.filter(Boolean).map(String) : [];
}

function tCriticalSerials_(data, idx) {
  var rows = [];
  (data.bom_issues || []).forEach(function (o) {
    (o.items || []).forEach(function (it) {
      bomSerials_(it).forEach(function (s) {
        rows.push([toDate_(o.created_at || o.event_date), txt_(o.serial_no), shortModel_(idx, o.ref, o.label),
                   partType_(it.name, it.code), txt_(it.code), txt_(it.name), s, '🧾 BOM issue']);
      });
    });
  });
  (data.pending_items || []).forEach(function (p) {
    if (p.part_serial_no) rows.push([toDate_(p.received_at || p.raised_at), serialOf_(idx, p.machine_id), machineShort_(idx, p.machine_id),
      partType_(p.item_name || p.description, p.item_code), txt_(p.item_code), txt_(p.item_name || p.description), txt_(p.part_serial_no), '⏳ Pending job']);
  });
  (data.receipts || []).forEach(function (r) {
    verifSerials_(r.verification).forEach(function (s) {
      rows.push([toDate_(r.received_at), serialOf_(idx, r.machine_id), machineShort_(idx, r.machine_id),
                 partType_(r.item_name, r.item_code), txt_(r.item_code), txt_(r.item_name), s, '📦 Part received']);
    });
  });
  rows.sort(function (a, b) { return (b[0] ? b[0].getTime() : 0) - (a[0] ? a[0].getTime() : 0); });
  return { headers: ['Date', 'Machine serial', 'Model', 'Part type', 'Item code', 'Item', 'Part serial no', 'Source'], rows: rows };
}

var ACTIVITY_WORDS = {
  handover_sent: ['🔁', 'Sent to next department'], handover_accepted: ['✅', 'Accepted'],
  handover_pulled_back: ['↩️', 'Pulled back'], handover_released: ['🚀', 'Released from rack'],
  machine_created: ['🆕', 'Machine created'], machine_completed: ['🏁', 'Machine ready'],
  machine_stage: ['🔁', 'Stage changed'], machine_hold_set: ['⛔', 'Put on hold'],
  machine_hold_released: ['▶️', 'Hold released'], pending_item_raised: ['⏳', 'Pending job raised'],
  pending_item_resolved: ['✔️', 'Pending job done'], pending_item_received: ['📦', 'Part received'],
  pending_item_completed_on_receipt: ['✔️', 'Pending job done'], pending_item_issued: ['📤', 'Part issued'],
  critical_serial_corrected: ['🔖', 'Critical serial corrected'], rack_slot_assigned: ['🗄️', 'Placed on rack'], rack_slot_released: ['🗄️', 'Left rack'],
  machine_rack_removed: ['🗄️', 'Removed from rack'], outward_bom: ['🧾', 'BOM issued'],
  outward_manual: ['🧾', 'Parts issued'], production_started: ['🏁', 'Production started'],
  department_rated: ['⭐', 'Department rated'], attachment_uploaded: ['📷', 'Photo / file added'],
  attachment_deleted: ['🗑️', 'Photo / file removed'], machine_deleted: ['🗑️', 'Machine deleted'],
  checklist_submitted_finish: ['☑️', 'Checklist done'], checklist_submitted_accept: ['☑️', 'Checklist done'],
  checklist_submitted_assembly_start: ['☑️', 'Checklist done'], acting_main_assigned: ['👤', 'Main worker set'],
  handover_overrun_narrated: ['📝', 'Late reason written'], pending_fulfilled: ['📦', 'Pending stock filled'],
  pending_cleared: ['✔️', 'Pending stock cleared'], bom_created: ['🧾', 'BOM created'],
  bom_updated: ['🧾', 'BOM changed'], bom_deleted: ['🗑️', 'BOM deleted'], bom_renamed: ['🧾', 'BOM renamed'],
  bom_duplicated: ['🧾', 'BOM copied'], bom_checklist_changed: ['☑️', 'Checklist changed']
};
function actWords_(type) {
  if (ACTIVITY_WORDS[type]) return ACTIVITY_WORDS[type];
  var t = String(type || '');
  var icon = /serial/.test(t) ? '🔖' : /checklist/.test(t) ? '✅' : /hold/.test(t) ? '⛔' : /bom|outward/.test(t) ? '🧾'
    : /pending|part|receiv|inward/.test(t) ? '📦' : /stage|handover|move|transfer|rack/.test(t) ? '🔁'
    : /creat|new/.test(t) ? '🆕' : /delet|remov/.test(t) ? '🗑️' : '✏️';
  return [icon, pretty_(t)];
}
function activityDetail_(a) {
  var d = a.details || {}, extra = [];
  ['reason', 'notes', 'description', 'note'].forEach(function (k) {
    if (d[k] && typeof d[k] === 'string' && txt_(a.action).indexOf(d[k]) < 0) extra.push(d[k]);
  });
  return short_([a.action].concat(extra).filter(Boolean).join(' — '), 300);
}
var ROLE_WORDS = { super_admin: 'Super Admin', admin: 'Admin', dept_staff: 'Department Staff',
                   production: 'Production', production_head: 'Production Head',
                   purchase_manager: 'Purchase Manager', store_manager: 'Store Manager' };
function roleName_(r) { return ROLE_WORDS[r] || pretty_(r); }
function tActivity_(data, idx) {
  var rows = (data.activity || []).slice()
    .sort(function (a, b) { return ms_(b.ts) - ms_(a.ts) || b.id - a.id; })
    .map(function (a) {
      var w = actWords_(a.type);
      return [toDate_(a.ts), w[0] + ' ' + w[1], txt_(a.serial_no), shortModel_(idx, a.ref, ''),
              txt_(a.user_name), roleName_(a.user_role), activityDetail_(a)];
    });
  return { headers: ['Time', 'What happened', 'Machine serial', 'Model', 'User', 'Role', 'Details'], rows: rows };
}

/** One short plain sentence for the Live Feed: [icon, sentence]. Never shows "?" for unknown parts. */
function feedLine_(a) {
  var d = a.details || {}, w = actWords_(a.type), s = txt_(a.serial_no) || txt_(a.ref) || 'a machine';
  var by = a.user_name ? ' by ' + a.user_name : '';
  var from = d.fromDepartment || d.from || '', to = d.toDepartment || d.to || '';
  var move = from && to ? ' ' + from + ' → ' + to : to ? ' to ' + to : from ? ' from ' + from : '';
  var item = d.itemName || d.description || '';
  var line;
  switch (a.type) {
    case 'handover_sent': line = s + ' sent' + (move || ' to the next department') + by; break;
    case 'machine_stage': line = s + ' moved' + (move || ' to the next stage') + by; break;
    case 'handover_accepted': case 'machine_completed': line = s + ' accepted' + (to ? ' in ' + to : '') + by; break;
    case 'handover_pulled_back': line = s + ' pulled back' + (from ? ' to ' + from : '') + by; break;
    case 'machine_hold_set': line = s + ' put ON HOLD' + (d.reason ? ': ' + d.reason : '') + by; break;
    case 'machine_hold_released': line = s + ' hold released' + by; break;
    case 'pending_item_raised': line = s + ': pending job' + (item ? ' — ' + item : ' raised') + by; break;
    case 'pending_item_resolved': case 'pending_item_completed_on_receipt': line = s + ': pending job done' + by; break;
    case 'pending_item_received': line = s + ': part received' + (item ? ' — ' + item : '') + by; break;
    case 'outward_bom': line = 'BOM issued for ' + s + by; break;
    case 'machine_created': line = 'New machine ' + s + by; break;
    case 'department_rated': line = (d.department || 'Department') + (d.rating ? ' rated ' + d.rating + '★' : ' rated') + ' for ' + s; break;
    default: line = w[1] + ' — ' + s + by;
  }
  return [w[0], short_(line, 110)];
}

/** Everything the Overview dashboard shows, as plain data. */
function buildOverviewModel_(data, idx) {
  var machines = data.machines || [];
  var states = machines.map(function (m) { return { m: m, s: machineState_(idx, m) }; });
  var today = istDay_(idx.now);
  var working = states.filter(function (x) { return x.s.working; });
  var k = {
    total: machines.length,
    inProduction: states.filter(function (x) { return x.s.active && x.m.stage !== 'BOM Issued'; }).length,
    onRack: states.filter(function (x) { return x.s.active && x.m.stage === 'BOM Issued'; }).length,
    onHold: states.filter(function (x) { return x.s.active && x.s.hold; }).length,
    late: states.filter(function (x) { return x.s.lateBy > 0; }).length,
    ready: states.filter(function (x) { return !x.s.active; }).length,
    openJobs: (data.pending_items || []).filter(function (p) { return p.status === 'open'; }).length,
    partsToday: (data.receipts || []).filter(function (r) { return r.received_at && istDay_(ms_(r.received_at)) === today; }).length,
    readyToday: machines.filter(function (m) { return m.completed_date && txt_(m.completed_date).slice(0, 10) === today; }).length
  };
  var pipeline = STAGES.map(function (st) {
    return [st, states.filter(function (x) { return x.m.stage === st && (st === 'Ready' || x.s.active); }).length];
  });
  var depts = WORK_DEPTS.map(function (d) {
    var here = states.filter(function (x) { return x.s.active && x.m.current_department === d && x.m.stage !== 'BOM Issued'; });
    return [d, here.length, here.filter(function (x) { return x.s.lateBy > 0; }).length,
            here.filter(function (x) { return x.s.hold; }).length];
  });
  var lateCount = working.filter(function (x) { return x.s.lateBy > 0; }).length;
  var late = states.filter(function (x) { return x.s.lateBy > 0; })
    .sort(function (a, b) { return b.s.lateBy - a.s.lateBy; })
    .map(function (x) {
      return ['🔴 Late ' + durText_(x.s.lateBy), txt_(x.m.serial_no), shortModel_(idx, x.m.bom_key, x.m.bom_label),
              deptChip_(x.m.current_department), durText_(x.s.inDeptMin), durText_(x.s.expected)];
    });
  var holds = states.filter(function (x) { return x.s.active && x.s.hold; })
    .sort(function (a, b) { return ms_(b.m.hold_at) - ms_(a.m.hold_at); })
    .map(function (x) {
      return ['⛔ On hold', txt_(x.m.serial_no), shortModel_(idx, x.m.bom_key, x.m.bom_label),
              deptChip_(x.m.current_department), toDate_(x.m.hold_at), txt_(x.m.hold_reason)];
    });
  var feed = (data.recent || data.activity || []).slice()
    .sort(function (a, b) { return ms_(b.ts) - ms_(a.ts) || b.id - a.id; }).slice(0, 15)
    .map(function (a) { var f = feedLine_(a); return [toDate_(a.ts), f[0], f[1]]; });
  return { kpi: k, pipeline: pipeline, depts: depts, late: late, holds: holds, feed: feed,
           donut: [['On time', working.length - lateCount], ['Late', lateCount]] };
}

/** Dropdown lists for the entry tabs (icon + word so people who read little can pick). */
function entryLists_(data) {
  var depts = BASE_DEPTS.map(deptChip_);
  (data.machines || []).forEach(function (m) {
    var c = deptChip_(m.current_department);
    if (m.current_department && depts.indexOf(c) < 0) depts.push(c);
  });
  var users = (data.users || []).map(function (u) { return u.full_name || u.username; }).filter(Boolean)
    .filter(function (v, i, a) { return a.indexOf(v) === i; }).sort()
    .map(function (n) { return '👤 ' + n; });
  return { depts: depts, users: users };
}

// ═════════════════════════════════════════════ 4. TABS
// deps = ERP parts the tab is built from. time = also rebuilt every TIME_REFRESH_MIN.
// cols = per-column spec by header: w = width px, wrap, date, day, chip (centered status pill), hide.
var TABS = [
  { key: 'overview', name: '📊 Overview', color: C.tab.overview, kind: 'overview', time: true,
    deps: ['machines', 'pending_items', 'receipts', 'recent', 'boms', 'users'] },
  { key: 'find', name: '🔍 Find Machine', color: C.tab.find, kind: 'find', deps: [] },
  { key: 'machines', name: '🏭 Machine Board', color: C.tab.machines, kind: 'table', time: true, board: true,
    deps: ['machines', 'handovers', 'pending_items', 'receipts', 'bom_issues', 'checklists', 'boms', 'users'],
    build: tBoard_, sub: '', defaultWidth: 120,
    cols: { 'Machine serial': { w: 200 }, 'Model': { w: 90 }, 'Model name': { w: 240 }, 'Stage': { w: 140, chip: 1 },
            'Status': { w: 160, chip: 1 }, 'Department': { w: 140 }, 'Time in dept': { w: 110 }, 'Target': { w: 80 },
            'Late by': { w: 100, chip: 1 }, 'Hold reason': { w: 220 }, 'Rack': { w: 90 }, 'Last update': { w: 140, date: 1 },
            'Last action': { w: 230 }, 'Step': { hide: 1 }, 'Open items': { w: 240 }, 'Trial date': { w: 110, day: 1 },
            'Trial result': { w: 120, chip: 1 }, 'Other critical': { w: 200 } } },
  { key: 'pending', name: '⏳ Pending Jobs', color: C.tab.pending, kind: 'table',
    deps: ['pending_items', 'receipts', 'machine_ids', 'users', 'boms'], build: tPendingJobs_,
    sub: 'Work or parts owed on a machine, and parts received. Open first, newest on top.',
    cols: { 'Status': { w: 110, chip: 1 }, 'Machine serial': { w: 170 }, 'Model': { w: 90 }, 'Type': { w: 120 },
            'What is pending': { w: 300 }, 'Qty': { w: 60 }, 'Received': { w: 90 }, 'Assigned to': { w: 150 },
            'Raised in': { w: 150 }, 'Raised by': { w: 140 }, 'Raised at': { w: 150, date: 1 }, 'Critical': { w: 120, chip: 1 },
            'Part serial': { w: 150 }, 'Closed at': { w: 150, date: 1 }, 'Notes': { w: 260 } } },
  { key: 'stages', name: '🔁 Stage History', color: C.tab.stages, kind: 'table',
    deps: ['handovers', 'machine_ids', 'users', 'boms'], build: tStageHistory_,
    sub: 'Every hand-over between departments. Newest on top.',
    cols: { 'Time': { w: 150, date: 1 }, 'Machine serial': { w: 170 }, 'Model': { w: 90 }, 'From': { w: 140 }, 'To': { w: 140 },
            'Status': { w: 150, chip: 1 }, 'Sent by': { w: 150 }, 'Sent at': { w: 150, date: 1 }, 'Accepted by': { w: 170 },
            'Accepted at': { w: 150, date: 1 }, 'Work took': { w: 110 }, 'Target': { w: 90 }, 'Late by': { w: 100, chip: 1 },
            'Late reason': { w: 220 }, 'Waited to accept': { w: 130 } } },
  { key: 'serials', name: '🔖 Critical Serials', color: C.tab.serial, kind: 'table',
    deps: ['bom_issues', 'pending_items', 'receipts', 'machine_ids', 'boms'], build: tCriticalSerials_,
    sub: 'Serial number of every important part. Newest on top.',
    cols: { 'Date': { w: 150, date: 1 }, 'Machine serial': { w: 170 }, 'Model': { w: 90 }, 'Part type': { w: 130 },
            'Item code': { w: 110 }, 'Item': { w: 240 }, 'Part serial no': { w: 200 }, 'Source': { w: 150 } } },
  { key: 'activity', name: '🕘 Activity Log', color: C.tab.activity, kind: 'table',
    deps: ['activity', 'boms'], build: tActivity_,
    sub: 'Everything done in Machine Tracker incl. holds, BOM and checklists. Newest on top (last 5000).',
    cols: { 'Time': { w: 150, date: 1 }, 'What happened': { w: 230 }, 'Machine serial': { w: 170 }, 'Model': { w: 90 },
            'User': { w: 150 }, 'Role': { w: 140 }, 'Details': { w: 560 } } },
  { key: 'emergency', name: '🆘 Emergency Entry', color: C.tab.emergency, kind: 'entry', deps: ['users'],
    sub: '🆘 ERP is down? Fill the yellow row: pick from each ▼. The newest line goes to the top.',
    headers: ['⏰ Time (auto)', '👉 🏭 Machine ▼', '👉 ❓ What happened ▼', '👉 From ▼', '👉 To ▼',
              '✏️ Note / part no. (optional)', '👉 👤 Who ▼', '☑️ Put in ERP (admin)'],
    widths: [170, 220, 260, 190, 190, 300, 200, 150],
    example: ['', 'SRM112026001', '➡️ Sent to next department', '🔧 Assembly', '⚙️ Mechanical', 'e.g. motor fitted', '👤 rahul', false],
    lists: { 3: 'what', 4: 'dept', 5: 'dept', 7: 'users' }, machineCol: 2, checkCol: 8, required: [2, 3, 7] },
  { key: 'notes', name: '📝 Notes', color: C.tab.notes, kind: 'entry', deps: ['users'],
    sub: '📝 Any note about a machine: fill the yellow row, pick from each ▼. The newest line goes to the top.',
    headers: ['⏰ Time (auto)', '👉 🏭 Machine ▼', '👉 🏬 Department ▼', '👉 🏷️ Type ▼', '✏️ Note (optional)',
              '👉 👤 Who ▼', '☑️ Done'],
    widths: [170, 220, 200, 200, 380, 200, 110],
    example: ['', 'SRM112026001', '🧪 Trial', '⚠️ Problem', 'e.g. belt noise at speed 3', '👤 rahul', false],
    lists: { 3: 'dept', 4: 'noteType', 6: 'users' }, machineCol: 2, checkCol: 7, required: [2, 4, 6] }
];
// Older tab names renamed in place (keeps links). Old staff-entry tabs are never renamed or deleted.
var TAB_RENAMES = { '🏭 Machines': '🏭 Machine Board' };
// Tabs earlier versions of THIS script created and v2 no longer needs. Only these exact names are
// ever deleted, and only when they hold no rows a person typed (they were all read-only copies).
var RETIRED_TABS = ['🗄️ Racks', '📦 Part Received', '🧾 BOM Issue', '✅ Checklists', '⛔ Hold Log',
                    '📜 Trial Certificate', '📖 How to use'];

var WHAT_HAPPENED = ['➡️ Sent to next department', '✅ Accepted', '⛔ Put on hold', '▶️ Hold released',
                     '📦 Part received', '🧾 BOM issued', '☑️ Checklist done', '❓ Other'];
var NOTE_TYPES = ['📝 Note', '⚠️ Problem', '🔩 Part needed', '🔍 Quality check', '🚚 Dispatch', '❓ Other'];

function tabByKey_(key) { for (var i = 0; i < TABS.length; i++) if (TABS[i].key === key) return TABS[i]; return null; }

var EMPTY_HEADERS_ = {};
/** Header list of a table tab (from its transform with no data). */
function headersOf_(tab) {
  if (!EMPTY_HEADERS_[tab.key]) {
    var empty = {}; PARTS.forEach(function (p) { empty[p] = []; });
    EMPTY_HEADERS_[tab.key] = tab.build(empty, buildIndex_(empty)).headers;
  }
  return EMPTY_HEADERS_[tab.key];
}
/** 1-based column of a header in a tab; throws if missing (keeps formulas and rules honest). */
function colOf_(tabKey, header) {
  var i = headersOf_(tabByKey_(tabKey)).indexOf(header);
  if (i < 0) throw new Error('No column "' + header + '" in ' + tabKey);
  return i + 1;
}

/** Which tabs must be rebuilt for these changed parts. */
function tabsToRebuild_(changed, timeDue, force) {
  return TABS.filter(function (t) {
    if (t.kind === 'help' || t.kind === 'find') return false;
    if (force) return true;
    if (timeDue && t.time) return true;
    return t.deps.some(function (d) { return changed.indexOf(d) >= 0; });
  });
}
function partsNeeded_(tabs) {
  var need = [];
  tabs.forEach(function (t) {
    t.deps.forEach(function (d) { var p = d === 'machine_ids' ? 'machines' : d; if (need.indexOf(p) < 0) need.push(p); });
  });
  return need;
}
/**
 * 'machine_ids' = serial / model of every machine. Tabs that only look up a machine's
 * serial or model depend on this instead of every machine change (stage, hold, time…).
 */
function machineIdsFp_(machines) {
  var s = (machines || []).map(function (m) { return [m.id, m.serial_no, m.bom_key, m.bom_label].join('|'); }).sort().join('\n');
  var h = 5381;
  for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (machines || []).length + ':' + (h >>> 0).toString(16);
}
function changedParts_(newFp, oldFp) {
  return PARTS.filter(function (p) { return !oldFp || newFp[p] !== oldFp[p]; });
}

function colLetter_(c) { var s = ''; while (c > 0) { var m = (c - 1) % 26; s = String.fromCharCode(65 + m) + s; c = Math.floor((c - 1) / 26); } return s; }
function a1_(r, c, nr, nc) {
  var tl = colLetter_(c) + r;
  return (nr || 1) === 1 && (nc || 1) === 1 ? tl : tl + ':' + colLetter_(c + (nc || 1) - 1) + (r + (nr || 1) - 1);
}
function q_(s) { return '"' + String(s).replace(/"/g, '""') + '"'; }
function sheetRef_(tabKey) { return "'" + tabByKey_(tabKey).name.replace(/'/g, "''") + "'!"; }

/**
 * The banner is a formula: it turns red by itself when the "last good sync" cell is older
 * than STALE_MIN minutes (NIGHT_STALE_MIN at night), even if the script stops running.
 */
function staleExpr_() {
  return 'IF(OR(HOUR(NOW())>=' + NIGHT_FROM + ',HOUR(NOW())<' + NIGHT_TO + '),' + NIGHT_STALE_MIN + ',' + STALE_MIN + ')/1440';
}
function isNight_(nowMs) {
  var h = new Date(nowMs + IST_OFFSET_MS).getUTCHours();
  return h >= NIGHT_FROM || h < NIGHT_TO;
}
function bannerFormula_() {
  var L = '$' + colLetter_(HEALTH_COL) + '$2', S = '$' + colLetter_(HEALTH_COL) + '$3';
  var when = 'TEXT(' + L + ',' + q_(TEXT_DATE) + ')';
  return '=IF(' + S + '="wait","🟡  Waiting for ERP admin approval — the owner runs showPairingCode",' +
    'IF(' + S + '="sheet","🟠  Sheet update problem since "&' + when + '&" — numbers may be old, tell the owner",' +
    'IF(OR(' + L + '="",NOW()-' + L + '>' + staleExpr_() + '),' +
    '"🔴  ERP connection lost since "&IF(' + L + '="","—",' + when + ')&"  —  use 🆘 Emergency Entry",' +
    '"🟢  LIVE  ·  updated "&' + when + ')))';
}
function bannerRules_() {
  var L = '$' + colLetter_(HEALTH_COL) + '$2', S = '$' + colLetter_(HEALTH_COL) + '$3';
  return [
    { formula: '=' + S + '="wait"', bg: C.warnStrong },
    { formula: '=' + S + '="sheet"', bg: C.warnStrong },
    { formula: '=OR(' + L + '="",NOW()-' + L + '>' + staleExpr_() + ')', bg: C.badStrong }
  ];
}
/**
 * "5 min ago" from a time cell, recalculated every minute by the spreadsheet.
 * The age is wrapped in brackets: without them NOW()-$D10*24 means NOW()-($D10*24).
 * Future or bad times (age < 1 min, negative) show "just now"; older than 10 years shows nothing.
 */
function agoFormula_(cellA1) {
  var d = '(NOW()-' + cellA1 + ')';
  return '=IF(' + cellA1 + '="","",IF(' + d + '<1/1440,"just now",IF(' + d + '<1/24,ROUND(' + d + '*1440)&"m ago",' +
    'IF(' + d + '<1,ROUND(' + d + '*24)&"h ago",IF(' + d + '<3650,ROUND(' + d + ')&"d ago","")))))';
}

/**
 * Overview, laid out WIDE so it fits one screen (~25 rows): Pure.
 *  r1 nav links · r2 title · r3 LIVE banner · r4-6 KPI tiles (7 tiles, 2 columns each)
 *  r7+ three panels side by side: ⚡ Live Feed (B-G) | 🔴 Late (I-L) | ⛔ On hold (N-R) | charts (T→)
 * All content columns are OV_COLW px wide; panels are separated by one empty column.
 */
var OV_FEED_ROWS = 15, OV_W = 20, OV_COLW = 112, OV_PANEL_ROW = 7, OV_CHART_COL = 20;
function layoutOverview_(model, links) {
  var rows = [], fmt = [];
  function cell(r, c, v) { while (rows.length < r) rows.push(new Array(OV_W).fill('')); rows[r - 1][c - 1] = v; }
  function f(kind, r, c, nr, nc, extra) { fmt.push({ kind: kind, r: r, c: c, nr: nr || 1, nc: nc || 1, extra: extra }); }

  // r1: nav bar (every tab except this one)
  var navLinks = (links || []).filter(function (l) { return l.name !== tabByKey_('overview').name; }).slice(0, OV_W - 2);
  navLinks.forEach(function (l, i) { cell(1, 2 + i, '=HYPERLINK(' + q_('#gid=' + l.gid) + ',' + q_(l.name) + ')'); });
  f('nav', 1, 2, 1, Math.max(navLinks.length, 1));
  // r2 title, r3 banner
  cell(2, 2, '🏭  SHANTAZ  ·  Machine Tracker'); f('title', 2, 2);
  cell(2, 18, 'Read-only copy of the ERP'); f('meta', 2, 18, 1, 1);
  cell(3, 2, bannerFormula_()); f('banner', 3, 2, 1, 17);
  // r4-6 KPI tiles: 7 tiles x 2 columns (B:C … N:O)
  var k = model.kpi;
  var tiles = [
    ['🏭', 'Machines', k.total, 'in the ERP', 'neutral'],
    ['🔧', 'In production', k.inProduction, k.onRack + ' on rack', 'info'],
    ['🔴', 'Late now', k.late, k.late ? 'over target time' : 'all on time', k.late ? 'bad' : 'ok'],
    ['⛔', 'On hold', k.onHold, k.onHold ? 'stopped' : 'none', k.onHold ? 'bad' : 'ok'],
    ['✅', 'Ready', k.ready, k.readyToday + ' today', 'ok'],
    ['⏳', 'Open jobs', k.openJobs, 'work / parts owed', k.openJobs ? 'warn' : 'ok'],
    ['📦', 'Parts today', k.partsToday, 'received', 'neutral']
  ];
  tiles.forEach(function (t, i) {
    var c = 2 + i * 2;
    cell(4, c, t[0] + '  ' + t[1]); cell(5, c, t[2]); cell(6, c, t[3]);
    f('tileLabel', 4, c, 1, 2); f('tileValue', 5, c, 1, 2); f('tileHint', 6, c, 1, 2);
    f('tileTone', 4, c, 3, 2, t[4]); f('tileMerge', 4, c, 3, 2);
  });

  var P = OV_PANEL_ROW;
  // ⚡ Live Feed: B ago · C icon · D time · E sentence (overflows to G)
  cell(P, 2, '⚡  Live Feed  ·  newest on top'); f('section', P, 2, 1, 6);
  ['When', '', 'Time', 'What happened'].forEach(function (h, i) { cell(P + 1, 2 + i, h); });
  f('head', P + 1, 2, 1, 6);
  for (var i = 0; i < OV_FEED_ROWS; i++) {
    var r = P + 2 + i, e = model.feed[i];
    if (e) { cell(r, 2, agoFormula_('$D' + r)); cell(r, 3, e[1]); cell(r, 4, e[0]); cell(r, 5, short_(e[2], 80)); }
    else if (i === 0) cell(r, 5, 'No updates yet');
    f('feedRow', r, 2, 1, 6);
  }
  f('feedAgo', P + 2, 2, OV_FEED_ROWS, 1); f('feedIcon', P + 2, 3, OV_FEED_ROWS, 1);
  f('feedTime', P + 2, 4, OV_FEED_ROWS, 1); f('feedText', P + 2, 5, OV_FEED_ROWS, 1);

  function panel(c0, title, head, data, empty) {
    cell(P, c0, title); f('section', P, c0, 1, head.length);
    head.forEach(function (h, j) { cell(P + 1, c0 + j, h); }); f('head', P + 1, c0, 1, head.length);
    var max = OV_FEED_ROWS;
    if (!data.length) { cell(P + 2, c0, empty); f('empty', P + 2, c0, 1, head.length); }
    data.slice(0, data.length > max ? max - 1 : max).forEach(function (d, j) {
      var r2 = P + 2 + j;
      d.forEach(function (v, x) { cell(r2, c0 + x, v); if (v instanceof Date) f('date', r2, c0 + x); });
      f('listRow', r2, c0, 1, head.length); f('chipBad', r2, c0);
    });
    if (data.length > max) { cell(P + 1 + max, c0, '+ ' + (data.length - max + 1) + ' more → 🏭 Machines'); f('more', P + 1 + max, c0, 1, head.length); }
  }
  panel(9, '🔴  Late now', ['Late by', 'Machine', 'Model', 'Department'],
        model.late.map(function (r) { return r.slice(0, 4); }), '✅  Nothing is late');
  panel(14, '⛔  On hold now', ['Status', 'Machine', 'Department', 'Reason'],
        model.holds.map(function (r) { return [r[0], r[1], r[3], r[5]]; }), '✅  No machine on hold');
  cell(P, OV_CHART_COL, '📈  Where the machines are'); f('section', P, OV_CHART_COL, 1, 1);
  while (rows.length < P + 1 + OV_FEED_ROWS) rows.push(new Array(OV_W).fill(''));

  // hidden chart data (rows 1..7 of CHART_DATA_COL…)
  var chart = [['Stage', 'Machines', '', 'Department', 'Machines', '', 'Status', 'Machines']];
  for (var s = 0; s < 6; s++) {
    var p = model.pipeline[s], d = model.depts[s], dn = model.donut[s];
    chart.push([p ? p[0] : '', p ? p[1] : '', '', d ? d[0] : '', d ? d[1] : '', '',
                dn ? dn[0] : '', dn ? dn[1] : '']);
  }
  return { values: rows, fmt: fmt, bannerRow: 3, tileValueRow: 5, chartRow: P + 1, feedRow: P + 2, chartData: chart, width: OV_W };
}

/**
 * 🔍 Find Machine (wide): one yellow cell; everything else is live formulas on the synced tabs,
 * so the script never rebuilds it during sync. Card + progress on top, panels side by side below.
 * Board values are found by header NAME (board columns can grow), never by a fixed letter.
 */
var FIND_INPUT = { r: 2, c: 3 }, FIND_W = 30, FIND_PANEL_ROW = 9, FIND_ROWS = 20;
function layoutFind_() {
  var rows = [], fmt = [];
  function cell(r, c, v) { while (rows.length < r) rows.push(new Array(FIND_W).fill('')); rows[r - 1][c - 1] = v; }
  function f(kind, r, c, nr, nc, extra) { fmt.push({ kind: kind, r: r, c: c, nr: nr || 1, nc: nc || 1, extra: extra }); }
  var IN = '$' + colLetter_(FIND_INPUT.c) + '$' + FIND_INPUT.r;
  var B = sheetRef_('machines');
  var rowOf = 'MATCH(' + IN + ',' + B + '$A:$A,0)';
  function pick(h) {
    return '=IF(' + IN + '="","",IFERROR(OFFSET(' + B + '$A$1,' + rowOf + '-1,MATCH(' + q_(h) + ',' + B + '$' + HEAD_ROW + ':$' + HEAD_ROW + ',0)-1),"—"))';
  }
  cell(1, 2, '🔍  Find Machine'); f('title', 1, 2, 1, 6);
  cell(2, 2, '👉  Machine ▼'); f('inLabel', 2, 2); f('input', 2, 3, 1, 3);
  cell(2, 7, 'Pick a machine in the yellow box. Its whole story appears below.'); f('sub', 2, 7, 1, 1);
  // card (2 rows: label / value), 12 facts across
  var card = ['Model', 'Model name', 'Stage', 'Status', 'Department', 'Time in dept', 'Late by', 'Hold reason', 'Rack',
              'Last action', 'Open jobs', 'Trial result'];
  card.forEach(function (h, i) { cell(4, 2 + i, h); cell(5, 2 + i, pick(h)); });
  f('cardHead', 4, 2, 1, card.length); f('cardValue', 5, 2, 1, card.length);
  // progress strip
  cell(7, 2, 'Progress'); f('progLabel', 7, 2);
  var step = 'IFERROR(OFFSET(' + B + '$A$1,' + rowOf + '-1,MATCH("Step",' + B + '$' + HEAD_ROW + ':$' + HEAD_ROW + ',0)-1),-1)';
  JOURNEY.forEach(function (st, i) {
    var k = i + 1;
    cell(7, 3 + i, '=IF(' + IN + '="","",IF(' + step + '>' + k + ',"✅ ",IF(' + step + '=' + k + ',IF(' + k + '=5,"✅ ","👉 "),"⬜ "))&' + q_(st) + ')');
  });
  f('progStep', 7, 3, 1, 5);
  // checks + trial facts next to the strip
  var side = ['Checks · Assembly', 'Checks · Mechanical', 'Checks · Electrical', 'Checks · Trial', 'Trial date', 'Checked by'];
  side.forEach(function (h, i) { cell(6, 9 + i, h.replace('Checks · ', '☑️ ')); cell(7, 9 + i, pick(h)); });
  f('cardHead', 6, 9, 1, side.length); f('cardValue', 7, 9, 1, side.length);

  function panel(c0, title, tabKey, cols, limit) {
    var R = FIND_PANEL_ROW;
    cell(R, c0, title); f('section', R, c0, 1, cols.length);
    cols.forEach(function (h, j) { cell(R + 1, c0 + j, h); }); f('head', R + 1, c0, 1, cols.length);
    var S = sheetRef_(tabKey), key = colLetter_(colOf_(tabKey, 'Machine serial'));
    var last = colLetter_(headersOf_(tabByKey_(tabKey)).length);
    var pickCols = cols.map(function (h) { return colOf_(tabKey, h); }).join(',');
    cell(R + 2, c0, '=IF(' + IN + '="","",IFERROR(ARRAY_CONSTRAIN(CHOOSECOLS(FILTER(' + S + '$A$' + DATA_ROW + ':$' + last + ',' +
      S + '$' + key + '$' + DATA_ROW + ':$' + key + '=' + IN + '),' + pickCols + '),' + limit + ',' + cols.length + '),"—  nothing yet"))');
    f('blockBody', R + 2, c0, limit, cols.length);
  }
  panel(2, '🔁  Hand-overs (newest first)', 'stages', ['Time', 'From', 'To', 'Status', 'Accepted by', 'Work took', 'Late by'], FIND_ROWS);
  panel(10, '⏳  Pending jobs', 'pending', ['Status', 'What is pending', 'Assigned to', 'Raised at', 'Closed at'], FIND_ROWS);
  panel(16, '🔖  Critical part serials', 'serials', ['Part type', 'Item', 'Part serial no', 'Source'], FIND_ROWS);
  panel(21, '🕘  Activity', 'activity', ['Time', 'What happened', 'User', 'Details'], FIND_ROWS);
  while (rows.length < FIND_PANEL_ROW + 2 + FIND_ROWS) rows.push(new Array(FIND_W).fill(''));
  return { values: rows, fmt: fmt, input: FIND_INPUT, width: FIND_W };
}

// ═════════════════════════════════════════════ 5. SHEET WRITING
var SS_ = null;
function ss_() {
  if (!SS_) {
    var id = props_().getProperty('SHEET_ID');
    if (!id) throw new Error('SHEET_ID is missing in Script Properties.');
    SS_ = SpreadsheetApp.openById(id);
  }
  return SS_;
}
function props_() { return PropertiesService.getScriptProperties(); }
function log_(msg) { Logger.log(msg); }

function getOrCreateSheet_(ss, tab, index) {
  var sh = ss.getSheetByName(tab.name);
  if (!sh) {
    Object.keys(TAB_RENAMES).forEach(function (old) {
      if (!sh && TAB_RENAMES[old] === tab.name && ss.getSheetByName(old)) { sh = ss.getSheetByName(old); sh.setName(tab.name); }
    });
  }
  if (!sh) sh = ss.insertSheet(tab.name, Math.min(index, ss.getSheets().length));
  return sh;
}

/** Grow the sheet so rows x cols fit. Returns true when rows were added. */
function ensureSize_(sh, rows, cols) {
  var grown = false;
  var maxR = sh.getMaxRows(), maxC = sh.getMaxColumns();
  if (maxR < rows) { sh.insertRowsAfter(maxR, rows - maxR); grown = true; }
  if (maxC < cols) sh.insertColumnsAfter(maxC, cols - maxC);
  return grown;
}

/** Only the owner (script runner) may edit. The spreadsheet owner can never be removed. */
function protect_(sh, description, openRanges) {
  var p = sh.getProtections(SpreadsheetApp.ProtectionType.SHEET)[0] || sh.protect();
  p.setDescription(description);
  p.setWarningOnly(false);
  p.addEditor(Session.getEffectiveUser());
  p.removeEditors(p.getEditors());
  if (p.canDomainEdit()) p.setDomainEdit(false);
  if (openRanges) p.setUnprotectedRanges(openRanges);
}

/** Title (big, never cut: no frozen column) + one plain line saying what the tab is. */
function writeTitle_(sh, tab) {
  sh.getRange(TITLE_ROW, 1).setValue(tab.name).setFontSize(T.title).setFontWeight('bold').setFontColor(C.ink)
    .setVerticalAlignment('middle');
  sh.getRange(SUB_ROW, 1).setValue(tab.sub || '').setFontSize(T.sub).setFontColor(C.inkSoft).setFontStyle('normal')
    .setFontWeight('normal').setVerticalAlignment('middle');
  sh.setRowHeight(TITLE_ROW, 52);
  sh.setRowHeight(SUB_ROW, 30);
}

function specOf_(tab, header) { return (tab.cols && tab.cols[header]) || {}; }

/** One-time look of a synced table tab. Safe to run again. */
function formatTableTab_(sh, tab, headers) {
  var cols = Math.max(headers.length, 1);
  ensureSize_(sh, 200, Math.max(cols, tab.legend ? 18 : cols));
  sh.setHiddenGridlines(true);
  sh.setTabColor(tab.color);
  sh.getRange(1, 1, sh.getMaxRows(), sh.getMaxColumns()).setFontFamily(FONT).setFontSize(T.body)
    .setVerticalAlignment('middle').setFontColor(C.ink);
  writeTitle_(sh, tab);
  styleHeader_(sh, tab, headers);
  sh.setFrozenColumns(tab.board ? 1 : 0);
  sh.setFrozenRows(HEAD_ROW);
  if (tab.board) writeBands_(sh, headers);
  if (tab.legend) writeLegend_(sh);
  if (tab.grouped && SpreadsheetApp.GroupControlTogglePosition) {
    sh.setRowGroupControlPosition(SpreadsheetApp.GroupControlTogglePosition.BEFORE);
  }
  applyRules_(sh, tab, headers);
  protect_(sh, tab.name + ' is copied from the ERP every minute. Use 🆘 Emergency Entry or 📝 Notes to write.');
}

function styleHeader_(sh, tab, headers) {
  var cols = headers.length;
  sh.getRange(HEAD_ROW, 1, 1, cols).setValues([headers]).setFontSize(T.head).setFontWeight('bold')
    .setFontColor(C.headInk).setBackground(C.head).setWrap(true).setVerticalAlignment('middle')
    .setBorder(null, null, true, null, null, null, C.ink, SpreadsheetApp.BorderStyle.SOLID_MEDIUM);
  sh.setRowHeight(HEAD_ROW, 40);
  var hidden = [];
  headers.forEach(function (h, i) {
    var sp = specOf_(tab, h);
    sh.setColumnWidth(i + 1, sp.w || tab.defaultWidth || 130);
    if (sp.hide) hidden.push(i + 1);
    if (sp.chip) sh.getRange(HEAD_ROW, i + 1).setHorizontalAlignment('center');
  });
  hidden.forEach(function (c) { sh.hideColumns(c); });
}

/** Machine Board row 2: one coloured band per column group. */
function writeBands_(sh, headers) {
  var row = sh.getRange(SUB_ROW, 1, 1, headers.length);
  row.breakApart().clearContent().setBackground(C.paper);
  boardBands_(headers).forEach(function (b) {
    if (b.n < 1) return;
    var r = sh.getRange(SUB_ROW, b.col, 1, b.n);
    r.setBackground(b.color).setFontWeight('bold').setFontSize(T.head).setFontColor(C.ink).setHorizontalAlignment('left')
      .setBorder(null, true, null, null, null, null, '#FFFFFF', SpreadsheetApp.BorderStyle.SOLID_THICK);
    sh.getRange(SUB_ROW, b.col).setValue(b.label);
    // Column A is frozen on the Board: a merge across the frozen edge is not allowed.
    if (b.n > 1 && b.col > 1) r.merge();
  });
}

function writeLegend_(sh) {
  var items = [['Key:', null, null]]
    .concat(STAGES.map(function (s) { return [stageChip_(s), C.stage[s], C.ink]; }))
    .concat([['🔴 Late', C.badBg, C.bad], ['⛔ On hold', C.badBg, C.bad], ['🟡 Waiting', C.warnBg, C.warn]]);
  var start = 6;
  ensureSize_(sh, SUB_ROW, start + items.length - 1);
  sh.getRange(SUB_ROW, start, 1, items.length).setValues([items.map(function (i) { return i[0]; })])
    .setFontSize(T.small).setFontWeight('bold').setHorizontalAlignment('center');
  items.forEach(function (it, i) {
    if (!it[1]) return;
    sh.getRange(SUB_ROW, start + i).setBackground(it[1]).setFontColor(it[2])
      .setBorder(true, true, true, true, false, false, '#FFFFFF', SpreadsheetApp.BorderStyle.SOLID_THICK);
  });
}

/** Chip colours: [startsWith, fill, ink]. Icon + word always present in the cell text. */
var CHIPS = [
  ['⛔', 'badStrong', 'paper'], ['🔴', 'badBg', 'bad'], ['❌', 'badBg', 'bad'],
  ['🟡', 'warnBg', 'warn'], ['🟠', 'warnBg', 'warn'], ['↩️', 'warnBg', 'warn'],
  ['🟢', 'okBg', 'ok'], ['✅', 'okBg', 'ok'], ['▶️', 'okBg', 'ok'],
  ['⚪', 'greyBg', 'grey'], ['📦', 'greyBg', 'grey'], ['🔵', 'infoBg', 'info']
];

/** Conditional colours, sized to the sheet's real row count. Re-run after the sheet grows. */
function applyRules_(sh, tab, headers) {
  headers = headers || headersOf_(tab);
  var n = sh.getMaxRows() - DATA_ROW + 1, cols = headers.length;
  if (n < 1) return;
  var all = sh.getRange(DATA_ROW, 1, n, cols);
  var rules = [];
  function rule(formula, bg, fg, range, bold) {
    var b = SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied(formula).setRanges([range || all]);
    if (bg) b.setBackground(bg);
    if (fg) b.setFontColor(fg);
    if (bold) b.setBold(true);
    rules.push(b.build());
  }
  function L(h) { return colLetter_(headers.indexOf(h) + 1); }
  var R = DATA_ROW;
  if (tab.grouped) rule('=$A' + R + '<>""', C.band, C.ink, all, true);          // machine band rows
  if (tab.board) {
    rule('=LEFT($' + L('Status') + R + ',2)="🟢"', null, C.muted);
    JOURNEY.forEach(function (st) {
      var c = headers.indexOf(st) + 1;
      if (c < 1) return;
      var cr = sh.getRange(DATA_ROW, c, n, 1), Lc = colLetter_(c);
      rule('=$' + Lc + R + '="✅"', C.okBg, C.ok, cr); rule('=$' + Lc + R + '="👉"', C.infoBg, C.info, cr, true);
    });
  }
  if (tab.key === 'machines') {
    rule('=LEFT($' + L('Status') + R + ',1)="⛔"', C.badRow, null);   // whole row tinted, the Status pill stays strong
    rule('=LEFT($' + L('Status') + R + ',2)="🔴"', C.badRow, null);
    STAGES.forEach(function (st) {
      var c = headers.indexOf('Stage') + 1;
      rule('=$' + L('Stage') + R + '=' + q_(stageChip_(st)), C.stage[st], C.stageInk[st], sh.getRange(DATA_ROW, c, n, 1), true);
    });
  }
  // status pills on every chip column
  headers.forEach(function (h, i) {
    if (!specOf_(tab, h).chip || h === 'Stage') return;
    var colRange = sh.getRange(DATA_ROW, i + 1, n, 1), Lc = colLetter_(i + 1);
    CHIPS.forEach(function (ch) {
      rule('=LEFT($' + Lc + R + ',' + ch[0].length + ')=' + q_(ch[0]), C[ch[1]], C[ch[2]], colRange, true);
    });
  });
  sh.setConditionalFormatRules(rules);
}

/** Remove every row group on a grouped tab (before rewriting it). */
function clearRowGroups_(sh) {
  var n = sh.getMaxRows() - DATA_ROW + 1;
  if (n < 1) return;
  for (var i = 0; i < 3; i++) {
    try { sh.getRange(DATA_ROW, 1, n, 1).shiftRowGroupDepth(-1); } catch (e) { return; }
  }
}

/** Write a table's rows; clear old rows below; keep filter choices; group machine rows. */
function writeTable_(sh, tab, table) {
  var headers = table.headers, rows = table.rows, cols = headers.length, n = rows.length, used = Math.max(n, 1);
  var lastCol = Math.min(Math.max(cols, sh.getLastColumn()), sh.getMaxColumns());
  var prevLast = Math.max(sh.getLastRow(), DATA_ROW - 1);
  var need = DATA_ROW + used + 20;
  var grown = sh.getMaxRows() < need && ensureSize_(sh, Math.max(need, sh.getMaxRows() + 500), cols);
  ensureSize_(sh, need, cols);

  var head = sh.getRange(HEAD_ROW, 1, 1, cols);
  var headChanged = head.getValues()[0].join('\u0001') !== headers.join('\u0001');
  if (headChanged) {
    if (lastCol > cols) sh.getRange(HEAD_ROW, cols + 1, 1, lastCol - cols).clearContent();
    styleHeader_(sh, tab, headers);
    if (tab.board) writeBands_(sh, headers);
  }
  if (grown || headChanged) applyRules_(sh, tab, headers);

  var saved = {}, filter = sh.getFilter();
  if (filter) {
    var fr = filter.getRange();
    for (var c2 = 1; c2 <= fr.getNumColumns(); c2++) {
      var crit = filter.getColumnFilterCriteria(c2);
      if (crit) saved[c2] = crit;
    }
    filter.remove();
  }
  clearRowGroups_(sh);   // also removes row groups left by v2.1 on the same tab

  var body = sh.getRange(DATA_ROW, 1, used, cols);
  if (n) {
    body.setValues(rows).setFontSize(T.body).setFontStyle('normal').setFontColor(C.ink).setFontWeight('normal');
  } else {
    var empty = new Array(cols).fill(''); empty[0] = '—  nothing here yet';
    body.setValues([empty]).setFontStyle('italic').setFontColor(C.muted);
  }
  if (prevLast >= DATA_ROW + used) {
    sh.getRange(DATA_ROW + used, 1, prevLast - (DATA_ROW + used) + 1, lastCol).clearContent().setBorder(false, false, false, false, false, false);
  }
  if (lastCol > cols) sh.getRange(DATA_ROW, cols + 1, used, lastCol - cols).clearContent();

  // rhythm: 30 px rows, thin separators, chips centered, long text wrapped, readable dates
  sh.setRowHeights(DATA_ROW, used, T.rowH);
  body.setBorder(null, null, true, null, null, true, C.line, SpreadsheetApp.BorderStyle.SOLID);
  var by = { date: [], day: [], wrap: [], chip: [] };
  headers.forEach(function (h, i) {
    var sp = specOf_(tab, h), a = a1_(DATA_ROW, i + 1, used, 1);
    ['date', 'day', 'wrap', 'chip'].forEach(function (k) { if (sp[k]) by[k].push(a); });
  });
  if (by.date.length) sh.getRangeList(by.date).setNumberFormat(DATE_FMT);
  if (by.day.length) sh.getRangeList(by.day).setNumberFormat(DAY_FMT);
  if (by.wrap.length) sh.getRangeList(by.wrap).setWrap(true);
  if (by.chip.length) sh.getRangeList(by.chip).setHorizontalAlignment('center');

  if (tab.grouped) {
    (table.groups || []).forEach(function (g) {
      if (g.n > 0) sh.getRange(DATA_ROW + g.band + 1, 1, g.n, 1).shiftRowGroupDepth(1);
    });
    if ((table.groups || []).length) sh.collapseAllRowGroups();
  } else {
    var nf = sh.getRange(HEAD_ROW, 1, used + 1, cols).createFilter();
    Object.keys(saved).forEach(function (c3) { if (Number(c3) <= cols) nf.setColumnFilterCriteria(Number(c3), saved[c3]); });
  }
  sh.getBandings().forEach(function (b) { b.remove(); });

  var shown = tab.grouped ? (table.groups || []).length + (table.groups && table.groups.length === 1 ? ' machine' : ' machines')
                          : n + (n === 1 ? ' row' : ' rows');
  sh.getRange(TITLE_ROW, Math.max(Math.min(cols, 8), 4))
    .setValue(shown + '  ·  updated ' + istClock_(Date.now()).slice(0, 5))
    .setFontSize(T.small).setFontColor(C.muted).setHorizontalAlignment('right').setFontWeight('normal');
}

/**
 * Entry tabs: never overwritten by the sync. Row 4 = picture-style example, row 5 = the one
 * yellow "fill me" row. When its required ▼ are picked, onSheetEdit stamps the time and pushes
 * it down, so the newest line is always on top and row 5 is empty again.
 */
function formatEntryTab_(sh, tab, lists) {
  var cols = tab.headers.length, last = ENTRY_FIRST_ROW + ENTRY_ROWS - 1;
  ensureSize_(sh, last, cols);
  sh.setTabColor(tab.color);
  sh.setHiddenGridlines(true);
  sh.getRange(1, 1, last, cols).setFontFamily(FONT).setVerticalAlignment('middle');
  writeTitle_(sh, tab);
  sh.getRange(SUB_ROW, 1).setFontSize(T.entrySub).setFontWeight('bold').setFontColor(tab.key === 'emergency' ? C.bad : C.warn);
  sh.setRowHeight(SUB_ROW, 36);
  sh.getRange(HEAD_ROW, 1, 1, cols).setValues([tab.headers]).setFontSize(T.entryHead).setFontWeight('bold')
    .setFontColor('#FFFFFF').setBackground(tab.key === 'emergency' ? C.badStrong : C.ink).setWrap(true);
  sh.setRowHeight(HEAD_ROW, 52);
  sh.setFrozenColumns(0);
  sh.setFrozenRows(ENTRY_FIRST_ROW);
  tab.widths.forEach(function (w, i) { sh.setColumnWidth(i + 1, w); });

  var ex = sh.getRange(ENTRY_EXAMPLE_ROW, 1, 1, cols);
  var exVals = tab.example.slice(); exVals[0] = 'EXAMPLE 👇';
  ex.setValues([exVals]).setFontStyle('italic').setFontColor(C.example).setFontSize(T.entry).setBackground('#F7F7F9');
  sh.setRowHeight(ENTRY_EXAMPLE_ROW, 44);

  // the one input row
  var input = sh.getRange(ENTRY_FIRST_ROW, 1, 1, cols);
  input.setFontSize(T.entryInput).setFontWeight('bold').setFontColor(C.ink).setFontStyle('normal').setWrap(true)
    .setBorder(true, true, true, true, true, false, C.accent, SpreadsheetApp.BorderStyle.SOLID_THICK);
  sh.getRange(ENTRY_FIRST_ROW, 1).setBackground(C.auto).setNumberFormat(DATE_FMT);
  sh.getRange(ENTRY_FIRST_ROW, 2, 1, cols - 1).setBackground(C.input);
  sh.setRowHeight(ENTRY_FIRST_ROW, 56);

  // saved lines below
  sh.getRange(ENTRY_FIRST_ROW + 1, 1, ENTRY_ROWS - 1, cols).setFontSize(T.entry).setWrap(true)
    .setBorder(null, null, true, null, null, true, C.line, SpreadsheetApp.BorderStyle.SOLID);
  sh.getRange(ENTRY_FIRST_ROW + 1, 1, ENTRY_ROWS - 1, 1).setNumberFormat(DATE_FMT);
  sh.setRowHeights(ENTRY_FIRST_ROW + 1, ENTRY_ROWS - 1, 40);

  setEntryValidation_(sh, tab, lists);
  sh.getRange(ENTRY_EXAMPLE_ROW, tab.checkCol, ENTRY_ROWS + 1, 1)
    .setDataValidation(SpreadsheetApp.newDataValidation().requireCheckbox().build())
    .setHorizontalAlignment('center');

  var p = sh.getProtections(SpreadsheetApp.ProtectionType.RANGE)
    .filter(function (x) { return x.getDescription() === 'entry-header'; })[0];
  if (!p) p = sh.getRange(1, 1, ENTRY_EXAMPLE_ROW, cols).protect().setDescription('entry-header');
  p.setWarningOnly(true);
  sh.getProtections(SpreadsheetApp.ProtectionType.SHEET).forEach(function (x) { x.remove(); });
}

function setEntryValidation_(sh, tab, lists) {
  var src = { dept: lists.depts, users: lists.users.length ? lists.users : ['👤 (no users yet)'],
              what: WHAT_HAPPENED, noteType: NOTE_TYPES };
  var machinesSheet = ss_().getSheetByName(tabByKey_('machines').name);
  if (machinesSheet) {
    sh.getRange(ENTRY_FIRST_ROW, tab.machineCol, ENTRY_ROWS, 1).setDataValidation(
      SpreadsheetApp.newDataValidation()
        .requireValueInRange(machinesSheet.getRange('A' + DATA_ROW + ':A'), true).setAllowInvalid(true)
        .setHelpText('Pick the machine from the list').build());
  }
  Object.keys(tab.lists).forEach(function (c) {
    sh.getRange(ENTRY_FIRST_ROW, Number(c), ENTRY_ROWS, 1).setDataValidation(
      SpreadsheetApp.newDataValidation().requireValueInList(src[tab.lists[c]], true).setAllowInvalid(false).build());
  });
}

/** Overview: one setValues for the grid, formats batched per kind, charts created once. */
function renderOverview_(sh, model) {
  var ss = ss_();
  var links = ss.getSheets().map(function (s) { return { name: s.getName(), gid: s.getSheetId() }; })
    .filter(function (l) { return TABS.some(function (t) { return t.name === l.name; }); });
  var lay = layoutOverview_(model, links);
  var tab = tabByKey_('overview');
  var nRows = lay.values.length, W = lay.width;
  ensureSize_(sh, nRows + 5, CHART_DATA_COL + 8);
  sh.setTabColor(tab.color);
  sh.setHiddenGridlines(true);
  sh.setFrozenRows(0);
  sh.setFrozenColumns(0);
  var grid = sh.getRange(1, 1, sh.getMaxRows(), W);
  grid.breakApart();
  grid.clear();
  grid.setFontFamily(FONT).setFontSize(T.body).setFontColor(C.ink).setVerticalAlignment('middle');
  sh.getRange(1, 1, nRows, W).setValues(lay.values);
  sh.setColumnWidth(1, 16);
  for (var cw = 2; cw <= W; cw++) sh.setColumnWidth(cw, OV_COLW);
  [8, 13, 19].forEach(function (g) { sh.setColumnWidth(g, 24); });   // gaps between the three panels
  sh.setColumnWidth(5, 300);                                            // live feed sentence
  sh.setRowHeights(1, nRows, 26);

  var byKind = {}, heights = {};
  lay.fmt.forEach(function (o) {
    var key = o.kind + (o.extra ? '|' + o.extra : '');
    (byKind[key] = byKind[key] || []).push(a1_(o.r, o.c, o.nr, o.nc));
  });
  var HEIGHT = { nav: 30, title: 40, banner: 34, tileLabel: 28, tileValue: 50, tileHint: 22, section: 32, head: 26, feedRow: 26 };
  lay.fmt.forEach(function (o) { if (HEIGHT[o.kind]) heights[o.r] = HEIGHT[o.kind]; });
  Object.keys(heights).forEach(function (r) { sh.setRowHeight(Number(r), heights[r]); });

  var white = '#FFFFFF', thick = SpreadsheetApp.BorderStyle.SOLID_THICK;
  lay.fmt.forEach(function (o) { if (o.kind === 'tileMerge') { sh.getRange(o.r, o.c, 1, o.nc).merge(); sh.getRange(o.r + 1, o.c, 1, o.nc).merge(); sh.getRange(o.r + 2, o.c, 1, o.nc).merge(); } });
  Object.keys(byKind).forEach(function (key) {
    var kind = key.split('|')[0], extra = key.split('|')[1], rl = sh.getRangeList(byKind[key]);
    switch (kind) {
      case 'title': rl.setFontSize(T.ovTitle).setFontWeight('bold'); break;
      case 'meta': rl.setFontColor(C.muted).setHorizontalAlignment('right').setFontSize(T.small); break;
      case 'banner': rl.setFontSize(T.banner).setFontWeight('bold').setFontColor(white).setBackground(C.okStrong)
        .setHorizontalAlignment('center'); break;
      case 'tileLabel': rl.setFontSize(T.tileLabel).setFontWeight('bold').setFontColor(C.inkSoft).setHorizontalAlignment('center')
        .setBorder(true, true, null, true, true, null, white, thick); break;
      case 'tileValue': rl.setFontSize(T.tileValue).setFontWeight('bold').setHorizontalAlignment('center')
        .setNumberFormat('0').setBorder(null, true, null, true, true, null, white, thick); break;
      case 'tileHint': rl.setFontSize(T.small).setFontColor(C.muted).setHorizontalAlignment('center')
        .setBorder(null, true, true, true, true, null, white, thick); break;
      case 'tileTone': rl.setBackground(C['tile_' + extra] || C.band); break;
      case 'section': rl.setFontSize(T.section).setFontWeight('bold').setFontColor(C.ink); break;
      case 'head': rl.setFontSize(T.head).setFontWeight('bold').setFontColor(C.headInk).setBackground(C.head); break;
      case 'feedRow': rl.setBorder(null, null, true, null, null, null, C.line, SpreadsheetApp.BorderStyle.SOLID); break;
      case 'feedAgo': rl.setFontColor(C.accentInk).setFontWeight('bold').setHorizontalAlignment('left'); break;
      case 'feedIcon': rl.setHorizontalAlignment('center').setFontSize(T.feedIcon); break;
      case 'feedTime': rl.setFontColor(C.muted).setNumberFormat(DATE_FMT).setFontSize(T.small); break;
      case 'feedText': rl.setFontSize(T.feed); break;
      case 'nav': rl.setFontSize(T.nav).setFontWeight('bold').setHorizontalAlignment('center').setBackground(C.navBg)
        .setFontColor(C.navInk).setWrap(false); break;
      case 'more': rl.setFontStyle('italic').setFontColor(C.muted); break;
      case 'listRow': rl.setBorder(null, null, true, null, null, null, C.line, SpreadsheetApp.BorderStyle.SOLID); break;
      case 'chipBad': rl.setBackground(C.badBg).setFontColor(C.bad).setFontWeight('bold').setHorizontalAlignment('center'); break;
      case 'date': rl.setNumberFormat(DATE_FMT); break;
      case 'empty': rl.setFontStyle('italic').setFontColor(C.ok); break;
    }
  });
  sh.getRange(lay.bannerRow, 2, 1, 17).merge();

  // hidden chart data + charts (created once; their ranges never move)
  sh.getRange(1, CHART_DATA_COL, lay.chartData.length, 8).setValues(lay.chartData);
  ensureCharts_(sh, lay.chartRow);

  var banner = sh.getRange(lay.bannerRow, 2, 1, 17);
  sh.setConditionalFormatRules(bannerRules_().map(function (r) {
    return SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied(r.formula)
      .setBackground(r.bg).setFontColor('#FFFFFF').setRanges([banner]).build();
  }));
  sh.getRange(2, HEALTH_COL, 2, 1).setNumberFormat(DATE_FMT);
  sh.hideColumns(HEALTH_COL, CHART_DATA_COL + 8 - HEALTH_COL);
  if (!sh.getProtections(SpreadsheetApp.ProtectionType.SHEET).length) protect_(sh, 'Overview is rebuilt from the ERP automatically.');
}

var CHART_DATA_COL = 42;   // AP (hidden)
/** Three charts, created only when missing. Data lives in hidden L1:S7. */
function ensureCharts_(sh, chartRow) {
  if (sh.getCharts().length === 3 && props_().getProperty('CHARTS_ROW') === String(chartRow)) return;
  sh.getCharts().forEach(function (c) { sh.removeChart(c); });
  var L = function (c) { return colLetter_(CHART_DATA_COL + c); };
  var base = { fontName: FONT, legend: { position: 'none' }, backgroundColor: '#FFFFFF',
               titleTextStyle: { fontSize: 13, bold: true, color: C.ink }, width: 340, height: 300 };
  function opt(b, o) { Object.keys(o).forEach(function (k) { b.setOption(k, o[k]); }); return b; }
  var CC = OV_CHART_COL;
  base.width = 330; base.height = 210;
  var stage = opt(sh.newChart().setChartType(Charts.ChartType.BAR).addRange(sh.getRange(L(0) + '1:' + L(1) + '7'))
    .setNumHeaders(1).setPosition(chartRow, CC, 0, 4), base)
    .setOption('title', 'Machines by stage').setOption('colors', [C.chart])
    .setOption('hAxis', { minValue: 0, format: '0', gridlines: { color: C.line } }).build();
  var dept = opt(sh.newChart().setChartType(Charts.ChartType.COLUMN).addRange(sh.getRange(L(3) + '1:' + L(4) + '5'))
    .setNumHeaders(1).setPosition(chartRow + 8, CC, 0, 8), base)
    .setOption('title', 'Machines in each department').setOption('colors', [C.chart])
    .setOption('vAxis', { minValue: 0, format: '0', gridlines: { color: C.line } }).build();
  var donut = opt(sh.newChart().setChartType(Charts.ChartType.PIE).addRange(sh.getRange(L(6) + '1:' + L(7) + '3'))
    .setNumHeaders(1).setPosition(chartRow, CC, 345, 4), base)
    .setOption('title', 'In production: on time vs late').setOption('pieHole', 0.55)
    .setOption('colors', [C.okStrong, C.badStrong]).setOption('legend', { position: 'bottom' }).build();
  sh.insertChart(stage); sh.insertChart(dept); sh.insertChart(donut);
  props_().setProperty('CHARTS_ROW', String(chartRow));
}

/** 🔍 Find Machine: built once (formulas do the work); only the yellow cell is editable. */
function renderFind_(sh) {
  var lay = layoutFind_(), tab = tabByKey_('find');
  var nRows = lay.values.length;
  var W = lay.width;
  ensureSize_(sh, nRows + 5, W);
  sh.setTabColor(tab.color);
  sh.setHiddenGridlines(true);
  sh.setFrozenRows(0);
  sh.setFrozenColumns(0);
  var keep = sh.getRange(lay.input.r, lay.input.c).getValue();
  var grid = sh.getRange(1, 1, sh.getMaxRows(), W);
  grid.breakApart();
  grid.clear();
  grid.setFontFamily(FONT).setFontSize(T.body).setFontColor(C.ink).setVerticalAlignment('middle');
  sh.getRange(1, 1, nRows, W).setValues(lay.values);
  sh.setColumnWidth(1, 16);
  for (var cw = 2; cw <= W; cw++) sh.setColumnWidth(cw, 130);
  [9, 15, 20].forEach(function (g) { sh.setColumnWidth(g, 24); });   // gaps between panels
  sh.setRowHeights(1, nRows, 28);
  var byKind = {};
  lay.fmt.forEach(function (o) { (byKind[o.kind] = byKind[o.kind] || []).push(o); });
  var HEIGHT = { title: 48, input: 52, cardValue: 44, progStep: 44, section: 36, head: 30 };
  lay.fmt.forEach(function (o) { if (HEIGHT[o.kind]) sh.setRowHeight(o.r, HEIGHT[o.kind]); });
  var white = '#FFFFFF', thick = SpreadsheetApp.BorderStyle.SOLID_THICK;
  Object.keys(byKind).forEach(function (kind) {
    var rl = sh.getRangeList(byKind[kind].map(function (o) { return a1_(o.r, o.c, o.nr, o.nc); }));
    switch (kind) {
      case 'title': rl.setFontSize(T.ovTitle).setFontWeight('bold'); break;
      case 'sub': rl.setFontSize(T.sub).setFontColor(C.inkSoft); break;
      case 'inLabel': rl.setFontSize(T.section).setFontWeight('bold').setHorizontalAlignment('right'); break;
      case 'input': rl.setBackground(C.input).setFontSize(T.findInput).setFontWeight('bold')
        .setBorder(true, true, true, true, null, null, C.accent, thick); break;
      case 'cardHead': rl.setFontSize(T.small).setFontColor(C.muted).setFontWeight('bold').setBackground(C.band)
        .setHorizontalAlignment('center'); break;
      case 'cardValue': rl.setFontSize(T.cardValue).setFontWeight('bold').setBackground(C.band).setHorizontalAlignment('center')
        .setWrap(true).setBorder(null, null, true, null, true, null, white, thick); break;
      case 'modelName': rl.setFontColor(C.inkSoft).setFontSize(T.sub); break;
      case 'progLabel': rl.setFontWeight('bold').setFontColor(C.muted).setHorizontalAlignment('right'); break;
      case 'progStep': rl.setFontSize(T.prog).setFontWeight('bold').setHorizontalAlignment('center')
        .setBorder(true, true, true, true, true, null, white, thick); break;
      case 'section': rl.setFontSize(T.section).setFontWeight('bold'); break;
      case 'head': rl.setFontSize(T.head).setFontWeight('bold').setFontColor(C.headInk).setBackground(C.head); break;
      case 'blockBody': rl.setBorder(null, null, true, null, null, true, C.line, SpreadsheetApp.BorderStyle.SOLID).setWrap(true); break;
      case 'certBody': rl.setBorder(null, null, true, null, null, true, C.line, SpreadsheetApp.BorderStyle.SOLID); break;
    }
  });
  byKind.input.forEach(function (o) { sh.getRange(o.r, o.c, o.nr, o.nc).merge(); });
  var inCell = sh.getRange(lay.input.r, lay.input.c);
  var machines = ss_().getSheetByName(tabByKey_('machines').name);
  if (machines) {
    inCell.setDataValidation(SpreadsheetApp.newDataValidation()
      .requireValueInRange(machines.getRange('A' + DATA_ROW + ':A'), true).setAllowInvalid(true)
      .setHelpText('Pick or type a machine serial').build());
  }
  if (keep) inCell.setValue(keep);
  // progress strip colours
  var strip = byKind.progStep[0], sr = sh.getRange(strip.r, strip.c, 1, strip.nc);
  sh.setConditionalFormatRules([
    ['✅', C.okBg, C.ok], ['👉', C.infoBg, C.info], ['⬜', C.greyBg, C.grey]
  ].map(function (x) {
    return SpreadsheetApp.newConditionalFormatRule().whenTextStartsWith(x[0]).setBackground(x[1]).setFontColor(x[2])
      .setRanges([sr]).build();
  }));
  protect_(sh, 'Find Machine: only the yellow box can be changed.', [inCell]);
  props_().setProperty('FIND_VERSION', FIND_VERSION);
}
var FIND_VERSION = 'v2.1';

/** Health cells: J2 = last good sync time, J3 = '' | 'wait' | 'sheet'. The banner formula reads them. */
function writeHealth_(lastOk, state) {
  var sh = ss_().getSheetByName(tabByKey_('overview').name);
  if (!sh) return;
  var P = props_();
  if (lastOk) {
    sh.getRange(2, HEALTH_COL, 2, 1).setValues([[new Date(lastOk)], [state || '']]);
    P.setProperties({ HEALTH_AT: String(Date.now()), STATE: state || '' });
  } else {
    sh.getRange(3, HEALTH_COL).setValue(state || '');
    P.setProperty('STATE', state || '');
  }
}

// ═════════════════════════════════════════════ 6. SYNC ENGINE
function cfg_() {
  var p = props_().getProperties();
  return { url: (p.SUPABASE_URL || '').trim().replace(/\/+$/, ''), key: (p.SUPABASE_KEY || '').trim(),
           secret: p.SYNC_SECRET || '', sheetId: (p.SHEET_ID || '').trim() };
}

/** Problems with the owner's settings, as plain sentences (empty = fine). Pure. */
function checkSettings_(cfg) {
  var errs = [];
  if (!cfg.sheetId) errs.push('SHEET_ID is missing.');
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(cfg.url)) errs.push('SUPABASE_URL must look like https://xxxx.supabase.co');
  if (!cfg.key) errs.push('SUPABASE_KEY is missing.');
  else if (/^sb_secret_/i.test(cfg.key) || /service_role/i.test(cfg.key) || jwtRole_(cfg.key) === 'service_role') {
    errs.push('SUPABASE_KEY is a SECRET / service_role key. Never use it here. Use the publishable key.');
  } else if (!/^sb_publishable_/.test(cfg.key) && jwtRole_(cfg.key) !== 'anon') {
    errs.push('SUPABASE_KEY must be the publishable key (sb_publishable_…) or the legacy anon key.');
  }
  return errs;
}
function jwtRole_(key) {
  var parts = String(key).split('.');
  if (parts.length !== 3 || !/^eyJ/.test(key)) return '';
  try {
    var b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    var json = typeof Utilities !== 'undefined'
      ? Utilities.newBlob(Utilities.base64Decode(b64)).getDataAsString()
      : '';
    return JSON.parse(json).role || '';
  } catch (e) { return ''; }
}

function rpc_(cfg, fn, body) {
  var headers = { apikey: cfg.key };
  if (/^eyJ/.test(cfg.key)) headers.Authorization = 'Bearer ' + cfg.key;  // legacy anon JWT
  var res;
  try {
    res = UrlFetchApp.fetch(cfg.url + '/rest/v1/rpc/' + fn, {
      method: 'post', contentType: 'application/json', headers: headers,
      payload: JSON.stringify(body), muteHttpExceptions: true
    });
  } catch (e) {
    var ne = new Error('ERP not reachable: ' + short_(e && e.message, 200)); ne.erp = true; throw ne;
  }
  var code = res.getResponseCode(), text = res.getContentText();
  if (code !== 200) {
    var msg = text;
    try { msg = JSON.parse(text).message || text; } catch (e2) { /* keep text */ }
    var err = new Error('ERP ' + code + ': ' + short_(msg, 200));
    err.erp = true;
    err.notApproved = /not approved/i.test(msg);
    throw err;
  }
  return JSON.parse(text);
}

/** Pairing code = sha256 hex of the secret (same as the ERP stores). Not secret: the key cannot be derived from it. */
function pairingCode_(secret) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, secret, Utilities.Charset.UTF_8);
  return bytes.map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}
function clientId_(secret) { return pairingCode_(secret).slice(0, 12); }
function approveSql_(code, label) {
  return "insert into public.sheet_sync_clients(key_hash,label,status,approved_at) values ('" +
    code + "','" + String(label).replace(/'/g, '') + "','approved',now());";
}

// Part cache: gzip + base64 in CacheService chunks (max 6 h). A miss just refetches.
var CHUNK = 90000;
function cacheGet_(part, fp) {
  var cache = CacheService.getScriptCache();
  var head = cache.get('p:' + part);
  if (!head) return null;
  var h = JSON.parse(head);
  if (h.fp !== fp) return null;
  var keys = []; for (var i = 0; i < h.n; i++) keys.push('p:' + part + ':' + i);
  var got = cache.getAll(keys), s = '';
  for (var j = 0; j < keys.length; j++) { if (!got[keys[j]]) return null; s += got[keys[j]]; }
  var blob = Utilities.newBlob(Utilities.base64Decode(s), 'application/x-gzip');
  return JSON.parse(Utilities.ungzip(blob).getDataAsString());
}
function cachePut_(part, fp, value) {
  try {
    var s = Utilities.base64Encode(Utilities.gzip(Utilities.newBlob(JSON.stringify(value))).getBytes());
    var map = {}, n = Math.ceil(s.length / CHUNK) || 1;
    for (var i = 0; i < n; i++) map['p:' + part + ':' + i] = s.slice(i * CHUNK, (i + 1) * CHUNK);
    map['p:' + part] = JSON.stringify({ fp: fp, n: n });
    CacheService.getScriptCache().putAll(map, 21600);
  } catch (e) { console.warn('cache put failed for ' + part + ': ' + e); }
}

/**
 * Which fingerprints to act on this tick. Pure.
 * 'recent' follows the activity fingerprint at once; the big 'activity' part is
 * acted on at most every ACTIVITY_EVERY_MIN minutes (its old fingerprint is kept until then).
 */
function planFingerprints_(ver, oldFp, nowMs, lastActivityMs, force) {
  var fp = {};
  Object.keys(ver).forEach(function (k) { fp[k] = ver[k]; });
  fp.recent = ver.activity;
  var activityDue = force || !oldFp || nowMs - (lastActivityMs || 0) >= ACTIVITY_EVERY_MIN * 60000;
  if (!activityDue && oldFp && oldFp.activity !== undefined) fp.activity = oldFp.activity;
  return fp;
}

function syncTick() {
  var now = Date.now();
  if (NIGHT_EVERY_MIN > 1 && isNight_(now) && new Date(now).getUTCMinutes() % NIGHT_EVERY_MIN !== 0) return;
  runSync_(false);
}

function runSync_(force) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return 'busy';
  var P = props_(), now = Date.now();
  try {
    var cfg = cfg_();
    if (!cfg.url || !cfg.key || !cfg.secret || !cfg.sheetId) return 'not set up';
    var state = P.getProperty('STATE') || '';
    var ver;
    try {
      ver = rpc_(cfg, 'mt_sheet_version', { p_key: cfg.secret });
    } catch (e) {
      // ERP side. The banner formula turns red by itself after STALE_MIN minutes.
      P.setProperties({ LAST_ERROR: String(e.message), LAST_ERROR_AT: String(now) });
      if (e.notApproved && state !== 'wait') safe_(function () { writeHealth_(null, 'wait'); });
      return 'error: ' + e.message;
    }

    var oldFp = JSON.parse(P.getProperty('FP') || 'null');
    var fp = planFingerprints_(ver, oldFp, now, Number(P.getProperty('ACTIVITY_AT') || 0), force);
    var changed = changedParts_(fp, oldFp);
    var timeDue = now - Number(P.getProperty('LAST_TIME_REFRESH') || 0) >= TIME_REFRESH_MIN * 60000;
    var tabs = tabsToRebuild_(changed, timeDue, force);

    try {
      if (tabs.length) {
        var data = {};
        var addTabs = function (list) { list.forEach(function (t) { if (tabs.indexOf(t) < 0) tabs.push(t); }); };
        var load = function () {
          var fetch = [];
          partsNeeded_(tabs).forEach(function (p) {
            if (data[p]) return;
            var v = cacheGet_(p, fp[p]); if (v) data[p] = v; else fetch.push(p);
          });
          if (!fetch.length) return;
          var got = rpc_(cfg, 'mt_sheet_export', { p_key: cfg.secret, p_parts: fetch });
          if (fetch.indexOf('activity') >= 0) {
            fp.activity = ver.activity;          // fresh copy -> current fingerprint
            P.setProperty('ACTIVITY_AT', String(now));
            addTabs(tabsToRebuild_(['activity'], false, false));
          }
          fetch.forEach(function (p) { data[p] = got[p] || []; cachePut_(p, fp[p], data[p]); });
        };
        load();
        fp.machine_ids = oldFp && oldFp.machine_ids;
        if (data.machines) {
          fp.machine_ids = machineIdsFp_(data.machines);
          if (!oldFp || oldFp.machine_ids !== fp.machine_ids) { addTabs(tabsToRebuild_(['machine_ids'], false, false)); load(); }
        }
        renderTabs_(tabs, data);
        P.setProperty('FP', JSON.stringify(fp));
        if (timeDue || force) P.setProperty('LAST_TIME_REFRESH', String(now));
      }
      P.setProperties({ LAST_OK: String(now), LAST_ERROR: '' });
      var healthAge = now - Number(P.getProperty('HEALTH_AT') || 0);
      if (state !== '' || tabs.length || healthAge >= HEALTH_EVERY_MIN * 60000) writeHealth_(now, '');
      return tabs.length ? 'updated ' + tabs.map(function (t) { return t.name; }).join(', ') : 'no change';
    } catch (e) {
      P.setProperties({ LAST_ERROR: 'Sheet: ' + String(e && e.message || e), LAST_ERROR_AT: String(now) });
      if (e && e.erp) return 'error: ' + e.message;
      safe_(function () { if (state !== 'sheet') writeHealth_(null, 'sheet'); });
      return 'error: sheet: ' + (e && e.message);
    }
  } finally {
    lock.releaseLock();
  }
}
function safe_(fn) { try { fn(); } catch (e) { console.warn(String(e)); } }

function renderTabs_(tabs, data) {
  var ss = ss_(), idx = buildIndex_(data);
  tabs.forEach(function (tab) {
    var existed = !!ss.getSheetByName(tab.name);
    var sh = getOrCreateSheet_(ss, tab, TABS.indexOf(tab));
    if (!existed && tab.kind === 'table') formatTableTab_(sh, tab, tab.build(data, idx).headers);
    if (!existed && tab.kind === 'entry') formatEntryTab_(sh, tab, entryLists_(data));
    if (tab.kind === 'overview') renderOverview_(sh, buildOverviewModel_(data, idx));
    else if (tab.kind === 'table') writeTable_(sh, tab, tab.build(data, idx));
    else if (tab.kind === 'entry') setEntryValidation_(sh, tab, entryLists_(data));
  });
  if (props_().getProperty('FIND_VERSION') !== FIND_VERSION) {
    renderFind_(getOrCreateSheet_(ss, tabByKey_('find'), TABS.indexOf(tabByKey_('find'))));
  }
}

/**
 * Delete only tabs this script created in earlier versions (exact names in RETIRED_TABS) and
 * an empty "Sheet1". Unknown tabs, entry tabs and "(v1 entries)" tabs are never touched.
 */
function removeRetiredTabs_(ss) {
  var removed = [];
  ss.getSheets().forEach(function (sh) {
    var n = sh.getName();
    var ours = RETIRED_TABS.indexOf(n) >= 0;
    var emptySheet1 = n === 'Sheet1' && sh.getLastRow() === 0 && sh.getLastColumn() === 0;
    if ((ours || emptySheet1) && ss.getSheets().length > 1) { ss.deleteSheet(sh); removed.push(n); }
  });
  return removed;
}

/** v1 entry tabs with staff lines but other columns: keep them untouched under a new name. */
function preserveOldEntries_(ss, tab) {
  var names = [tab.name].concat(Object.keys(TAB_RENAMES).filter(function (o) { return TAB_RENAMES[o] === tab.name; }));
  names.forEach(function (n) {
    var sh = ss.getSheetByName(n);
    if (!sh || sh.getLastRow() < ENTRY_FIRST_ROW) return;
    var head = sh.getRange(HEAD_ROW, 1, 1, tab.headers.length).getValues()[0];
    if (head.join('|') !== tab.headers.join('|')) sh.setName(n + ' (v1 entries)');
  });
}

/** Build/refresh every tab's look (no data needed). */
function buildAllTabs_() {
  var ss = ss_();
  ss.setSpreadsheetTimeZone('Asia/Kolkata');
  ss.setRecalculationInterval(SpreadsheetApp.RecalculationInterval.MINUTE);   // banner formula uses NOW()
  var empty = {}; PARTS.forEach(function (p) { empty[p] = []; });
  var idx = buildIndex_(empty);
  TABS.forEach(function (tab) { if (tab.kind === 'entry') preserveOldEntries_(ss, tab); });
  TABS.forEach(function (tab, i) {
    var sh = getOrCreateSheet_(ss, tab, i);
    if (sh.getIndex() !== i + 1) { ss.setActiveSheet(sh); ss.moveActiveSheet(i + 1); }
    if (tab.kind === 'table') formatTableTab_(sh, tab, tab.build(empty, idx).headers);
    else if (tab.kind === 'entry') formatEntryTab_(sh, tab, entryLists_(empty));
    else if (tab.kind === 'overview' && sh.getLastRow() === 0) renderOverview_(sh, buildOverviewModel_(empty, idx));
  });
  renderFind_(ss.getSheetByName(tabByKey_('find').name));
  removeRetiredTabs_(ss);
}

// ─────────────────────────────── owner functions (Run ▸ in the script editor)
function setup() {
  var P = props_(), cfg = cfg_();
  var errs = checkSettings_(cfg);
  if (errs.length) {
    log_('SETUP STOPPED. Fix these in Project Settings → Script properties, then run setup again:\n- ' + errs.join('\n- '));
    throw new Error(errs.join(' '));
  }
  if (!P.getProperty('SYNC_SECRET')) P.setProperty('SYNC_SECRET', (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''));
  cfg = cfg_();
  buildAllTabs_();
  var label = 'MT Sheet ' + ss_().getName().replace(/[^\w .-]/g, '').slice(0, 50);
  P.setProperty('PAIRING_LABEL', label);
  try {
    rpc_(cfg, 'mt_sheet_version', { p_key: cfg.secret });
    log_('✅ Tabs built. This sheet is already approved. Next: run startAutoSync.');
  } catch (e) {
    if (!e.notApproved) { log_('Tabs built, but the ERP could not be reached: ' + e.message); throw e; }
    writeHealth_(null, 'wait');
    log_('✅ Tabs built. Waiting for approval.');
    logPairing_();
  }
}

function showPairingCode() {
  if (!cfg_().secret) { log_('Run setup first.'); return; }
  logPairing_();
}
function logPairing_() {
  var code = pairingCode_(cfg_().secret), label = props_().getProperty('PAIRING_LABEL') || 'MT Sheet';
  log_('PAIRING CODE (safe to share, it is not the password):\n' + code +
       '\n\nThe ERP admin runs this ONCE in the Supabase SQL editor:\n' + approveSql_(code, label) +
       '\n\nThen run startAutoSync.');
}

function startAutoSync() {
  var cfg = cfg_();
  if (checkSettings_(cfg).length || !cfg.secret) { log_('Run setup first.'); return; }
  ScriptApp.getProjectTriggers().forEach(function (t) {
    var f = t.getHandlerFunction();
    if (f === 'syncTick' || f === 'dailyBackup' || f === 'onSheetEdit') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('syncTick').timeBased().everyMinutes(1).create();
  ScriptApp.newTrigger('dailyBackup').timeBased().everyDays(1).atHour(23).nearMinute(30).inTimezone('Asia/Kolkata').create();
  ScriptApp.newTrigger('onSheetEdit').forSpreadsheet(cfg.sheetId).onEdit().create();
  var r = runSync_(true);
  log_('Auto-sync ON (every minute), nightly backup ON (~23:30 IST), entry time stamps ON.\nFirst sync: ' + r);
}

function refreshNow() { log_('Refresh: ' + runSync_(true)); }

function status() {
  var p = props_().getProperties(), cfg = cfg_();
  var trig = ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction(); });
  var fmt = function (v) { return v ? Utilities.formatDate(new Date(Number(v)), 'Asia/Kolkata', 'dd-MMM-yy HH:mm:ss') : '—'; };
  log_(['SHANTAZ ERP sheet sync — status',
    'Sheet id: ' + (cfg.sheetId || 'not set'),
    'ERP address: ' + (cfg.url || 'not set'),
    'Pairing code starts: ' + (cfg.secret ? clientId_(cfg.secret) + '…' : 'not set'),
    'Auto-sync: ' + (trig.indexOf('syncTick') >= 0 ? 'ON' : 'OFF') +
      ' · Nightly backup: ' + (trig.indexOf('dailyBackup') >= 0 ? 'ON' : 'OFF') +
      ' · Entry time stamps: ' + (trig.indexOf('onSheetEdit') >= 0 ? 'ON' : 'OFF'),
    'Last good sync: ' + fmt(p.LAST_OK),
    'Last error: ' + (p.LAST_ERROR ? p.LAST_ERROR + ' (' + fmt(p.LAST_ERROR_AT) + ')' : 'none'),
    'Last backup: ' + (p.LAST_BACKUP || '—') + (p.LAST_BACKUP_ERROR ? ' · backup error: ' + p.LAST_BACKUP_ERROR : '')
  ].join('\n'));
}

// ─────────────────────────────── entry tabs: auto time (installable trigger, runs as owner)
function onSheetEdit(e) {
  if (!e || !e.range) return;
  var sh = e.range.getSheet(), name = sh.getName();
  var tab = TABS.filter(function (t) { return t.kind === 'entry' && t.name === name; })[0];
  if (!tab) return;
  if (e.range.getRow() > ENTRY_FIRST_ROW || e.range.getLastRow() < ENTRY_FIRST_ROW || e.range.getLastColumn() < 2) return;
  var cols = tab.headers.length;
  var row = sh.getRange(ENTRY_FIRST_ROW, 1, 1, cols).getValues()[0];
  var ready = (tab.required || []).every(function (c) { return row[c - 1] !== '' && row[c - 1] !== null; });
  if (!ready) return;
  // save the line just below the yellow row (newest on top) and empty the yellow row again
  row[0] = new Date();
  sh.insertRowsAfter(ENTRY_FIRST_ROW, 1);
  sh.getRange(ENTRY_FIRST_ROW + 1, 1, 1, cols).setValues([row]).setBackground(C.paper).setFontWeight('normal')
    .setFontSize(T.entry).setBorder(false, false, true, false, false, false, C.line, SpreadsheetApp.BorderStyle.SOLID);
  sh.getRange(ENTRY_FIRST_ROW + 1, 1).setNumberFormat(DATE_FMT);
  sh.setRowHeight(ENTRY_FIRST_ROW + 1, 40);
  sh.getRange(ENTRY_FIRST_ROW, 1, 1, cols).clearContent();
}

// ─────────────────────────────── nightly backup (values + formats only: no script, no secret)
function dailyBackup() {
  var P = props_();
  try {
    var ss = ss_();
    var day = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd');
    var folder = null, fid = P.getProperty('BACKUP_FOLDER_ID');
    if (fid) { try { folder = DriveApp.getFolderById(fid); if (folder.isTrashed()) folder = null; } catch (e) { folder = null; } }
    if (!folder) { folder = DriveApp.createFolder(BACKUP_FOLDER); P.setProperty('BACKUP_FOLDER_ID', folder.getId()); }

    var copy = SpreadsheetApp.create('MT backup ' + day);
    copy.setSpreadsheetTimeZone('Asia/Kolkata');
    ss.getSheets().forEach(function (sh) { sh.copyTo(copy).setName(sh.getName()); });
    var first = copy.getSheets()[0];
    if (first && first.getName() === 'Sheet1' && copy.getSheets().length > 1) copy.deleteSheet(first);
    DriveApp.getFileById(copy.getId()).moveTo(folder);

    var ids = JSON.parse(P.getProperty('BACKUP_IDS') || '[]');
    ids.push(copy.getId());
    while (ids.length > BACKUP_KEEP) {
      var old = ids.shift();
      try { DriveApp.getFileById(old).setTrashed(true); } catch (e) { console.warn('could not trash ' + old + ': ' + e); }
    }
    P.setProperties({ BACKUP_IDS: JSON.stringify(ids), LAST_BACKUP: day, LAST_BACKUP_ERROR: '' });
    return 'ok';
  } catch (e) {
    var msg = 'Backup failed: ' + (e && e.message || e);
    P.setProperties({ LAST_BACKUP_ERROR: msg, LAST_ERROR: msg, LAST_ERROR_AT: String(Date.now()) });
    console.warn(msg);
    return 'error: ' + msg;
  }
}
