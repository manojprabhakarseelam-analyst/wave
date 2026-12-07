// model.js
// model.js
const API_ROOT = 'http://localhost:8000/api';
const ADMIN_API_BASE = 'http://localhost:8000/api/admin';

async function requestJsonWithFallback(path, options = {}, fallbackData = {}) {
  try {
    const res = await fetch(`${ADMIN_API_BASE}${path}`, {
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      ...options
    });

    let data = {};
    try {
      data = await res.json();
    } catch (parseErr) {
      console.error(`JSON parse error on ${path}:`, parseErr);
      return {
        ...fallbackData,
        success: false,
        offline: true,
        message: `Invalid server response (${res.status})`
      };
    }

    if (!res.ok || data.success === false) {
      console.warn(`API warning on ${path}:`, data.message || res.status);
      return {
        ...fallbackData,
        ...data,
        success: false,
        message: data.message || `Request failed (${res.status})`
      };
    }

    return data;
  } catch (err) {
    console.error(`Network/API error on ${path}:`, err);
    return {
      ...fallbackData,
      success: false,
      offline: true,
      message: err?.message || 'Unable to reach server'
    };
  }
}

// =========================================================
// AUTH / OTP METHODS
// =========================================================
export async function sendAdminOtp(email) {
  try {
    return await requestJsonWithFallback(
      '/send-otp',
      {
        method: 'POST',
        body: JSON.stringify({ email })
      },
      { message: 'Failed to send OTP' }
    );
  } catch (err) {
    console.error('sendAdminOtp error:', err);
    return { success: false, offline: true, message: 'Failed to send OTP' };
  }
}

export async function verifyAdminOtp(email, otp) {
  try {
    return await requestJsonWithFallback(
      '/verify-otp',
      {
        method: 'POST',
        body: JSON.stringify({ email, otp })
      },
      { message: 'Failed to verify OTP' }
    );
  } catch (err) {
    console.error('verifyAdminOtp error:', err);
    return { success: false, offline: true, message: 'Failed to verify OTP' };
  }
}

// =========================================================
// APPOINTMENTS METHODS
// =========================================================
export async function getAppointments() {
  try {
    const data = await requestJsonWithFallback(
      '/appointments/',
      { method: 'GET' },
      { appointments: [] }
    );
    return data ? data : [];
  } catch (err) {
    console.error('getAppointments error:', err);
    return [];
  }
}

export async function createAppointment(payload) {
  try {
    console.log(payload)
    return await requestJsonWithFallback(
      '/appointments/create/appointment',
      {
        method: 'POST',
        body: JSON.stringify(payload)
      },
      { appointment: payload, message: 'Saved locally (offline fallback)' }
    );
  } catch (err) {
    console.error('createAppointment error:', err);
    return { success: false, offline: true, appointment: payload };
  }
}



export async function deleteAppointment(patientId) {
  try {
    console.log(patientId)
    return await requestJsonWithFallback(
      `/appointments/delete/patient/${encodeURIComponent(patientId)}`,
      {
        method: 'DELETE'
      },
      { patientId, message: 'Deleted locally (offline fallback)' }
    );
  } catch (err) {
    console.error('deleteAppointment error:', err);
    return { success: false, offline: true, patientId };
  }
}


export async function getAppointmentsByDateRange(fromDate, toDate) {
  const params = new URLSearchParams({
    from: String(fromDate ?? '').trim(),
    to: String(toDate ?? '').trim()
  });
  console.log(fromDate,toDate)
  try {
    const result = await requestJsonWithFallback(
      `/appointments/range?${params.toString()}`,
      {
        method: 'GET'
      },
      []
    );

    if (Array.isArray(result)) {
      return result;
    }

    if (result && Array.isArray(result.data)) {
      return result.data;
    }

    return [];
  } catch (err) {
    console.error('getAppointmentsByDateRange error:', err);
    return [];
  }
}

export async function deleteAppointmentsBulk(patientIds) {
  const ids = Array.isArray(patientIds) ? patientIds.filter(Boolean) : [];
  if (ids.length === 0) {
    return { success: false, message: 'No patientIds provided.' };
  }

  try {
    return await requestJsonWithFallback(
      '/appointments/delete/patients/bulk',
      {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ patientIds: ids })
      },
      { success: true, deletedPatientIds: ids, offline: true }
    );
  } catch (err) {
    console.error('deleteAppointmentsBulk error:', err);
    return { success: false, offline: true, patientIds: ids };
  }
}

export async function updateAppointment(patientId, patch = {}) {
  const cleanId = String(patientId ?? "").trim();
  if (!cleanId) {
    return {
      success: false,
      offline: false,
      message: "Missing patientId for rescheduling."
    };
  }

  return requestJsonWithFallback(
    `/appointments/${encodeURIComponent(cleanId)}`,
    {
      method: "PATCH",
      body: JSON.stringify({
        patientId: cleanId,
        date: patch.date,
        time: patch.time
      })
    },
    { patientId: cleanId, patch }
  );
}


