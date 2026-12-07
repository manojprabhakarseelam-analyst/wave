import {
  sendAdminOtp,
  verifyAdminOtp,
  getAppointments,
  createAppointment,
  updateAppointment,
  deleteAppointment,
  getAppointmentsByDateRange,
  bookNextSitting,
  searchPatientsDirectory,
  getInvoices,
  createInvoice,
  updateInvoice,
  updateInvoiceStatus
} from './model.js';

const SESSION_STORAGE_KEY = 'waveAdminSession';
const EIGHT_HOURS_MS = 8 * 60 * 60 * 1000;
const LOADER_MIN_DURATION_MS = 850;

const BILLING_CATALOG = [
  { code: 'D011', name: 'Comprehensive Oral Examination', fee: 500.0 },
  { code: 'D114', name: 'Ultrasonic Scaling & Polishing', fee: 1200.0 },
  { code: 'D022', name: 'Digital Dental X-Ray (RVG)', fee: 450.0 },
  { code: 'D532', name: 'Composite Tooth-Coloured Filling', fee: 1800.0 },
  { code: 'D118', name: 'Laser Teeth Whitening Session', fee: 5500.0 },
  { code: 'D613', name: 'Zirconia Dental Crown / Implant', fee: 18500.0 },
  { code: 'D419', name: 'Single-Sitting Root Canal Therapy', fee: 4500.0 },
  { code: 'D821', name: '3D Intraoral Scan & Aligner Consult', fee: 1500.0 }
];

let appointments = [];
let invoices = [];
let searchSuggestionsList = [];

let authStep = 'email';
let activeWorkspaceTab = 'appointments';
let currentAdminEmail = '';
let demoOtpCode = '';
let selectedRowIndices = [];
let activeDetailIndex = null;
let currentBillingPatientId = null;
let detailsModalMode = 'reschedule';
let billingStatusFilter = 'ALL';
let showTotalRevenueMode = false;

let draftInvoiceItems = [];
let isManualTotalOverride = false;
let isManualPayingNowOverride = false;
let isManualStatusOverride = false;
let isIssuingInvoice = false;

let editDraftInvoiceItems = [];
let isEditManualTotalOverride = false;
let isEditManualPayingNowOverride = false;
let isEditManualStatusOverride = false;
let isUpdatingInvoice = false;
window.isUpdatingInvoice = false;

let lastEditedInvoiceSnapshot = null;
let isLoggingOut = false;
let isBulkDeleting = false;
let singleClickTimeout = null;
let newApptTimer = null;
let globalErrorTimer = null;

function setUpdatingInvoiceState(val) {
  isUpdatingInvoice = Boolean(val);
  window.isUpdatingInvoice = isUpdatingInvoice;
}

function waitMinimumLoader(startedAt, minMs = LOADER_MIN_DURATION_MS) {
  const elapsed = Date.now() - startedAt;
  const remaining = Math.max(0, minMs - elapsed);
  if (remaining === 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, remaining));
}

function getTodayStr() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatCurrency(val) {
  const num = Number(val || 0);
  return `₹${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showGlobalError(message, autoHideMs = 7000) {
  const bar = document.getElementById('globalSystemErrorBar');
  const textEl = document.getElementById('globalSystemErrorText');
  if (!bar || !textEl) return;

  textEl.textContent = message || 'Internet connection or server error occurred.';
  bar.classList.remove('d-none');

  if (globalErrorTimer) {
    clearTimeout(globalErrorTimer);
    globalErrorTimer = null;
  }
  if (autoHideMs > 0) {
    globalErrorTimer = setTimeout(() => {
      hideGlobalError();
    }, autoHideMs);
  }
}

function hideGlobalError() {
  const bar = document.getElementById('globalSystemErrorBar');
  if (bar) bar.classList.add('d-none');
  if (globalErrorTimer) {
    clearTimeout(globalErrorTimer);
    globalErrorTimer = null;
  }
}

function syncModalBodyLock() {
  const modalIds = [
    'patientDetailsModal',
    'patientDirectoryProfileModal',
    'newAppointmentModal',
    'logoutConfirmModal',
    'createInvoiceModal',
    'editInvoiceModal',
    'invoiceSavedPopupModal',
    'receiptPreviewModal',
    'bulkDeleteConfirmModal'
  ];
  const anyOpen = modalIds.some((id) => {
    const el = document.getElementById(id);
    return el ? el.classList.contains('show') : false;
  });
  document.body.style.overflow = anyOpen ? 'hidden' : '';
}

function normalizeAppointment(row = {}) {
  return {
    id: row.id ?? row._id ?? null,
    patientId: row.patientId ?? row.patient_id ?? row.patientID ?? null,
    patientName: row.patientName ?? row.patient_name ?? '',
    patientPhone: String(row.patientPhone ?? row.patient_phone ?? ''),
    service: row.service ?? '',
    doctor: row.doctor ?? '',
    date: String(row.date ?? row.appointment_date ?? '').slice(0, 10),
    time: row.time ?? row.time_slot ?? '',
    notes: row.notes ?? ''
  };
}

function normalizeInvoice(row = {}) {
  let rawItems = [];
  if (Array.isArray(row.items)) {
    rawItems = row.items;
  } else if (typeof row.items === 'string' && row.items.trim()) {
    try {
      const parsed = JSON.parse(row.items);
      if (Array.isArray(parsed)) rawItems = parsed;
    } catch {
      rawItems = [];
    }
  }

  const resolvedPatientId = row.patientId ?? row.patient_id ?? null;
  const resolvedDate = String(
    row.date ?? row.invoice_date ?? row.bill_date ?? ''
  ).slice(0, 10);

  return {
    id: row.id ?? row.bill_id ?? row._id ?? null,
    patientId: resolvedPatientId,
    patient_id: resolvedPatientId,
    invoiceId: row.invoiceId ?? row.invoice_id ?? row.invoice_number ?? '',
    patientName: row.patientName ?? row.patient_name ?? '',
    patientPhone: String(row.patientPhone ?? row.patient_phone ?? ''),
    doctor: row.doctor ?? '',
    date: resolvedDate,
    paymentMethod: row.paymentMethod ?? row.payment_method ?? 'UPI / Card',
    status: row.status ?? row.payment_status ?? 'Pending',
    customTotal: row.customTotal ?? row.totalAmount ?? row.total_amount ?? null,
    payingNow: row.payingNow ?? row.paidAmount ?? row.paid_amount ?? null,
    discount: 0,
    items: rawItems.map((it) => ({
      code: it.code ?? it.procedure_code ?? 'D011',
      description: it.description ?? it.procedure_name ?? '',
      qty: Number(it.qty ?? it.quantity ?? 1),
      unitPrice: Number(it.unitPrice ?? it.unit_price ?? 0)
    }))
  };
}

function resolveBillingPatientId(prefillApp = null, editInvoice = null) {
  const directId =
    editInvoice?.patientId ??
    editInvoice?.patient_id ??
    prefillApp?.patientId ??
    prefillApp?.patient_id ??
    prefillApp?.id ??
    null;

  if (directId !== null && directId !== undefined && directId !== '') {
    return directId;
  }

  const phone = String(
    editInvoice?.patientPhone ??
      editInvoice?.patient_phone ??
      prefillApp?.patientPhone ??
      prefillApp?.patient_phone ??
      document.getElementById('invPatientPhone')?.value ??
      ''
  ).trim();

  if (phone) {
    const matchedAppt = appointments.find(
      (app) => String(app.patientPhone || '').trim() === phone
    );
    if (matchedAppt) {
      return matchedAppt.patientId ?? matchedAppt.id ?? null;
    }
  }

  return null;
}

async function fetchAndRenderInvoices() {
  try {
    const res = await getInvoices();
    const list = Array.isArray(res)
      ? res
      : Array.isArray(res?.invoices)
        ? res.invoices
        : Array.isArray(res?.data)
          ? res.data
          : Array.isArray(res?.rows)
            ? res.rows
            : [];

    invoices = list.map(normalizeInvoice);
    renderBillingDashboard();
  } catch (err) {
    console.error('fetchAndRenderInvoices error:', err);
    invoices = [];
    renderBillingDashboard();
    showGlobalError(
      err?.message || 'Unable to retrieve invoices. Check your internet or server connection.'
    );
  }
}

async function loadWorkspaceData(target = 'appointments') {
  const tasks = [];

  if (target === 'all' || target === 'appointments') {
    tasks.push(
      (async () => {
        try {
          const rows = await getAppointments();
          appointments = Array.isArray(rows) ? rows.map(normalizeAppointment) : [];
          selectedRowIndices = [];
          renderAppointmentsTable();
        } catch (err) {
          console.error('loadWorkspaceData appointments error:', err);
          appointments = [];
          renderAppointmentsTable();
          showGlobalError(
            err?.message || 'Unable to retrieve appointments. Check your internet or server connection.'
          );
        }
      })()
    );
  }

  if (target === 'billing' || (target === 'all' && activeWorkspaceTab === 'billing')) {
    tasks.push(fetchAndRenderInvoices());
  }

  await Promise.all(tasks);
}

function setAuthStep(step) {
  authStep = step;
  document.getElementById('stepEmailSection').classList.toggle('d-none', step !== 'email');
  document.getElementById('stepOtpSection').classList.toggle('d-none', step !== 'otp');

  const isDash = step === 'dashboard';
  const headerActionsCol = document.getElementById('headerActionsCol');
  headerActionsCol.classList.toggle('d-none', !isDash);
  headerActionsCol.classList.toggle('d-flex', isDash);

  if (!isDash) {
    document.getElementById('dashboardAppointmentsSection').classList.add('d-none');
    document.getElementById('dashboardBillingSection').classList.add('d-none');
    const searchCol = document.getElementById('headerSearchCol');
    searchCol.classList.add('d-none');
    searchCol.classList.remove('d-flex');
  } else {
    switchWorkspaceTab(activeWorkspaceTab);
  }
}

async function switchWorkspaceTab(tab) {
  activeWorkspaceTab = tab;
  const isAppt = tab === 'appointments';

  document.getElementById('dashboardAppointmentsSection').classList.toggle('d-none', !isAppt);
  document.getElementById('dashboardBillingSection').classList.toggle('d-none', isAppt);

  const searchCol = document.getElementById('headerSearchCol');
  searchCol.classList.toggle('d-none', !isAppt);
  searchCol.classList.toggle('d-flex', isAppt);

  const addApptBtn = document.getElementById('headerAddAppointmentBtn');
  if (addApptBtn) {
    addApptBtn.classList.toggle('d-none', !isAppt);
  }

  document.getElementById('switchToAppointmentsBtn').classList.toggle('d-none', isAppt);
  document.getElementById('switchToBillingBtn').classList.toggle('d-none', !isAppt);

  if (isAppt) {
    renderAppointmentsTable();
    await loadWorkspaceData('appointments');
  } else {
    showTotalRevenueMode = false;
    await fetchAndRenderInvoices();
  }
}

async function handleSendOtp(event) {
  event.preventDefault();
  const emailField = document.getElementById('adminEmailField');
  const normalizedEmail = emailField.value.trim().toLowerCase();
  if (!normalizedEmail) return;

  const errBox = document.getElementById('adminEmailErrorBox');
  const btn = document.getElementById('sendOtpSubmitBtn');
  const spinner = document.getElementById('sendOtpSpinner');
  const label = document.getElementById('sendOtpBtnLabel');

  errBox.classList.add('d-none');
  btn.disabled = true;
  spinner.classList.remove('d-none');
  label.textContent = 'Sending OTP...';

  try {
    const data = await sendAdminOtp(normalizedEmail);

    if (data && data.success) {
      currentAdminEmail = normalizedEmail;
      demoOtpCode = '';
      document.getElementById('demoOtpBadge').classList.add('d-none');
      document.getElementById('demoOtpBadge').classList.remove('d-inline-block');
      document.getElementById('displayOtpEmail').textContent = normalizedEmail;
      document.getElementById('adminOtpField').value = '';
      document.getElementById('adminOtpErrorBox').classList.add('d-none');
      document.getElementById('resendOtpSuccessBox').classList.add('d-none');
      setAuthStep('otp');
    } else {
      const msg = data?.message || 'Access Denied: Email not recognized in authorized directory.';
      errBox.textContent = msg;
      errBox.classList.remove('d-none');
      if (data?.offline) showGlobalError(msg);
    }
  } catch (err) {
    console.error('handleSendOtp error:', err);
    const msg = err?.message || 'Unable to send OTP.';
    errBox.textContent = msg;
    errBox.classList.remove('d-none');
    showGlobalError(msg);
  } finally {
    btn.disabled = false;
    spinner.classList.add('d-none');
    label.textContent = 'Send 6-Digit OTP';
  }
}

async function handleResendOtp() {
  const normalizedEmail =
    currentAdminEmail || document.getElementById('adminEmailField').value.trim().toLowerCase();
  const resendBtn = document.getElementById('resendOtpBtn');
  const errBox = document.getElementById('adminOtpErrorBox');
  const okBox = document.getElementById('resendOtpSuccessBox');

  resendBtn.disabled = true;
  resendBtn.textContent = 'Resending...';
  errBox.classList.add('d-none');
  okBox.classList.add('d-none');

  try {
    const data = await sendAdminOtp(normalizedEmail);

    if (data && data.success) {
      demoOtpCode = '';
      document.getElementById('demoOtpBadge').classList.add('d-none');
      okBox.classList.remove('d-none');
      setTimeout(() => okBox.classList.add('d-none'), 4000);
    } else {
      const msg = data?.message || 'Failed to resend OTP.';
      errBox.textContent = msg;
      errBox.classList.remove('d-none');
      if (data?.offline) showGlobalError(msg);
    }
  } catch (err) {
    console.error('handleResendOtp error:', err);
    const msg = err?.message || 'Failed to resend OTP.';
    errBox.textContent = msg;
    errBox.classList.remove('d-none');
    showGlobalError(msg);
  } finally {
    resendBtn.disabled = false;
    resendBtn.textContent = 'Resend OTP';
  }
}

function finishOtpSignIn(normalizedEmail) {
  localStorage.setItem(
    SESSION_STORAGE_KEY,
    JSON.stringify({ email: normalizedEmail, timestamp: Date.now() })
  );

  setTimeout(() => {
    document.getElementById('otpVerifyingSpinnerBox').classList.add('d-none');
    document.getElementById('adminOtpForm').classList.remove('d-none');
    document.getElementById('adminOtpField').value = '';
    activeWorkspaceTab = 'appointments';
    setAuthStep('dashboard');
  }, 650);
}

async function handleVerifyOtp(event) {
  event.preventDefault();
  const normalizedEmail =
    currentAdminEmail || document.getElementById('adminEmailField').value.trim().toLowerCase();
  const code = document.getElementById('adminOtpField').value.trim();

  const otpForm = document.getElementById('adminOtpForm');
  const spinnerBox = document.getElementById('otpVerifyingSpinnerBox');
  const errBox = document.getElementById('adminOtpErrorBox');

  errBox.classList.add('d-none');
  otpForm.classList.add('d-none');
  spinnerBox.classList.remove('d-none');

  try {
    const data = await verifyAdminOtp(normalizedEmail, code);

    if (data && data.success) {
      finishOtpSignIn(normalizedEmail);
    } else {
      spinnerBox.classList.add('d-none');
      otpForm.classList.remove('d-none');
      const msg = data?.message || 'Invalid OTP code.';
      errBox.textContent = msg;
      errBox.classList.remove('d-none');
      if (data?.offline) showGlobalError(msg);
    }
  } catch (err) {
    console.error('handleVerifyOtp error:', err);
    spinnerBox.classList.add('d-none');
    otpForm.classList.remove('d-none');
    const msg = err?.message || 'Error contacting verification server.';
    errBox.textContent = msg;
    errBox.classList.remove('d-none');
    showGlobalError(msg);
  }
}

function handleBackToEmail() {
  document.getElementById('adminOtpErrorBox').classList.add('d-none');
  document.getElementById('resendOtpSuccessBox').classList.add('d-none');
  document.getElementById('adminOtpField').value = '';
  demoOtpCode = '';
  setAuthStep('email');
}

function openLogoutModal() {
  isLoggingOut = false;
  document.getElementById('logoutPromptView').classList.remove('d-none');
  document.getElementById('logoutLoadingView').classList.add('d-none');
  document.getElementById('logoutConfirmModal').classList.add('show');
  syncModalBodyLock();
}

function closeLogoutModal() {
  if (isLoggingOut) return;
  document.getElementById('logoutConfirmModal').classList.remove('show');
  syncModalBodyLock();
}

function executeLogout() {
  isLoggingOut = true;
  document.getElementById('logoutPromptView').classList.add('d-none');
  document.getElementById('logoutLoadingView').classList.remove('d-none');

  setTimeout(() => {
    localStorage.removeItem(SESSION_STORAGE_KEY);
    isLoggingOut = false;
    document.getElementById('logoutConfirmModal').classList.remove('show');
    syncModalBodyLock();

    appointments = [];
    invoices = [];
    searchSuggestionsList = [];
    currentAdminEmail = '';
    demoOtpCode = '';
    selectedRowIndices = [];
    currentBillingPatientId = null;
    document.getElementById('adminEmailField').value = '';
    document.getElementById('adminOtpField').value = '';
    document.getElementById('adminSearchInput').value = '';
    document.getElementById('adminSuggestionsPopover').classList.add('d-none');
    setAuthStep('email');
  }, 850);
}

function getFilteredAppointments() {
  const q = document.getElementById('adminSearchInput').value.trim().toLowerCase();
  const fromVal = document.getElementById('apptDateFrom').value;
  const toVal = document.getElementById('apptDateTo').value;

  return appointments
    .map((app, originalIndex) => ({ ...app, originalIndex }))
    .filter((app) => {
      const matchesQuery =
        !q ||
        app.patientName.toLowerCase().includes(q) ||
        app.patientPhone.toLowerCase().includes(q) ||
        app.service.toLowerCase().includes(q) ||
        app.doctor.toLowerCase().includes(q);

      const matchesFrom = !fromVal || app.date >= fromVal;
      const matchesTo = !toVal || app.date <= toVal;
      return matchesQuery && matchesFrom && matchesTo;
    });
}

async function handleDateRangeChange() {
  const fromVal = document.getElementById('apptDateFrom').value;
  const toVal = document.getElementById('apptDateTo').value;
  document.getElementById('clearDateFilterBtn').classList.toggle('d-none', !fromVal && !toVal);

  if (fromVal && toVal) {
    try {
      const rows = await getAppointmentsByDateRange(fromVal, toVal);
      appointments = Array.isArray(rows) ? rows.map(normalizeAppointment) : [];
      selectedRowIndices = [];
      renderAppointmentsTable();
    } catch (err) {
      console.error('handleDateRangeChange error:', err);
      showGlobalError(
        err?.message || 'Unable to retrieve appointments for selected date range.'
      );
    }
    return;
  }

  if (!fromVal && !toVal) {
    await loadWorkspaceData('appointments');
    return;
  }

  renderAppointmentsTable();
}

async function clearDateFilter() {
  document.getElementById('apptDateFrom').value = '';
  document.getElementById('apptDateTo').value = '';
  document.getElementById('clearDateFilterBtn').classList.add('d-none');
  await loadWorkspaceData('appointments');
}

function clearSearchFilter() {
  document.getElementById('adminSearchInput').value = '';
  searchSuggestionsList = [];
  document.getElementById('adminSuggestionsPopover').classList.add('d-none');
  renderAppointmentsTable();
}

async function handleSearchInputChange(value) {
  const trimmed = value.trim();
  const popover = document.getElementById('adminSuggestionsPopover');
  renderAppointmentsTable();

  if (!trimmed) {
    searchSuggestionsList = [];
    popover.classList.add('d-none');
    popover.innerHTML = '';
    return;
  }

  let dbPatients = [];
  try {
    dbPatients = await searchPatientsDirectory(trimmed);
  } catch (err) {
    console.error('handleSearchInputChange error:', err);
    const msg = err?.message || 'Unable to search patient directory due to network/server error.';
    popover.innerHTML = `<div class="p-2 small text-danger text-center fw-medium">${escapeHtml(msg)}</div>`;
    popover.classList.remove('d-none');
    showGlobalError(msg);
    return;
  }

  const qLower = trimmed.toLowerCase();
  const seenKeys = new Set();
  const merged = [];

  const addCandidate = (p) => {
    const name = String(p.patientName ?? p.patient_name ?? '').trim();
    const phone = String(p.patientPhone ?? p.Phone_number ?? p.patient_phone ?? '').trim();
    const key = `${name.toLowerCase()}|${phone}`;
    if (!name || seenKeys.has(key)) return;
    seenKeys.add(key);
    merged.push({
      patientId: p.patientId ?? p.Patient_id ?? p.patient_id ?? null,
      patientName: name,
      patientPhone: phone,
      service: p.service ?? p.Treatment ?? '',
      doctor: p.doctor ?? p.Doctor ?? ''
    });
  };

  dbPatients.forEach(addCandidate);

  appointments
    .filter(
      (app) =>
        app.patientName.toLowerCase().includes(qLower) ||
        app.patientPhone.toLowerCase().includes(qLower) ||
        app.service.toLowerCase().includes(qLower) ||
        app.doctor.toLowerCase().includes(qLower)
    )
    .forEach(addCandidate);

  invoices
    .filter(
      (inv) =>
        inv.patientName.toLowerCase().includes(qLower) ||
        inv.patientPhone.toLowerCase().includes(qLower) ||
        inv.doctor.toLowerCase().includes(qLower)
    )
    .forEach(addCandidate);

  searchSuggestionsList = merged;

  if (merged.length === 0) {
    popover.innerHTML = '<div class="p-2 small text-bodygray text-center">No matching patient records found.</div>';
  } else {
    popover.innerHTML = merged
      .map(
        (p, idx) => `
          <div onclick="selectSearchSuggestion(${idx})" class="suggestion-row d-flex align-items-center justify-content-between gap-2">
            <div>
              <div class="small fw-semibold text-charcoal">${escapeHtml(p.patientName)}</div>
              <div class="text-bodygray" style="font-size: 0.74rem;">
                ${escapeHtml(p.service || 'Patient Record')}${p.doctor ? ` — <span class="text-lavender fw-medium">${escapeHtml(p.doctor)}</span>` : ''}
              </div>
            </div>
            <span class="small fw-semibold text-charcoal font-monospace">${escapeHtml(p.patientPhone)}</span>
          </div>
        `
      )
      .join('');
  }
  popover.classList.remove('d-none');
}

function handleSearchFocus() {
  if (document.getElementById('adminSearchInput').value.trim()) {
    document.getElementById('adminSuggestionsPopover').classList.remove('d-none');
  }
}

function selectSearchSuggestion(idx) {
  document.getElementById('adminSuggestionsPopover').classList.add('d-none');
  const patient = searchSuggestionsList[idx];
  if (!patient) return;
  document.getElementById('adminSearchInput').value = patient.patientName;
  openPatientDirectoryModal(patient);
}

async function openPatientDirectoryModal(patient) {
  if (!patient) return;

  if (!Array.isArray(invoices) || invoices.length === 0) {
    await fetchAndRenderInvoices();
  }

  const targetPhone = String(patient.patientPhone || '').trim();
  const targetName = String(patient.patientName || '').trim().toLowerCase();

  const patientAppointments = appointments.filter(
    (app) =>
      (targetPhone && String(app.patientPhone || '').trim() === targetPhone) ||
      String(app.patientName || '').trim().toLowerCase() === targetName
  );

  const patientInvoices = invoices.filter(
    (inv) =>
      (targetPhone && String(inv.patientPhone || '').trim() === targetPhone) ||
      String(inv.patientName || '').trim().toLowerCase() === targetName
  );

  document.getElementById('patientDirectoryProfileContent').innerHTML = `
    <div class="inv-header-strip pe-4">
      <span class="text-uppercase fw-bold text-lavender d-block mb-1" style="font-size: 0.7rem; letter-spacing: 0.14em;">
        Wave Dental Care &bull; Patient Master Record
      </span>
      <h3 class="fs-4 fw-semibold text-charcoal mb-1">${escapeHtml(patient.patientName)}</h3>
      <p class="small text-bodygray mb-0">
        Phone: <strong class="font-monospace text-charcoal">${escapeHtml(patient.patientPhone || '—')}</strong>
        ${patient.service ? `&bull; Treatment: <strong class="text-lavender">${escapeHtml(patient.service)}</strong>` : ''}
        ${patient.doctor ? `&bull; Doctor: <strong class="text-charcoal">${escapeHtml(patient.doctor)}</strong>` : ''}
      </p>
    </div>

    <div class="inv-section-card">
      <div class="d-flex justify-content-between align-items-center mb-2">
        <span class="text-uppercase fw-bold text-lavender-deep" style="font-size: 0.72rem; letter-spacing: 0.08em;">
          Appointments (${patientAppointments.length})
        </span>
      </div>
      ${
        patientAppointments.length === 0
          ? '<div class="small text-bodygray py-2">No appointments found for this patient.</div>'
          : `
            <div class="table-responsive">
              <table class="table table-sm small mb-0">
                <thead>
                  <tr>
                    <th>Service</th>
                    <th>Doctor</th>
                    <th>Date &amp; Slot</th>
                    <th>Notes</th>
                  </tr>
                </thead>
                <tbody>
                  ${patientAppointments
                    .map(
                      (app) => `
                        <tr>
                          <td class="fw-medium text-lavender">${escapeHtml(app.service)}</td>
                          <td>${escapeHtml(app.doctor)}</td>
                          <td>
                            <div class="fw-medium text-charcoal">${escapeHtml(app.date)}</div>
                            <div class="text-bodygray">${escapeHtml(app.time)}</div>
                          </td>
                          <td class="text-bodygray">${escapeHtml(app.notes || '—')}</td>
                        </tr>
                      `
                    )
                    .join('')}
                </tbody>
              </table>
            </div>
          `
      }
    </div>

    <div class="inv-section-card">
      <div class="d-flex justify-content-between align-items-center mb-2">
        <span class="text-uppercase fw-bold text-lavender-deep" style="font-size: 0.72rem; letter-spacing: 0.08em;">
          Billing &amp; Invoices (${patientInvoices.length})
        </span>
      </div>
      ${
        patientInvoices.length === 0
          ? '<div class="small text-bodygray py-2">No invoices recorded for this patient.</div>'
          : `
            <div class="table-responsive">
              <table class="table table-sm small mb-0">
                <thead>
                  <tr>
                    <th>Invoice #</th>
                    <th>Date</th>
                    <th>Total</th>
                    <th>Paid</th>
                    <th>Status</th>
                    <th class="text-end">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  ${patientInvoices
                    .map((inv) => {
                      const t = computeInvoiceAmounts(inv);
                      const statusText = inv.status || 'Pending';
                      const badgeClass =
                        statusText.toLowerCase() === 'paid' ? 'status-badge-paid' : 'status-badge-pending';
                      return `
                        <tr>
                          <td class="font-monospace fw-semibold">${escapeHtml(inv.invoiceId)}</td>
                          <td>${escapeHtml(inv.date)}</td>
                          <td class="fw-bold">${formatCurrency(t.totalPayable)}</td>
                          <td class="text-success fw-semibold">${formatCurrency(t.paidAmount)}</td>
                          <td>
                            <span class="badge rounded-pill px-2 py-1 fw-semibold ${badgeClass}" style="font-size: 0.68rem;">
                              ${escapeHtml(statusText)}
                            </span>
                          </td>
                          <td class="text-end">
                            <div class="d-inline-flex gap-1">
                              <button
                                type="button"
                                onclick="closePatientDirectoryModal(); openEditInvoiceModal('${escapeHtml(inv.invoiceId)}');"
                                class="btn btn-soft-outline py-1 px-2"
                                style="font-size: 0.66rem;"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onclick="closePatientDirectoryModal(); openReceiptModal('${escapeHtml(inv.invoiceId)}');"
                                class="btn btn-lavender py-1 px-2"
                                style="font-size: 0.66rem;"
                              >
                                Receipt
                              </button>
                            </div>
                          </td>
                        </tr>
                      `;
                    })
                    .join('')}
                </tbody>
              </table>
            </div>
          `
      }
    </div>
  `;

  document.getElementById('patientDirectoryProfileModal').classList.add('show');
  syncModalBodyLock();
}

function closePatientDirectoryModal() {
  document.getElementById('patientDirectoryProfileModal').classList.remove('show');
  syncModalBodyLock();
}

function toggleRowSelection(originalIndex) {
  const exists = selectedRowIndices.includes(originalIndex);
  selectedRowIndices = exists
    ? selectedRowIndices.filter((i) => i !== originalIndex)
    : [...selectedRowIndices, originalIndex];
  renderAppointmentsTable();
}

function clearRowSelection() {
  selectedRowIndices = [];
  renderAppointmentsTable();
}

function handleAppointmentRowClick(originalIndex) {
  if (selectedRowIndices.length > 0) {
    toggleRowSelection(originalIndex);
    return;
  }
  if (singleClickTimeout) {
    clearTimeout(singleClickTimeout);
    singleClickTimeout = null;
  }
  singleClickTimeout = setTimeout(() => {
    singleClickTimeout = null;
    openPatientDetailsModal(originalIndex);
  }, 220);
}

function handleAppointmentRowDoubleClick(originalIndex) {
  if (singleClickTimeout) {
    clearTimeout(singleClickTimeout);
    singleClickTimeout = null;
  }
  toggleRowSelection(originalIndex);
}

function toggleSelectAllVisible() {
  const visible = getFilteredAppointments();
  const allSelected =
    visible.length > 0 && visible.every((item) => selectedRowIndices.includes(item.originalIndex));

  if (allSelected) {
    const visibleSet = new Set(visible.map((item) => item.originalIndex));
    selectedRowIndices = selectedRowIndices.filter((idx) => !visibleSet.has(idx));
  } else {
    const merged = new Set([
      ...selectedRowIndices,
      ...visible.map((item) => item.originalIndex)
    ]);
    selectedRowIndices = Array.from(merged);
  }
  renderAppointmentsTable();
}

function renderAppointmentsTable() {
  const visible = getFilteredAppointments();
  const hasQuery = Boolean(document.getElementById('adminSearchInput').value.trim());
  const hasSelection = selectedRowIndices.length > 0;
  const allSelected =
    visible.length > 0 && visible.every((item) => selectedRowIndices.includes(item.originalIndex));

  document.getElementById('statTotalAppointments').textContent = String(visible.length);
  document.getElementById('clearSearchInlineBtn').classList.toggle('d-none', !hasQuery);

  const selectionBar = document.getElementById('multiSelectionBar');
  selectionBar.classList.toggle('d-none', !hasSelection);
  selectionBar.classList.toggle('d-inline-flex', hasSelection);

  if (hasSelection) {
    document.getElementById('selectedCountLabel').textContent = `${selectedRowIndices.length} selected`;
    document.getElementById('toggleSelectAllBtn').textContent = allSelected ? 'Unselect All' : 'Select All';
    document.getElementById('bulkDeleteActionBtn').textContent = `Delete (${selectedRowIndices.length})`;
  }

  const theadRow = document.getElementById('appointmentsTableHeadRow');
  theadRow.innerHTML = `
    ${
      hasSelection
        ? `<th style="width: 42px;"><input type="checkbox" ${allSelected ? 'checked' : ''} onchange="toggleSelectAllVisible()" aria-label="Select all visible reservations" class="form-check-input" /></th>`
        : ''
    }
    <th>Patient Name</th>
    <th>Phone</th>
    <th>Service</th>
    <th>Doctor</th>
    <th>Date &amp; Slot</th>
  `;

  const tbody = document.getElementById('appointmentsTableBody');
  if (visible.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="${hasSelection ? 6 : 5}" class="text-center py-5 text-bodygray">
          No matching appointments found.
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = visible
    .map((app) => {
      const isSelected = selectedRowIndices.includes(app.originalIndex);
      return `
        <tr
          onclick="handleAppointmentRowClick(${app.originalIndex})"
          ondblclick="handleAppointmentRowDoubleClick(${app.originalIndex})"
          class="${isSelected ? 'row-selected' : ''}"
        >
          ${
            hasSelection
              ? `<td onclick="event.stopPropagation();"><input type="checkbox" ${isSelected ? 'checked' : ''} onchange="toggleRowSelection(${app.originalIndex})" aria-label="Select ${escapeHtml(app.patientName)}" class="form-check-input" /></td>`
              : ''
          }
          <td class="fw-semibold text-charcoal">${escapeHtml(app.patientName)}</td>
          <td class="font-monospace text-bodygray">${escapeHtml(app.patientPhone)}</td>
          <td class="fw-medium text-lavender">${escapeHtml(app.service)}</td>
          <td class="text-charcoal">${escapeHtml(app.doctor)}</td>
          <td>
            <div class="d-flex align-items-center justify-content-between gap-3">
              <div>
                <div class="text-charcoal fw-medium">${escapeHtml(app.date)}</div>
                <div class="small text-bodygray">${escapeHtml(app.time)}</div>
              </div>
              ${
                !hasSelection
                  ? `
                    <button
                      type="button"
                      onclick="event.stopPropagation(); openSingleAppointmentDeleteModal(${app.originalIndex});"
                      title="Delete appointment"
                      aria-label="Delete appointment for ${escapeHtml(app.patientName)}"
                      class="btn-remove-procedure flex-shrink-0"
                    >
                      <svg width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                        <path
                          stroke-linecap="round"
                          stroke-linejoin="round"
                          d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0"
                        />
                      </svg>
                    </button>
                  `
                  : ''
              }
            </div>
          </td>
        </tr>
      `;
    })
    .join('');
}

function showAppointmentsBanner(message) {
  const banner = document.getElementById('appointmentsBannerBox');
  banner.textContent = message;
  banner.classList.remove('d-none');
  setTimeout(() => banner.classList.add('d-none'), 3500);
}

function setBulkDeleteProgress(percent, labelText) {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const bar = document.getElementById('bulkDeleteProgressBar');
  const pctLabel = document.getElementById('bulkDeleteProgressPercent');
  const textLabel = document.getElementById('bulkDeleteProgressLabel');

  if (bar) {
    bar.style.width = `${clamped}%`;
    bar.setAttribute('aria-valuenow', String(clamped));
  }
  if (pctLabel) {
    pctLabel.textContent = `${clamped}%`;
  }
  if (textLabel && labelText) {
    textLabel.textContent = labelText;
  }
}

function openBulkDeleteModal() {
  if (selectedRowIndices.length === 0) return;
  isBulkDeleting = false;

  const promptView = document.getElementById('bulkDeletePromptView');
  const progressView = document.getElementById('bulkDeleteProgressView');
  if (promptView) promptView.classList.remove('d-none');
  if (progressView) progressView.classList.add('d-none');
  setBulkDeleteProgress(0, 'Deleting reservations...');

  const confirmBtn = document.getElementById('confirmBulkDeleteBtn');
  if (confirmBtn) confirmBtn.disabled = false;

  document.getElementById('bulkDeleteHeading').textContent =
    `Delete Selected Reservations (${selectedRowIndices.length})?`;

  const listEl = document.getElementById('bulkDeleteSummaryList');
  listEl.innerHTML = selectedRowIndices
    .map((idx) => {
      const item = appointments[idx];
      if (!item) return '';
      return `
        <div class="pb-2 border-bottom" style="border-color: var(--lavender-pale);">
          <div class="d-flex justify-content-between">
            <strong class="text-charcoal">${escapeHtml(item.patientName)}</strong>
            <span class="font-monospace text-bodygray">${escapeHtml(item.patientPhone)}</span>
          </div>
          <div class="text-lavender fw-medium">${escapeHtml(item.service)}</div>
          <div class="text-bodygray">${escapeHtml(item.doctor)} &bull; ${escapeHtml(item.date)} (${escapeHtml(item.time)})</div>
        </div>
      `;
    })
    .join('');

  document.getElementById('bulkDeleteConfirmModal').classList.add('show');
  syncModalBodyLock();
}

function openSingleAppointmentDeleteModal(originalIndex) {
  if (!appointments[originalIndex]) return;
  selectedRowIndices = [originalIndex];
  openBulkDeleteModal();
}

function closeBulkDeleteModal() {
  if (isBulkDeleting) return;
  document.getElementById('bulkDeleteConfirmModal').classList.remove('show');
  syncModalBodyLock();
}

async function confirmBulkDelete() {
  if (selectedRowIndices.length === 0 || isBulkDeleting) return;

  const targets = selectedRowIndices
    .map((idx) => appointments[idx])
    .filter(Boolean);

  if (targets.length === 0) return;

  isBulkDeleting = true;
  const confirmBtn = document.getElementById('confirmBulkDeleteBtn');
  if (confirmBtn) confirmBtn.disabled = true;

  const promptView = document.getElementById('bulkDeletePromptView');
  const progressView = document.getElementById('bulkDeleteProgressView');
  if (promptView) promptView.classList.add('d-none');
  if (progressView) progressView.classList.remove('d-none');

  const count = targets.length;
  let completed = 0;
  setBulkDeleteProgress(15, `Deleting ${count} reservation${count === 1 ? '' : 's'}...`);

  try {
    await Promise.all(
      targets.map(async (appt) => {
        const patientId = appt.patientId ?? appt.patient_id ?? appt.id;
        if (!patientId) {
          throw new Error('Missing patient ID for selected reservation.');
        }
        const res = await deleteAppointment(patientId);
        if (!res || res.success === false) {
          throw new Error(res?.message || 'Failed to delete reservation.');
        }
        completed += 1;
        setBulkDeleteProgress(15 + (completed / count) * 65);
      })
    );

    setBulkDeleteProgress(90, 'Refreshing appointments...');
    await loadWorkspaceData('appointments');
    setBulkDeleteProgress(100, 'Deleted!');

    setTimeout(() => {
      isBulkDeleting = false;
      selectedRowIndices = [];
      document.getElementById('bulkDeleteConfirmModal').classList.remove('show');
      syncModalBodyLock();
      showAppointmentsBanner(`Deleted ${count} selected patient reservation${count === 1 ? '' : 's'}.`);
    }, 500);
  } catch (err) {
    console.error('confirmBulkDelete error:', err);
    isBulkDeleting = false;
    if (confirmBtn) confirmBtn.disabled = false;
    if (promptView) promptView.classList.remove('d-none');
    if (progressView) progressView.classList.add('d-none');
    showGlobalError(
      err?.message || 'Unable to delete reservation. Check your internet or server connection.'
    );
  }
}

function openPatientDetailsModal(originalIndex) {
  const app = appointments[originalIndex];
  if (!app) return;
  activeDetailIndex = originalIndex;

  document.getElementById('detailModalName').textContent = app.patientName;
  document.getElementById('detailModalPhone').textContent = app.patientPhone;
  document.getElementById('detailModalService').textContent = app.service;
  document.getElementById('detailModalDoctor').textContent = app.doctor;
  document.getElementById('detailModalDateTime').textContent = `${app.date} (${app.time})`;
  document.getElementById('detailModalNotes').textContent = app.notes || 'None';

  document.getElementById('rescheduleDateInput').value = app.date;
  document.getElementById('rescheduleSlotSelect').value = app.time;
  document.getElementById('nextSittingDateInput').value = getTodayStr();
  document.getElementById('nextSittingSlotSelect').value = '09:00 AM - 10:30 AM';

  const banner = document.getElementById('detailsSuccessBanner');
  banner.classList.add('d-none');
  banner.classList.remove('alert-danger');
  banner.classList.add('alert-success');

  setDetailsModalMode('reschedule');
  document.getElementById('patientDetailsModal').classList.add('show');
  syncModalBodyLock();
}

function closePatientDetailsModal() {
  document.getElementById('patientDetailsModal').classList.remove('show');
  syncModalBodyLock();
}

function setDetailsModalMode(mode) {
  detailsModalMode = mode;
  const isReschedule = mode === 'reschedule';

  document.getElementById('rescheduleFieldsGroup').classList.toggle('d-none', !isReschedule);
  document.getElementById('nextSittingFieldsGroup').classList.toggle('d-none', isReschedule);

  document.getElementById('modeRescheduleBtn').className = isReschedule
    ? 'patient-action-btn is-primary'
    : 'patient-action-btn is-secondary';

  document.getElementById('modeNextSittingBtn').className = !isReschedule
    ? 'patient-action-btn is-primary'
    : 'patient-action-btn is-secondary';

  document.getElementById('detailsSubmitBtn').textContent = isReschedule
    ? 'Save & Reschedule'
    : 'Confirm Next Sitting';

  const banner = document.getElementById('detailsSuccessBanner');
  banner.classList.add('d-none');
  banner.classList.remove('alert-danger');
  banner.classList.add('alert-success');
}

async function handleDetailsSubmit(event) {
  event.preventDefault();
  if (activeDetailIndex === null || !appointments[activeDetailIndex]) return;

  const banner = document.getElementById('detailsSuccessBanner');
  const current = appointments[activeDetailIndex];
  const submitBtn = document.getElementById('detailsSubmitBtn');

  banner.classList.add('d-none');
  banner.classList.remove('alert-danger');
  banner.classList.add('alert-success');
  if (submitBtn) submitBtn.disabled = true;

  try {
    if (detailsModalMode === 'reschedule') {
      const newDate = document.getElementById('rescheduleDateInput').value;
      const newSlot = document.getElementById('rescheduleSlotSelect').value;
      const patientId = current.patientId ?? current.patient_id ?? current.id;

      if (!patientId) {
        throw new Error('Patient ID is missing for this appointment.');
      }
      if (!newDate || !newSlot) {
        throw new Error('Please select a valid new date and slot.');
      }

      const res = await updateAppointment(patientId, { date: newDate, time: newSlot });
      if (!res || res.success === false) {
        throw new Error(res?.message || 'Failed to reschedule appointment.');
      }

      await loadWorkspaceData('appointments');

      document.getElementById('detailModalDateTime').textContent = `${newDate} (${newSlot})`;
      banner.textContent = 'Appointment successfully rescheduled!';
      banner.classList.remove('d-none');

      setTimeout(() => {
        closePatientDetailsModal();
      }, 1100);
    } else {
      const nextDate = document.getElementById('nextSittingDateInput').value || getTodayStr();
      const nextSlot = document.getElementById('nextSittingSlotSelect').value;
      const patientId = Number(current.patientId ?? current.patient_id ?? current.id);

      if (!patientId) {
        throw new Error('Patient ID is missing for booking next sitting.');
      }

      const matchingExistingCount = appointments.filter(
        (app) => Number(app.patientId ?? app.patient_id ?? app.id) === patientId
      ).length;
      const estimatedSittingNum = Math.max(2, matchingExistingCount + 1);
      const estimatedSittingLabel = `Sitting ${estimatedSittingNum}`;

      const followUpRecord = {
        sitting: estimatedSittingLabel,
        sittingNumber: estimatedSittingNum,
        patientId,
        patient_id: patientId,
        patientName: current.patientName,
        patientPhone: current.patientPhone,
        service: `${current.service} (${estimatedSittingLabel})`,
        doctor: current.doctor,
        date: nextDate,
        time: nextSlot,
        notes: `${estimatedSittingLabel} follow-up appointment`
      };

      const res = await bookNextSitting(followUpRecord);
      if (!res || res.success === false) {
        throw new Error(res?.message || 'Failed to book next sitting.');
      }

      const confirmedSittingLabel = res.sitting || estimatedSittingLabel;
      await loadWorkspaceData('appointments');

      banner.textContent = `${confirmedSittingLabel} appointment successfully booked!`;
      banner.classList.remove('d-none');

      setTimeout(() => {
        closePatientDetailsModal();
      }, 1100);
    }
  } catch (err) {
    console.error('handleDetailsSubmit error:', err);
    const msg = err?.message || 'Unable to save appointment changes.';
    banner.classList.remove('alert-success');
    banner.classList.add('alert-danger');
    banner.textContent = msg;
    banner.classList.remove('d-none');
    showGlobalError(msg);
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
}

async function generateBillFromSelectedPatient() {
  if (activeDetailIndex === null) return;
  const snapshot = appointments[activeDetailIndex];
  closePatientDetailsModal();
  await switchWorkspaceTab('billing');
  openCreateInvoiceModal(snapshot, { showOpeningLoader: true });
}

function setNewApptModalView(viewName) {
  document.getElementById('newApptFormView').classList.toggle('d-none', viewName !== 'form');
  document.getElementById('newApptLoadingView').classList.toggle('d-none', viewName !== 'loading');
  document.getElementById('newApptErrorView').classList.toggle('d-none', viewName !== 'error');
  document.getElementById('newApptSuccessView').classList.toggle('d-none', viewName !== 'success');
}

function returnToNewApptForm() {
  setNewApptModalView('form');
}

function validateNewApptTenDigitPhone(input) {
  const digitsOnly = input.value.replace(/\D/g, '').slice(0, 10);
  if (input.value !== digitsOnly) {
    input.value = digitsOnly;
  }

  const inlineErr = document.getElementById('newApptPhoneInlineError');
  const isValid = digitsOnly.length === 10;

  if (!isValid) {
    input.classList.add('is-invalid');
    inlineErr.classList.remove('d-none');
  } else {
    input.classList.remove('is-invalid');
    inlineErr.classList.add('d-none');
  }

  return isValid;
}

function openNewAppointmentModal() {
  if (newApptTimer) {
    clearTimeout(newApptTimer);
    newApptTimer = null;
  }

  document.getElementById('newAppointmentForm').reset();
  document.getElementById('newApptDate').value = getTodayStr();
  document.getElementById('newApptName').classList.remove('is-invalid');
  document.getElementById('newApptPhone').classList.remove('is-invalid');
  document.getElementById('newApptDate').classList.remove('is-invalid');
  document.getElementById('newApptPhoneInlineError').classList.add('d-none');
  clearNewApptInlineError();

  const saveBtn = document.getElementById('saveNewApptBtn');
  if (saveBtn) saveBtn.disabled = false;

  setNewApptModalView('form');
  document.getElementById('newAppointmentModal').classList.add('show');
  syncModalBodyLock();
}

function closeNewAppointmentModal() {
  if (newApptTimer) {
    clearTimeout(newApptTimer);
    newApptTimer = null;
  }
  const saveBtn = document.getElementById('saveNewApptBtn');
  if (saveBtn) saveBtn.disabled = false;
  document.getElementById('newAppointmentModal').classList.remove('show');
  syncModalBodyLock();
}

function showNewApptInlineError(message) {
  const inlineBanner = document.getElementById('newApptInlineErrorBanner');
  if (inlineBanner) {
    inlineBanner.textContent = message;
    inlineBanner.classList.remove('d-none');
  }
  const errorBar = document.getElementById('newApptErrorBar');
  if (errorBar) {
    errorBar.textContent = message;
  }
}

function clearNewApptInlineError() {
  const inlineBanner = document.getElementById('newApptInlineErrorBanner');
  if (inlineBanner) {
    inlineBanner.textContent = '';
    inlineBanner.classList.add('d-none');
  }
}

function handleNewAppointmentSubmit(event) {
  event.preventDefault();
  if (newApptTimer) return;

  const nameInput = document.getElementById('newApptName');
  const phoneInput = document.getElementById('newApptPhone');
  const dateInput = document.getElementById('newApptDate');
  const saveBtn = document.getElementById('saveNewApptBtn');

  const name = nameInput.value.trim();
  const phone = phoneInput.value.trim();
  const service = document.getElementById('newApptService').value;
  const doctor = document.getElementById('newApptDoctor').value;
  const date = dateInput.value;
  const time = document.getElementById('newApptSlot').value;
  const notes = document.getElementById('newApptNotes').value.trim();

  clearNewApptInlineError();

  if (!name) {
    nameInput.classList.add('is-invalid');
    showNewApptInlineError('Please enter patient full name.');
    nameInput.focus();
    return;
  }
  nameInput.classList.remove('is-invalid');

  if (!validateNewApptTenDigitPhone(phoneInput)) {
    showNewApptInlineError('number must be 10 digits');
    phoneInput.focus();
    return;
  }

  if (!date) {
    dateInput.classList.add('is-invalid');
    showNewApptInlineError('Please select an appointment date.');
    dateInput.focus();
    return;
  }
  dateInput.classList.remove('is-invalid');

  const clash = appointments.some(
    (item) => item.date === date && item.time === time
  );
  if (clash) {
    const clashMsg = `Time Slot Unavailable: An appointment is already booked on ${date} for ${time}.`;
    showNewApptInlineError(clashMsg);
    setNewApptModalView('error');
    return;
  }

  if (saveBtn) saveBtn.disabled = true;
  setNewApptModalView('loading');

  newApptTimer = setTimeout(async () => {
    newApptTimer = null;

    const payload = {
      patientName: name,
      patientPhone: phone,
      service,
      doctor,
      date,
      time,
      notes: notes || 'New walk-in / online booking'
    };

    try {
      const result = await createAppointment(payload);

      if (!result || result.success === false || result.ok === false) {
        throw new Error(result?.message || result?.error || 'Failed to book appointment.');
      }

      await loadWorkspaceData('appointments');

      document.getElementById('newApptSummaryBox').innerHTML = `
        <div class="row g-2">
          <div class="col-6">
            <span class="text-bodygray d-block">Patient</span>
            <strong class="text-charcoal">${escapeHtml(payload.patientName)}</strong>
          </div>
          <div class="col-6">
            <span class="text-bodygray d-block">Phone</span>
            <strong class="text-charcoal font-monospace">${escapeHtml(payload.patientPhone)}</strong>
          </div>
          <div class="col-6">
            <span class="text-bodygray d-block">Service</span>
            <strong class="text-lavender">${escapeHtml(payload.service)}</strong>
          </div>
          <div class="col-6">
            <span class="text-bodygray d-block">Doctor</span>
            <strong class="text-charcoal">${escapeHtml(payload.doctor)}</strong>
          </div>
          <div class="col-6">
            <span class="text-bodygray d-block">Date</span>
            <strong class="text-charcoal">${escapeHtml(payload.date)}</strong>
          </div>
          <div class="col-6">
            <span class="text-bodygray d-block">Time Slot</span>
            <strong class="text-charcoal">${escapeHtml(payload.time)}</strong>
          </div>
        </div>
      `;

      setNewApptModalView('success');
    } catch (err) {
      console.error('handleNewAppointmentSubmit error:', err);
      const errorMessage =
        err?.message || 'Unable to book appointment right now. Please try again.';
      showNewApptInlineError(errorMessage);
      setNewApptModalView('error');
      showGlobalError(errorMessage);
    } finally {
      if (saveBtn) saveBtn.disabled = false;
    }
  }, 850);
}

function computeInvoiceAmounts(inv) {
  const subtotal = (inv.items || []).reduce(
    (sum, item) => sum + Number(item.qty || 0) * Number(item.unitPrice || 0),
    0
  );
  const hasCustomTotal =
    inv.customTotal !== undefined &&
    inv.customTotal !== null &&
    inv.customTotal !== '' &&
    !Number.isNaN(Number(inv.customTotal));
  const totalAmount = hasCustomTotal ? Math.max(0, Number(inv.customTotal)) : subtotal;
  const totalPayable = totalAmount;

  const hasPayingNow =
    inv.payingNow !== undefined &&
    inv.payingNow !== null &&
    inv.payingNow !== '' &&
    !Number.isNaN(Number(inv.payingNow));

  const paidAmount = hasPayingNow
    ? Math.max(0, Number(inv.payingNow))
    : inv.status === 'Paid'
      ? totalPayable
      : 0;

  const patientBalance = Math.max(0, totalPayable - paidAmount);

  return { subtotal, totalAmount, totalPayable, paidAmount, patientBalance };
}

function handlePayingNowInput(val) {
  const trimmed = String(val ?? '').trim();
  isManualPayingNowOverride = trimmed !== '';
  refreshInvoiceSummaryStrip();
}

function handleManualTotalAmountInput(val) {
  const trimmed = String(val ?? '').trim();
  isManualTotalOverride = trimmed !== '';
  refreshInvoiceSummaryStrip();
}

function handleInvoiceStatusChange() {
  isManualStatusOverride = true;
}

function setCreateInvoiceModalView(viewName, titleText, subtitleText) {
  const formView = document.getElementById('createInvoiceFormView');
  const loadingView = document.getElementById('createInvoiceLoadingView');
  const titleEl = document.getElementById('createInvoiceLoadingTitle');
  const subtitleEl = document.getElementById('createInvoiceLoadingSubtitle');

  if (titleEl && titleText) titleEl.textContent = titleText;
  if (subtitleEl && subtitleText) subtitleEl.textContent = subtitleText;

  if (formView) formView.classList.toggle('d-none', viewName !== 'form');
  if (loadingView) loadingView.classList.toggle('d-none', viewName !== 'loading');
}

function toggleTotalRevenueView() {
  showTotalRevenueMode = !showTotalRevenueMode;
  syncRevenuePanelsVisibility();
}

function syncRevenuePanelsVisibility() {
  const dailyPanel = document.getElementById('dailySalesLookupSection');
  const totalPanel = document.getElementById('totalRevenueBreakdownSection');
  const toggleBtn = document.getElementById('totalRevenueToggleBtn');

  dailyPanel.classList.toggle('d-none', showTotalRevenueMode);
  totalPanel.classList.toggle('d-none', !showTotalRevenueMode);
  toggleBtn.classList.toggle('is-active', showTotalRevenueMode);
}

function updateDailySalesSummary() {
  const dateInput = document.getElementById('salesLookupDate');
  if (!dateInput) return;

  if (!dateInput.value) {
    dateInput.value = getTodayStr();
  }
  const chosenDate = String(dateInput.value).slice(0, 10);

  const dayInvoices = invoices.filter(
    (inv) => String(inv.date || '').slice(0, 10) === chosenDate
  );

  let totalDaySales = 0;
  let dayCollected = 0;
  let dayPending = 0;

  dayInvoices.forEach((inv) => {
    const t = computeInvoiceAmounts(inv);
    totalDaySales += t.totalPayable;
    dayCollected += t.paidAmount;
    dayPending += t.patientBalance;
  });

  document.getElementById('dailyTotalSalesValue').textContent = formatCurrency(totalDaySales);
  document.getElementById('dailyCollectedSalesValue').textContent = formatCurrency(dayCollected);
  document.getElementById('dailyPendingAndCountValue').textContent =
    `${formatCurrency(dayPending)} (${dayInvoices.length})`;
}

function renderBillingDashboard() {
  syncRevenuePanelsVisibility();
  updateDailySalesSummary();

  let currentRevenue = 0;
  let collected = 0;
  let pending = 0;

  invoices.forEach((inv) => {
    const t = computeInvoiceAmounts(inv);
    currentRevenue += t.totalPayable;
    collected += t.paidAmount;
    pending += t.patientBalance;
  });

  document.getElementById('kpiCurrentRevenue').textContent = formatCurrency(currentRevenue);
  document.getElementById('kpiCollectedRevenue').textContent = formatCurrency(collected);
  document.getElementById('kpiPendingBalance').textContent = formatCurrency(pending);
  document.getElementById('kpiTotalInvoices').textContent = String(invoices.length);

  renderInvoicesTable();
}

function selectBillingStatusFilter(status) {
  billingStatusFilter = status;
  const buttons = document.querySelectorAll('#billingFilterTabs [data-billing-status]');
  buttons.forEach((btn) => {
    btn.className =
      btn.getAttribute('data-billing-status') === status
        ? 'btn btn-lavender btn-lavender-sm px-3 py-2'
        : 'btn btn-soft-outline py-2 px-3';
  });
  renderInvoicesTable();
}

function renderInvoicesTable() {
  const searchEl = document.getElementById('billingSearchInput');
  const q = searchEl ? searchEl.value.trim().toLowerCase() : '';

  const filtered = (invoices || []).filter((inv) => {
    const invStatus = String(inv.status || '').trim().toLowerCase();
    const filterStatus = String(billingStatusFilter || 'ALL').trim().toLowerCase();
    const matchesStatus = filterStatus === 'all' || invStatus === filterStatus;

    const matchesQuery =
      !q ||
      String(inv.invoiceId || '').toLowerCase().includes(q) ||
      String(inv.patientName || '').toLowerCase().includes(q) ||
      String(inv.patientPhone || '').toLowerCase().includes(q) ||
      String(inv.doctor || '').toLowerCase().includes(q);

    return matchesStatus && matchesQuery;
  });

  const tbody = document.getElementById('invoicesTableBody');
  if (!tbody) return;

  if (filtered.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="8" class="text-center py-5 text-bodygray">
          No invoices match your filter criteria.
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = filtered
    .map((inv) => {
      const t = computeInvoiceAmounts(inv);
      const statusText = inv.status || 'Pending';
      const badgeClass =
        statusText.toLowerCase() === 'paid' ? 'status-badge-paid' : 'status-badge-pending';

      return `
        <tr onclick="openEditInvoiceModal('${escapeHtml(inv.invoiceId)}')" style="cursor: pointer;">
          <td class="font-monospace fw-semibold text-charcoal">
            ${escapeHtml(inv.invoiceId)}
            <div class="small text-bodygray fw-normal">${escapeHtml(inv.date)}</div>
          </td>
          <td>
            <div class="fw-semibold text-charcoal">${escapeHtml(inv.patientName)}</div>
            <div class="small font-monospace text-bodygray">${escapeHtml(inv.patientPhone)}</div>
          </td>
          <td class="text-charcoal">${escapeHtml(inv.doctor)}</td>
          <td class="text-bodygray">${formatCurrency(t.totalAmount)}</td>
          <td class="fw-bold text-charcoal">${formatCurrency(t.totalPayable)}</td>
          <td>
            <div class="fw-semibold text-success">${formatCurrency(t.paidAmount)}</div>
            ${
              t.patientBalance > 0
                ? `<div class="small text-bodygray" style="font-size: 0.72rem;">Due: ${formatCurrency(t.patientBalance)}</div>`
                : ''
            }
          </td>
          <td>
            <span class="badge rounded-pill px-3 py-1 fw-semibold ${badgeClass}" style="font-size: 0.72rem;">
              ${escapeHtml(statusText)}
            </span>
          </td>
          <td class="text-end" onclick="event.stopPropagation();">
            <div class="d-inline-flex gap-2">
              <button
                type="button"
                onclick="openReceiptModal('${escapeHtml(inv.invoiceId)}')"
                class="btn btn-soft-outline py-1 px-3"
                style="font-size: 0.68rem;"
              >
                Receipt
              </button>
              <button
                type="button"
                onclick="toggleInvoicePaidStatus('${escapeHtml(inv.invoiceId)}')"
                class="btn btn-lavender py-1 px-3"
                style="font-size: 0.68rem;"
              >
                ${statusText.toLowerCase() === 'paid' ? 'Mark Unpaid' : 'Mark Paid'}
              </button>
            </div>
          </td>
        </tr>
      `;
    })
    .join('');
}

async function toggleInvoicePaidStatus(invoiceId) {
  const target = invoices.find((inv) => inv.invoiceId === invoiceId);
  if (!target) return;
  const nextStatus = target.status === 'Paid' ? 'Pending' : 'Paid';

  try {
    const key = target.id ?? invoiceId;
    const apiRes = await updateInvoiceStatus(key, nextStatus);
    if (!apiRes || apiRes.success === false) {
      throw new Error(apiRes?.message || 'Failed to update invoice status.');
    }
    await fetchAndRenderInvoices();
  } catch (err) {
    console.error('toggleInvoicePaidStatus error:', err);
    showGlobalError(
      err?.message || 'Unable to update payment status. Check your internet or server connection.'
    );
  }
}

function openCreateInvoiceModal(prefillApp = null, options = {}) {
  if (isIssuingInvoice) return;

  const { showOpeningLoader = false } = options;

  currentBillingPatientId = resolveBillingPatientId(prefillApp, null);
  const selectedDate = prefillApp
    ? prefillApp.date
    : document.getElementById('salesLookupDate').value || getTodayStr();

  isManualTotalOverride = false;
  isManualPayingNowOverride = false;
  isManualStatusOverride = false;

  document.getElementById('invPatientName').value = prefillApp ? prefillApp.patientName : '';
  document.getElementById('invPatientPhone').value = prefillApp ? prefillApp.patientPhone : '';
  document.getElementById('invDoctor').value =
    prefillApp && prefillApp.doctor !== 'Any Available Expert' ? prefillApp.doctor : 'Dr Ralph';
  document.getElementById('invDate').value = selectedDate;
  document.getElementById('invPaymentMethod').value = 'UPI / Card';
  document.getElementById('invStatus').value = 'Paid';

  draftInvoiceItems = [
    { code: 'D011', description: 'Comprehensive Oral Examination', qty: 1, unitPrice: 500.0 }
  ];

  renderInvoiceLineItems();
  refreshInvoiceSummaryStrip();

  if (showOpeningLoader) {
    setCreateInvoiceModalView(
      'loading',
      'Preparing Patient Invoice...',
      'Loading patient details and billing items.'
    );
    document.getElementById('createInvoiceModal').classList.add('show');
    syncModalBodyLock();

    setTimeout(() => {
      if (document.getElementById('createInvoiceModal')?.classList.contains('show')) {
        setCreateInvoiceModalView('form');
      }
    }, 650);
  } else {
    setCreateInvoiceModalView('form');
    document.getElementById('createInvoiceModal').classList.add('show');
    syncModalBodyLock();
  }
}

function closeCreateInvoiceModal() {
  if (isIssuingInvoice) return;
  setCreateInvoiceModalView('form');
  document.getElementById('createInvoiceModal').classList.remove('show');
  syncModalBodyLock();
}

function addDraftInvoiceItem() {
  const usedCodes = new Set(draftInvoiceItems.map((it) => it.code));
  const nextPreset = BILLING_CATALOG.find((c) => !usedCodes.has(c.code)) || BILLING_CATALOG[0];

  draftInvoiceItems.push({
    code: nextPreset.code,
    description: nextPreset.name,
    qty: 1,
    unitPrice: nextPreset.fee
  });

  renderInvoiceLineItems();
  refreshInvoiceSummaryStrip();
}

function removeDraftInvoiceItem(idx) {
  if (draftInvoiceItems.length <= 1) return;
  draftInvoiceItems.splice(idx, 1);
  renderInvoiceLineItems();
  refreshInvoiceSummaryStrip();
}

function renderInvoiceLineItems() {
  const container = document.getElementById('invoiceLineItemsList');
  const canRemove = draftInvoiceItems.length > 1;

  container.innerHTML = draftInvoiceItems
    .map(
      (item, idx) => `
        <div class="inv-procedure-row">
          <div class="row g-2 align-items-center">
            <div class="col-12 ${canRemove ? 'col-md-6' : 'col-md-7'}">
              <div class="inv-float-group">
                <select onchange="handleDraftItemPreset(${idx}, this.value)" class="form-select inv-float-control">
                  ${BILLING_CATALOG.map(
                    (cat) =>
                      `<option value="${cat.code}" ${cat.code === item.code ? 'selected' : ''}>#${cat.code} — ${cat.name}</option>`
                  ).join('')}
                </select>
                <label class="inv-float-label">Procedure ${draftInvoiceItems.length > 1 ? `#${idx + 1}` : ''}</label>
              </div>
            </div>

            <div class="col-5 col-md-2">
              <div class="inv-float-group">
                <input
                  type="number"
                  min="1"
                  required
                  value="${item.qty}"
                  placeholder=" "
                  oninput="handleDraftItemQty(${idx}, this.value)"
                  class="inv-float-control text-center"
                />
                <label class="inv-float-label">Qty</label>
              </div>
            </div>

            <div class="${canRemove ? 'col-5 col-md-3' : 'col-7 col-md-3'}">
              <div class="inv-float-group">
                <input
                  type="number"
                  min="0"
                  step="1"
                  value="${item.unitPrice}"
                  placeholder=" "
                  oninput="handleDraftItemPrice(${idx}, this.value)"
                  class="inv-float-control"
                />
                <label class="inv-float-label">Fee (&#8377;)</label>
              </div>
            </div>

            ${
              canRemove
                ? `
                  <div class="col-2 col-md-1 text-end">
                    <button
                      type="button"
                      onclick="removeDraftInvoiceItem(${idx})"
                      title="Delete procedure"
                      aria-label="Delete procedure"
                      class="btn-remove-procedure"
                    >
                      <svg width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                        <path
                          stroke-linecap="round"
                          stroke-linejoin="round"
                          d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0"
                        />
                      </svg>
                    </button>
                  </div>
                `
                : ''
            }
          </div>
        </div>
      `
    )
    .join('');
}

function handleDraftItemPreset(idx, code) {
  const found = BILLING_CATALOG.find((c) => c.code === code);
  if (found && draftInvoiceItems[idx]) {
    draftInvoiceItems[idx] = {
      ...draftInvoiceItems[idx],
      code: found.code,
      description: found.name,
      unitPrice: found.fee
    };
    renderInvoiceLineItems();
    refreshInvoiceSummaryStrip();
  }
}

function handleDraftItemQty(idx, val) {
  if (draftInvoiceItems[idx]) {
    draftInvoiceItems[idx].qty = Math.max(1, Number(val) || 1);
    refreshInvoiceSummaryStrip();
  }
}

function handleDraftItemPrice(idx, val) {
  if (draftInvoiceItems[idx]) {
    draftInvoiceItems[idx].unitPrice = Math.max(0, Number(val) || 0);
    refreshInvoiceSummaryStrip();
  }
}

function refreshInvoiceSummaryStrip() {
  const totalInput = document.getElementById('invTotalAmount');
  const payingNowInput = document.getElementById('invPayingNow');
  const statusSelect = document.getElementById('invStatus');

  const computedSubtotal = (draftInvoiceItems || []).reduce(
    (sum, item) => sum + Number(item.qty || 0) * Number(item.unitPrice || 0),
    0
  );

  if (totalInput && !isManualTotalOverride) {
    totalInput.value = String(computedSubtotal);
  }

  const manualTotalVal =
    isManualTotalOverride && totalInput && totalInput.value.trim() !== ''
      ? Math.max(0, Number(totalInput.value) || 0)
      : computedSubtotal;

  const netPayable = manualTotalVal;

  if (payingNowInput && !isManualPayingNowOverride) {
    payingNowInput.value = String(netPayable);
  }

  const manualPayingNow =
    isManualPayingNowOverride && payingNowInput && payingNowInput.value.trim() !== ''
      ? Math.max(0, Number(payingNowInput.value) || 0)
      : netPayable;

  if (statusSelect) {
    if (manualPayingNow < netPayable) {
      statusSelect.value = 'Pending';
      isManualStatusOverride = false;
    } else if (!isManualStatusOverride) {
      statusSelect.value = 'Paid';
    }
  }

  const previewObj = {
    items: draftInvoiceItems,
    customTotal: manualTotalVal,
    payingNow: manualPayingNow,
    status: statusSelect ? statusSelect.value : 'Paid'
  };
  const t = computeInvoiceAmounts(previewObj);

  const headingStyle =
    'font-size: 0.66rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em;';

  document.getElementById('invoiceSummaryStrip').innerHTML = `
    <div class="row g-3 align-items-end w-100 m-0">
      <div class="col-6 col-sm-3 ps-0">
        <span class="small text-bodygray d-block" style="${headingStyle}">Procedure Fee</span>
        <span class="fs-6 fw-bold text-charcoal">${formatCurrency(t.subtotal)}</span>
      </div>

      <div class="col-6 col-sm-3">
        <span class="small text-bodygray d-block" style="${headingStyle}">Total Amount</span>
        <span class="fs-6 fw-bold text-charcoal">${formatCurrency(t.totalAmount)}</span>
      </div>

      <div class="col-6 col-sm-3">
        <span class="small text-bodygray d-block" style="${headingStyle}">Paying Now</span>
        <span class="fs-6 fw-bold text-success">${formatCurrency(t.paidAmount)}</span>
      </div>

      <div class="col-6 col-sm-3 pe-0 text-end">
        <span class="small text-bodygray d-block" style="${headingStyle}">Balance / Payable</span>
        <span class="fs-5 fw-bold text-lavender-deep">${formatCurrency(t.patientBalance)}</span>
      </div>
    </div>
  `;
}

async function handleCreateInvoiceSubmit(event) {
  event.preventDefault();
  if (isIssuingInvoice) return;

  const nextNum = 1041 + invoices.length;
  const invDate = document.getElementById('invDate').value || getTodayStr();
  const totalInput = document.getElementById('invTotalAmount');
  const payingNowInput = document.getElementById('invPayingNow');
  const statusSelect = document.getElementById('invStatus');
  const patientName = document.getElementById('invPatientName').value.trim();
  const patientPhone = document.getElementById('invPatientPhone').value.trim();

  if (!currentBillingPatientId) {
    currentBillingPatientId = resolveBillingPatientId(
      activeDetailIndex !== null ? appointments[activeDetailIndex] : null,
      { patientPhone, patientName }
    );
  }

  const computedSubtotal = draftInvoiceItems.reduce(
    (sum, it) => sum + Number(it.qty || 0) * Number(it.unitPrice || 0),
    0
  );
  const enteredTotal =
    totalInput && totalInput.value.trim() !== ''
      ? Math.max(0, Number(totalInput.value) || 0)
      : computedSubtotal;
  const netPayable = enteredTotal;

  const enteredPayingNow =
    payingNowInput && payingNowInput.value.trim() !== ''
      ? Math.max(0, Number(payingNowInput.value) || 0)
      : netPayable;

  const finalStatus =
    enteredPayingNow < netPayable
      ? 'Pending'
      : statusSelect?.value || 'Paid';

  const created = {
    invoiceId: `INV-2026-${nextNum}`,
    patientId: currentBillingPatientId,
    patient_id: currentBillingPatientId,
    patientName,
    patientPhone,
    doctor: document.getElementById('invDoctor').value,
    date: invDate,
    paymentMethod: document.getElementById('invPaymentMethod').value,
    status: finalStatus,
    subtotal: computedSubtotal,
    customTotal: enteredTotal,
    totalAmount: enteredTotal,
    payingNow: enteredPayingNow,
    paidAmount: enteredPayingNow,
    discount: 0,
    items: draftInvoiceItems.map((it) => ({ ...it }))
  };

  lastEditedInvoiceSnapshot = {
    ...created,
    items: created.items.map((it) => ({ ...it }))
  };

  isIssuingInvoice = true;
  const loaderStart = Date.now();
  setCreateInvoiceModalView(
    'loading',
    'Issuing Invoice & Saving to Database...',
    'Recording billing details and preparing printable receipt.'
  );

  try {
    const apiRes = await createInvoice(created);
    if (!apiRes || apiRes.success === false) {
      throw new Error(apiRes?.message || 'Failed to save invoice.');
    }

    const savedId =
      apiRes?.invoiceId ??
      apiRes?.invoice_id ??
      apiRes?.invoice_number ??
      apiRes?.data?.invoiceId ??
      apiRes?.data?.invoice_id ??
      created.invoiceId;
    created.invoiceId = savedId;
    lastEditedInvoiceSnapshot.invoiceId = savedId;

    await fetchAndRenderInvoices();
    await waitMinimumLoader(loaderStart);
  } catch (err) {
    console.error('handleCreateInvoiceSubmit error:', err);
    await waitMinimumLoader(loaderStart);
    isIssuingInvoice = false;
    setCreateInvoiceModalView('form');
    showGlobalError(
      err?.message || 'Unable to save invoice. Check your internet or server connection.'
    );
    return;
  } finally {
    isIssuingInvoice = false;
    setCreateInvoiceModalView('form');
  }

  document.getElementById('salesLookupDate').value = invDate;
  document.getElementById('createInvoiceModal').classList.remove('show');
  syncModalBodyLock();

  const matchedInList = invoices.find(
    (item) => String(item.invoiceId).trim() === String(created.invoiceId).trim()
  );
  openReceiptModal(matchedInList ? matchedInList.invoiceId : created);

  const banner = document.getElementById('invoiceBannerBox');
  if (banner) {
    banner.textContent = `Invoice ${created.invoiceId} generated for ${created.patientName}.`;
    banner.classList.remove('d-none');
    setTimeout(() => banner.classList.add('d-none'), 4500);
  }
}

/* =========================================================
   DEDICATED EDIT INVOICE MODAL FUNCTIONS
========================================================= */
function setEditInvoiceModalView(viewName) {
  const formView = document.getElementById('editInvoiceFormView');
  const loadingView = document.getElementById('editInvoiceLoadingView');
  if (formView) formView.classList.toggle('d-none', viewName !== 'form');
  if (loadingView) loadingView.classList.toggle('d-none', viewName !== 'loading');
}

function openEditInvoiceModal(invoiceId) {
  if (isUpdatingInvoice) return;
  const targetId = String(invoiceId || '').trim().toLowerCase();
  const inv = invoices.find(
    (item) =>
      String(item.invoiceId || '').trim().toLowerCase() === targetId ||
      String(item.id || '').trim().toLowerCase() === targetId
  );

  if (!inv) {
    console.warn('openEditInvoiceModal: invoice not found for:', invoiceId);
    return;
  }

  document.getElementById('editInvBillId').value = inv.id ?? '';
  document.getElementById('editInvPatientId').value = inv.patientId ?? inv.patient_id ?? '';
  document.getElementById('editInvBadgeId').textContent = inv.invoiceId;
  document.getElementById('editInvPatientName').value = inv.patientName || '';
  document.getElementById('editInvPatientPhone').value = inv.patientPhone || '';
  document.getElementById('editInvDoctor').value = inv.doctor || 'Dr Ralph';
  document.getElementById('editInvDate').value = inv.date || getTodayStr();
  document.getElementById('editInvPaymentMethod').value = inv.paymentMethod || 'UPI / Card';
  document.getElementById('editInvStatus').value = inv.status || 'Paid';

  editDraftInvoiceItems =
    Array.isArray(inv.items) && inv.items.length > 0
      ? inv.items.map((it) => ({
          code: it.code || 'D011',
          description: it.description || 'Comprehensive Oral Examination',
          qty: Math.max(1, Number(it.qty) || 1),
          unitPrice: Math.max(0, Number(it.unitPrice) || 0)
        }))
      : [{ code: 'D011', description: 'Comprehensive Oral Examination', qty: 1, unitPrice: 500.0 }];

  const subtotal = editDraftInvoiceItems.reduce(
    (sum, it) => sum + Number(it.qty || 0) * Number(it.unitPrice || 0),
    0
  );
  const customTotalVal =
    inv.customTotal !== undefined && inv.customTotal !== null && inv.customTotal !== ''
      ? Number(inv.customTotal)
      : subtotal;

  const totalInput = document.getElementById('editInvTotalAmount');
  totalInput.value = String(customTotalVal);
  isEditManualTotalOverride = customTotalVal !== subtotal;

  const netPayable = customTotalVal;
  const payingNowVal =
    inv.payingNow !== undefined && inv.payingNow !== null && inv.payingNow !== ''
      ? Number(inv.payingNow)
      : inv.status === 'Paid'
        ? netPayable
        : 0;

  const payingNowInput = document.getElementById('editInvPayingNow');
  payingNowInput.value = String(payingNowVal);
  isEditManualPayingNowOverride = payingNowVal !== netPayable;
  isEditManualStatusOverride = false;

  setEditInvoiceModalView('form');
  renderEditInvoiceLineItems();
  refreshEditInvoiceSummaryStrip();
  document.getElementById('editInvoiceModal').classList.add('show');
  syncModalBodyLock();
}

function closeEditInvoiceModal() {
  if (isUpdatingInvoice) return;
  setEditInvoiceModalView('form');
  document.getElementById('editInvoiceModal').classList.remove('show');
  syncModalBodyLock();
}

function openInvoiceSavedPopupModal(
  title = 'Updated successfully',
  message = 'Invoice details have been saved to the database.'
) {
  const titleEl = document.getElementById('invoiceSavedPopupTitle');
  const msgEl = document.getElementById('invoiceSavedPopupMessage');
  if (titleEl) titleEl.textContent = title;
  if (msgEl) msgEl.textContent = message;

  const popup = document.getElementById('invoiceSavedPopupModal');
  if (popup) {
    popup.classList.add('show');
    syncModalBodyLock();
  }
}

function closeInvoiceSavedPopupModal() {
  const popup = document.getElementById('invoiceSavedPopupModal');
  if (popup) {
    popup.classList.remove('show');
    syncModalBodyLock();
  }
}

function addEditInvoiceItem() {
  const usedCodes = new Set(editDraftInvoiceItems.map((it) => it.code));
  const nextPreset = BILLING_CATALOG.find((c) => !usedCodes.has(c.code)) || BILLING_CATALOG[0];

  editDraftInvoiceItems.push({
    code: nextPreset.code,
    description: nextPreset.name,
    qty: 1,
    unitPrice: nextPreset.fee
  });

  renderEditInvoiceLineItems();
  refreshEditInvoiceSummaryStrip();
}

function removeEditInvoiceItem(idx) {
  if (editDraftInvoiceItems.length <= 1) return;
  editDraftInvoiceItems.splice(idx, 1);
  renderEditInvoiceLineItems();
  refreshEditInvoiceSummaryStrip();
}

function renderEditInvoiceLineItems() {
  const container = document.getElementById('editInvoiceLineItemsList');
  const canRemove = editDraftInvoiceItems.length > 1;

  container.innerHTML = editDraftInvoiceItems
    .map(
      (item, idx) => `
        <div class="inv-procedure-row">
          <div class="row g-2 align-items-center">
            <div class="col-12 ${canRemove ? 'col-md-6' : 'col-md-7'}">
              <div class="inv-float-group">
                <select onchange="handleEditItemPreset(${idx}, this.value)" class="form-select inv-float-control">
                  ${BILLING_CATALOG.map(
                    (cat) =>
                      `<option value="${cat.code}" ${cat.code === item.code ? 'selected' : ''}>#${cat.code} — ${cat.name}</option>`
                  ).join('')}
                </select>
                <label class="inv-float-label">Procedure ${editDraftInvoiceItems.length > 1 ? `#${idx + 1}` : ''}</label>
              </div>
            </div>

            <div class="col-5 col-md-2">
              <div class="inv-float-group">
                <input
                  type="number"
                  min="1"
                  required
                  value="${item.qty}"
                  placeholder=" "
                  oninput="handleEditItemQty(${idx}, this.value)"
                  class="inv-float-control text-center"
                />
                <label class="inv-float-label">Qty</label>
              </div>
            </div>

            <div class="${canRemove ? 'col-5 col-md-3' : 'col-7 col-md-3'}">
              <div class="inv-float-group">
                <input
                  type="number"
                  min="0"
                  step="1"
                  value="${item.unitPrice}"
                  placeholder=" "
                  oninput="handleEditItemPrice(${idx}, this.value)"
                  class="inv-float-control"
                />
                <label class="inv-float-label">Fee (&#8377;)</label>
              </div>
            </div>

            ${
              canRemove
                ? `
                  <div class="col-2 col-md-1 text-end">
                    <button
                      type="button"
                      onclick="removeEditInvoiceItem(${idx})"
                      title="Delete procedure"
                      aria-label="Delete procedure"
                      class="btn-remove-procedure"
                    >
                      <svg width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                        <path
                          stroke-linecap="round"
                          stroke-linejoin="round"
                          d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0"
                        />
                      </svg>
                    </button>
                  </div>
                `
                : ''
            }
          </div>
        </div>
      `
    )
    .join('');
}

function handleEditItemPreset(idx, code) {
  const found = BILLING_CATALOG.find((c) => c.code === code);
  if (found && editDraftInvoiceItems[idx]) {
    editDraftInvoiceItems[idx] = {
      ...editDraftInvoiceItems[idx],
      code: found.code,
      description: found.name,
      unitPrice: found.fee
    };
    renderEditInvoiceLineItems();
    refreshEditInvoiceSummaryStrip();
  }
}

function handleEditItemQty(idx, val) {
  if (editDraftInvoiceItems[idx]) {
    editDraftInvoiceItems[idx].qty = Math.max(1, Number(val) || 1);
    refreshEditInvoiceSummaryStrip();
  }
}

function handleEditItemPrice(idx, val) {
  if (editDraftInvoiceItems[idx]) {
    editDraftInvoiceItems[idx].unitPrice = Math.max(0, Number(val) || 0);
    refreshEditInvoiceSummaryStrip();
  }
}

function handleEditPayingNowInput(val) {
  isEditManualPayingNowOverride = String(val ?? '').trim() !== '';
  refreshEditInvoiceSummaryStrip();
}

function handleEditTotalAmountInput(val) {
  isEditManualTotalOverride = String(val ?? '').trim() !== '';
  refreshEditInvoiceSummaryStrip();
}

function handleEditStatusChange() {
  isEditManualStatusOverride = true;
}

function refreshEditInvoiceSummaryStrip() {
  const totalInput = document.getElementById('editInvTotalAmount');
  const payingNowInput = document.getElementById('editInvPayingNow');
  const statusSelect = document.getElementById('editInvStatus');

  const computedSubtotal = (editDraftInvoiceItems || []).reduce(
    (sum, item) => sum + Number(item.qty || 0) * Number(item.unitPrice || 0),
    0
  );

  if (totalInput && !isEditManualTotalOverride) {
    totalInput.value = String(computedSubtotal);
  }

  const manualTotalVal =
    isEditManualTotalOverride && totalInput && totalInput.value.trim() !== ''
      ? Math.max(0, Number(totalInput.value) || 0)
      : computedSubtotal;

  const netPayable = manualTotalVal;

  if (payingNowInput && !isEditManualPayingNowOverride) {
    payingNowInput.value = String(netPayable);
  }

  const manualPayingNow =
    isEditManualPayingNowOverride && payingNowInput && payingNowInput.value.trim() !== ''
      ? Math.max(0, Number(payingNowInput.value) || 0)
      : netPayable;

  if (statusSelect) {
    if (manualPayingNow < netPayable) {
      statusSelect.value = 'Pending';
      isEditManualStatusOverride = false;
    } else if (!isEditManualStatusOverride) {
      statusSelect.value = 'Paid';
    }
  }

  const previewObj = {
    items: editDraftInvoiceItems,
    customTotal: manualTotalVal,
    payingNow: manualPayingNow,
    status: statusSelect ? statusSelect.value : 'Paid'
  };
  const t = computeInvoiceAmounts(previewObj);

  const headingStyle =
    'font-size: 0.66rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em;';

  document.getElementById('editInvoiceSummaryStrip').innerHTML = `
    <div class="row g-3 align-items-end w-100 m-0">
      <div class="col-6 col-sm-3 ps-0">
        <span class="small text-bodygray d-block" style="${headingStyle}">Procedure Fee</span>
        <span class="fs-6 fw-bold text-charcoal">${formatCurrency(t.subtotal)}</span>
      </div>

      <div class="col-6 col-sm-3">
        <span class="small text-bodygray d-block" style="${headingStyle}">Total Amount</span>
        <span class="fs-6 fw-bold text-charcoal">${formatCurrency(t.totalAmount)}</span>
      </div>

      <div class="col-6 col-sm-3">
        <span class="small text-bodygray d-block" style="${headingStyle}">Paid Amount</span>
        <span class="fs-6 fw-bold text-success">${formatCurrency(t.paidAmount)}</span>
      </div>

      <div class="col-6 col-sm-3 pe-0 text-end">
        <span class="small text-bodygray d-block" style="${headingStyle}">Balance / Payable</span>
        <span class="fs-5 fw-bold text-lavender-deep">${formatCurrency(t.patientBalance)}</span>
      </div>
    </div>
  `;
}

async function handleEditInvoiceSubmit(event) {
  event.preventDefault();
  if (isUpdatingInvoice) return;

  const billId = document.getElementById('editInvBillId').value;
  const patientId = document.getElementById('editInvPatientId').value || null;
  const invoiceId = document.getElementById('editInvBadgeId').textContent.trim();
  const invDate = document.getElementById('editInvDate').value || getTodayStr();
  const totalInput = document.getElementById('editInvTotalAmount');
  const payingNowInput = document.getElementById('editInvPayingNow');
  const statusSelect = document.getElementById('editInvStatus');

  const computedSubtotal = editDraftInvoiceItems.reduce(
    (sum, it) => sum + Number(it.qty || 0) * Number(it.unitPrice || 0),
    0
  );
  const enteredTotal =
    totalInput && totalInput.value.trim() !== ''
      ? Math.max(0, Number(totalInput.value) || 0)
      : computedSubtotal;
  const netPayable = enteredTotal;
  const enteredPayingNow =
    payingNowInput && payingNowInput.value.trim() !== ''
      ? Math.max(0, Number(payingNowInput.value) || 0)
      : netPayable;
  const finalStatus =
    enteredPayingNow < netPayable ? 'Pending' : statusSelect?.value || 'Paid';

  const updatedPayload = {
    id: billId,
    bill_id: billId,
    invoiceId,
    patientId,
    patient_id: patientId,
    patientName: document.getElementById('editInvPatientName').value.trim(),
    patientPhone: document.getElementById('editInvPatientPhone').value.trim(),
    doctor: document.getElementById('editInvDoctor').value,
    date: invDate,
    bill_date: invDate,
    paymentMethod: document.getElementById('editInvPaymentMethod').value,
    payment_method: document.getElementById('editInvPaymentMethod').value,
    status: finalStatus,
    payment_status: finalStatus,
    customTotal: enteredTotal,
    totalAmount: enteredTotal,
    total_amount: enteredTotal,
    payingNow: enteredPayingNow,
    paidAmount: enteredPayingNow,
    paid_amount: enteredPayingNow,
    discount: 0,
    items: editDraftInvoiceItems.map((it) => ({ ...it }))
  };

  setUpdatingInvoiceState(true);
  const loaderStart = Date.now();
  setEditInvoiceModalView('loading');

  try {
    const apiRes = await updateInvoice(billId || invoiceId, updatedPayload);
    if (!apiRes || apiRes.success === false) {
      throw new Error(apiRes?.message || 'Failed to update invoice.');
    }

    await fetchAndRenderInvoices();
    await waitMinimumLoader(loaderStart);
  } catch (err) {
    console.error('handleEditInvoiceSubmit error:', err);
    await waitMinimumLoader(loaderStart);
    setUpdatingInvoiceState(false);
    setEditInvoiceModalView('form');
    showGlobalError(
      err?.message || 'Unable to update invoice. Check your internet or server connection.'
    );
    return;
  } finally {
    setUpdatingInvoiceState(false);
    setEditInvoiceModalView('form');
  }

  document.getElementById('salesLookupDate').value = invDate;
  document.getElementById('editInvoiceModal').classList.remove('show');
  syncModalBodyLock();

  openInvoiceSavedPopupModal(
    'Updated successfully',
    `Invoice ${invoiceId} has been updated.`
  );
}

function openReceiptModal(invoiceIdOrObj) {
  let inv = null;

  if (invoiceIdOrObj && typeof invoiceIdOrObj === 'object') {
    inv = normalizeInvoice(invoiceIdOrObj);
  } else {
    const targetId = String(invoiceIdOrObj || '').trim().toLowerCase();
    inv =
      invoices.find(
        (item) =>
          String(item.invoiceId || '').trim().toLowerCase() === targetId ||
          String(item.id || '').trim().toLowerCase() === targetId
      ) || null;
  }

  if (!inv) {
    console.warn('openReceiptModal: invoice not found for:', invoiceIdOrObj, invoices);
    return;
  }

  lastEditedInvoiceSnapshot = {
    ...inv,
    items: inv.items.map((it) => ({ ...it }))
  };

  const t = computeInvoiceAmounts(inv);

  document.getElementById('receiptModalContent').innerHTML = `
    <div class="d-flex justify-content-between align-items-start gap-3 pe-4 pb-4 mb-4 border-bottom" style="border-color: var(--lavender-pale);">
      <div class="flex-grow-1" style="min-width: 0;">
        <div class="d-inline-flex align-items-baseline text-charcoal lh-1">
          <img
            src="Wave Dental Studio.png"
            onerror="this.src='/Wave Dental Studio.png'"
            alt="Wave Dental Studio W Logo"
            class="wave-w-logo"
          /><span class="wave-ave-text">ave</span>
        </div>
        <div class="fs-5 fw-bold text-lowercase text-charcoal d-block lh-1" style="margin-top: 2px; letter-spacing: -0.02em;">
          dental care
        </div>
        <p class="small text-bodygray mb-0 mt-2" style="line-height: 1.55;">
          Dutt Island, Siripuram Junction, Visakhapatnam<br />
          Email: Wavedentalcare@gmail.com<br />
          GSTIN: 37AABCU9603R1ZM
        </p>
      </div>

      <div class="text-end flex-shrink-0">
        <span class="badge rounded-pill px-3 py-2 text-uppercase fw-semibold mb-2" style="background-color: var(--lavender-soft); color: var(--lavender); font-size: 0.68rem; letter-spacing: 0.08em;">
          Tax Invoice / Receipt
        </span>
        <div class="font-monospace fw-bold text-charcoal">${escapeHtml(inv.invoiceId)}</div>
        <div class="small text-bodygray">Date: ${escapeHtml(inv.date)}</div>
      </div>
    </div>

    <div class="row g-3 small mb-4">
      <div class="col-6">
        <span class="text-uppercase text-bodygray fw-semibold d-block" style="font-size: 0.68rem;">Billed To</span>
        <div class="fw-semibold text-charcoal fs-6">${escapeHtml(inv.patientName)}</div>
        <div class="font-monospace text-bodygray">${escapeHtml(inv.patientPhone)}</div>
      </div>
      <div class="col-6 text-end">
        <span class="text-uppercase text-bodygray fw-semibold d-block" style="font-size: 0.68rem;">Treating Provider</span>
        <div class="fw-semibold text-charcoal">${escapeHtml(inv.doctor)}</div>
        <div class="text-bodygray">Method: ${escapeHtml(inv.paymentMethod)}</div>
      </div>
    </div>

    <div class="table-responsive mb-4">
      <table class="table table-sm small mb-0">
        <thead style="background-color: var(--lavender-soft);">
          <tr>
            <th class="py-2 px-2">Item</th>
            <th class="py-2 px-2">Description</th>
            <th class="py-2 px-2 text-center">Qty</th>
            <th class="py-2 px-2 text-end">Amount</th>
          </tr>
        </thead>
        <tbody>
          ${inv.items
            .map(
              (item) => `
                <tr>
                  <td class="py-2 px-2 font-monospace text-lavender fw-semibold">#${escapeHtml(item.code)}</td>
                  <td class="py-2 px-2 text-charcoal">${escapeHtml(item.description)}</td>
                  <td class="py-2 px-2 text-center text-bodygray">${escapeHtml(item.qty)}</td>
                  <td class="py-2 px-2 text-end fw-medium text-charcoal">${formatCurrency(item.qty * item.unitPrice)}</td>
                </tr>
              `
            )
            .join('')}
        </tbody>
      </table>
    </div>

    <div class="p-3 rounded-3 small d-flex flex-column gap-1 mb-4" style="background-color: #faf9fc; border: 1px solid var(--lavender-pale);">
      <div class="d-flex justify-content-between text-bodygray">
        <span>Procedure Fee:</span>
        <span class="fw-medium text-charcoal">${formatCurrency(t.subtotal)}</span>
      </div>
      <div class="d-flex justify-content-between text-bodygray">
        <span>Total Amount:</span>
        <span class="fw-medium text-charcoal">${formatCurrency(t.totalAmount)}</span>
      </div>
      <div class="d-flex justify-content-between pt-2 mt-1 border-top text-bodygray" style="border-color: var(--lavender-pale);">
        <span>Paid Amount:</span>
        <span class="fw-semibold text-success">${formatCurrency(t.paidAmount)}</span>
      </div>
      <div class="d-flex justify-content-between fs-6 fw-bold text-charcoal">
        <span>Patient Balance:</span>
        <span>${formatCurrency(t.patientBalance)}</span>
      </div>
    </div>

    <div class="d-flex justify-content-between align-items-center no-print">
      <button type="button" onclick="closeReceiptModal()" class="btn btn-soft-outline">Close</button>
      <button type="button" onclick="window.print()" class="btn btn-lavender btn-lavender-sm">Print / Save PDF Receipt</button>
    </div>
  `;

  document.getElementById('receiptPreviewModal').classList.add('show');
  syncModalBodyLock();
}

function closeReceiptModal() {
  document.getElementById('receiptPreviewModal').classList.remove('show');
  syncModalBodyLock();
}

Object.assign(window, {
  showGlobalError,
  hideGlobalError,
  handleSendOtp,
  handleResendOtp,
  handleVerifyOtp,
  handleBackToEmail,
  switchWorkspaceTab,
  fetchAndRenderInvoices,
  openLogoutModal,
  closeLogoutModal,
  executeLogout,
  handleDateRangeChange,
  clearDateFilter,
  clearSearchFilter,
  handleSearchInputChange,
  handleSearchFocus,
  selectSearchSuggestion,
  openPatientDirectoryModal,
  closePatientDirectoryModal,
  toggleRowSelection,
  clearRowSelection,
  handleAppointmentRowClick,
  handleAppointmentRowDoubleClick,
  toggleSelectAllVisible,
  openBulkDeleteModal,
  openSingleAppointmentDeleteModal,
  closeBulkDeleteModal,
  confirmBulkDelete,
  openPatientDetailsModal,
  closePatientDetailsModal,
  setDetailsModalMode,
  handleDetailsSubmit,
  generateBillFromSelectedPatient,
  returnToNewApptForm,
  validateNewApptTenDigitPhone,
  openNewAppointmentModal,
  closeNewAppointmentModal,
  handleNewAppointmentSubmit,
  handlePayingNowInput,
  handleManualTotalAmountInput,
  handleInvoiceStatusChange,
  openEditInvoiceModal,
  closeEditInvoiceModal,
  openInvoiceSavedPopupModal,
  closeInvoiceSavedPopupModal,
  addEditInvoiceItem,
  removeEditInvoiceItem,
  handleEditItemPreset,
  handleEditItemQty,
  handleEditItemPrice,
  handleEditPayingNowInput,
  handleEditTotalAmountInput,
  handleEditStatusChange,
  refreshEditInvoiceSummaryStrip,
  handleEditInvoiceSubmit,
  toggleTotalRevenueView,
  updateDailySalesSummary,
  selectBillingStatusFilter,
  renderInvoicesTable,
  toggleInvoicePaidStatus,
  openCreateInvoiceModal,
  closeCreateInvoiceModal,
  addDraftInvoiceItem,
  removeDraftInvoiceItem,
  handleDraftItemPreset,
  handleDraftItemQty,
  handleDraftItemPrice,
  refreshInvoiceSummaryStrip,
  handleCreateInvoiceSubmit,
  openReceiptModal,
  closeReceiptModal
});

window.addEventListener('offline', () => {
  showGlobalError(
    'You are offline. Check your internet connection — changes cannot be saved.',
    0
  );
});

window.addEventListener('online', () => {
  hideGlobalError();
  if (authStep === 'dashboard') {
    loadWorkspaceData(activeWorkspaceTab);
  }
});

document.addEventListener('mousedown', (event) => {
  const searchWrapper = document.getElementById('headerSearchWrapper');
  if (searchWrapper && !searchWrapper.contains(event.target)) {
    document.getElementById('adminSuggestionsPopover').classList.add('d-none');
  }
});

window.addEventListener('DOMContentLoaded', () => {
  const defaultDate = getTodayStr();
  document.getElementById('newApptDate').value = defaultDate;
  document.getElementById('invDate').value = defaultDate;
  document.getElementById('salesLookupDate').value = defaultDate;

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    showGlobalError(
      'You are offline. Check your internet connection — changes cannot be saved.',
      0
    );
  }

  try {
    const rawSession = localStorage.getItem(SESSION_STORAGE_KEY);
    if (rawSession) {
      const parsed = JSON.parse(rawSession);
      if (parsed && typeof parsed.timestamp === 'number' && Date.now() - parsed.timestamp < EIGHT_HOURS_MS) {
        currentAdminEmail = parsed.email || '';
        setAuthStep('dashboard');
        return;
      }
      localStorage.removeItem(SESSION_STORAGE_KEY);
    }
  } catch {
    localStorage.removeItem(SESSION_STORAGE_KEY);
  }

  setAuthStep('email');
});