export async function bookNextSitting(payload = {}) {
  const patientId = Number(payload?.patientId ?? payload?.patient_id);
  const rawSitting = payload?.sitting ?? payload?.sittingNumber ?? null;
  const sittingLabel =
    typeof rawSitting === 'string' && rawSitting.trim()
      ? rawSitting.trim()
      : Number.isFinite(Number(rawSitting)) && Number(rawSitting) > 0
        ? `Sitting ${Number(rawSitting)}`
        : null;

  const body = {
    sitting: sittingLabel,
    patientId,
    patient_id: patientId,
    time: String(payload?.time ?? '').trim(),
    date: String(payload?.date ?? '').trim(),
    service: payload?.service,
    doctor: payload?.doctor,
    notes: payload?.notes
  };

  return requestJsonWithFallback(
    '/appointments/next-sitting',
    {
      method: 'POST',
      body: JSON.stringify(body)
    },
    { appointment: body }
  );
}
// =========================================================
// INVOICES METHODS
// =========================================================
export async function getInvoices() {
  try {
    const data = await requestJsonWithFallback(
      '/bills/',
      { method: 'GET' },
      []
    );

    if (Array.isArray(data)) return data;
    if (Array.isArray(data?.invoices)) return data.invoices;
    if (Array.isArray(data?.data)) return data.data;
    if (Array.isArray(data?.rows)) return data.rows;
    return [];
  } catch (err) {
    console.error('getInvoices error:', err);
    return [];
  }
}
export async function createInvoice(invoiceData) {
  if (!invoiceData || typeof invoiceData !== 'object') {
    return { success: false, message: 'Invalid invoice payload.' };
  }

  console.log(invoiceData)

  const payload = {
    invoiceId: invoiceData.invoiceId,
    patientId: invoiceData.patientId,
    patientName: invoiceData.patientName,
    patient_name: invoiceData.patientName,
    patientPhone: invoiceData.patientPhone,
    patient_phone: invoiceData.patientPhone,
    doctor: invoiceData.doctor,
    date: invoiceData.date,
    invoice_date: invoiceData.date,
    paymentMethod: invoiceData.paymentMethod,
    payment_method: invoiceData.paymentMethod,
    status: invoiceData.status,
    subtotal: Number(invoiceData.subtotal ?? 0),
    customTotal: Number(invoiceData.customTotal ?? invoiceData.totalAmount ?? 0),
    totalAmount: Number(invoiceData.totalAmount ?? invoiceData.customTotal ?? 0),
    total_amount: Number(invoiceData.totalAmount ?? invoiceData.customTotal ?? 0),
    payingNow: Number(invoiceData.payingNow ?? invoiceData.paidAmount ?? 0),
    paidAmount: Number(invoiceData.paidAmount ?? invoiceData.payingNow ?? 0),
    paid_amount: Number(invoiceData.paidAmount ?? invoiceData.payingNow ?? 0),
    discount: Number(invoiceData.discount ?? 0),
    items: Array.isArray(invoiceData.items) ? invoiceData.items : []
  };

  try {
    return await requestJsonWithFallback(
      '/bills/create',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      },
      { success: true, invoiceId: payload.invoiceId, offline: true }
    );
  } catch (err) {
    console.error('createInvoice error:', err);
    return { success: false, offline: true, invoiceId: payload.invoiceId };
  }
}


export async function updateInvoice(billId, invoiceData) {
  try {
    return await requestJsonWithFallback(
      `/bills/${encodeURIComponent(billId)}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(invoiceData)
      },
      { success: true, offline: true }
    );
  } catch (err) {
    console.error('updateInvoice error:', err);
    return { success: false, offline: true };
  }
}
export async function updateInvoiceStatus(recordKey, status) {
  try {
    return await requestJsonWithFallback(
      `/invoices/${encodeURIComponent(recordKey)}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status })
      },
      { invoiceId: recordKey, status, message: 'Updated locally (offline fallback)' }
    );
  } catch (err) {
    console.error('updateInvoiceStatus error:', err);
    return { success: false, offline: true, invoiceId: recordKey, status };
  }
}

//search

export async function searchPatientsDirectory(query = '') {
  try {
    const trimmed = String(query || '').trim();
    const data = await requestJsonWithFallback(
      `/appointments/patients/search?q=${encodeURIComponent(trimmed)}`,
      { method: 'GET' },
      { patients: [] }
    );
    if (Array.isArray(data)) return data;
    if (Array.isArray(data?.patients)) return data.patients;
    if (Array.isArray(data?.data)) return data.data;
    return [];
  } catch (err) {
    console.error('searchPatientsDirectory error:', err);
    return [];
  }
}