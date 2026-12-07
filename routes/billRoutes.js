const express = require("express");
const router = express.Router();
const db = require("../config/db");

// Create bill
router.post("/create", async (req, res, next) => {
  try {
    const body = req.body || {};
    const patient_id = Number(body.patient_id ?? body.patientId);
    const total = Number(body.total_amount ?? body.totalAmount ?? body.customTotal);
    const disc = Number(body.discount ?? 0);
    const payingNowRaw =
      body.paying_now ?? body.payingNow ?? body.paid_amount ?? body.paidAmount;

    if (
      !Number.isInteger(patient_id) ||
      patient_id <= 0 ||
      !Number.isFinite(total) ||
      !Number.isFinite(disc) ||
      total <= 0 ||
      disc < 0 ||
      disc > total
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid billing details"
      });
    }

    const finalAmount = Math.max(0, total - disc);

    const rawPaid =
      payingNowRaw !== undefined && payingNowRaw !== null && payingNowRaw !== ""
        ? Number(payingNowRaw)
        : body.status === "Paid" || body.payment_status === "Paid"
          ? finalAmount
          : 0;

    if (!Number.isFinite(rawPaid) || rawPaid < 0 || rawPaid > finalAmount) {
      return res.status(400).json({
        success: false,
        message: "Invalid paying amount"
      });
    }

    const paidAmount = rawPaid;
    const balanceAmount = Math.max(0, finalAmount - paidAmount);

    const requestedStatus = body.payment_status ?? body.status;
    let paymentStatus;
    if (balanceAmount === 0 && finalAmount > 0) {
      paymentStatus = "Paid";
    } else if (
      requestedStatus === "Paid" ||
      requestedStatus === "Pending" ||
      requestedStatus === "Unpaid"
    ) {
      paymentStatus =
        balanceAmount > 0 && requestedStatus === "Paid"
          ? "Pending"
          : requestedStatus;
    } else {
      paymentStatus = paidAmount > 0 ? "Pending" : "Unpaid";
    }

    const paymentMethod =
      String(body.payment_method ?? body.paymentMethod ?? "UPI / Card")
        .trim()
        .slice(0, 50) || "UPI / Card";
    const rawDate = String(body.bill_date ?? body.date ?? "").slice(0, 10);
    const hasValidDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate);

    const normalizedItems = Array.isArray(body.items)
      ? body.items.map((it) => ({
          code: String(it.code ?? it.procedure_code ?? "D011"),
          description: String(it.description ?? it.procedure_name ?? ""),
          qty: Math.max(1, Number(it.qty ?? it.quantity ?? 1)),
          unitPrice: Math.max(0, Number(it.unitPrice ?? it.unit_price ?? 0))
        }))
      : [];
    const itemsJson = JSON.stringify(normalizedItems);

    const insertSql = hasValidDate
      ? `INSERT INTO wave.billing
          (patient_id, bill_date, total_amount, discount, final_amount,
           paid_amount, balance_amount, payment_status, payment_method, items)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS JSON))`
      : `INSERT INTO wave.billing
          (patient_id, bill_date, total_amount, discount, final_amount,
           paid_amount, balance_amount, payment_status, payment_method, items)
         VALUES (?, CURDATE(), ?, ?, ?, ?, ?, ?, ?, CAST(? AS JSON))`;

    const insertParams = hasValidDate
      ? [
          patient_id,
          rawDate,
          total,
          disc,
          finalAmount,
          paidAmount,
          balanceAmount,
          paymentStatus,
          paymentMethod,
          itemsJson
        ]
      : [
          patient_id,
          total,
          disc,
          finalAmount,
          paidAmount,
          balanceAmount,
          paymentStatus,
          paymentMethod,
          itemsJson
        ];

    const [result] = await db.query(insertSql, insertParams);
    const invoiceNumber =
      body.invoice_number || body.invoiceId || `INV-2026-${result.insertId}`;

    return res.status(201).json({
      success: true,
      message: "Bill created successfully",
      bill_id: result.insertId,
      invoice_number: invoiceNumber,
      invoiceId: invoiceNumber,
      patient_id,
      total_amount: total,
      discount: disc,
      final_amount: finalAmount,
      paid_amount: paidAmount,
      balance_amount: balanceAmount,
      payment_status: paymentStatus,
      payment_method: paymentMethod,
      items: normalizedItems
    });
  } catch (error) {
    next(error);
  }
});

// Get all bills from wave.billing
router.get("/", async (req, res, next) => {
  try {
    const [rows] = await db.query(`
      SELECT
        b.bill_id,
        b.patient_id,
        b.bill_date,
        b.total_amount,
        b.discount,
        b.final_amount,
        b.paid_amount,
        b.balance_amount,
        b.payment_status,
        b.payment_method,
        b.items,
        pt.patient_name,
        pt.phone_number,
        pt.treatment,
        pt.doctor
      FROM wave.billing b
      LEFT JOIN (
        SELECT
          patient_id,
          patient_name,
          phone_number,
          treatment,
          doctor,
          ROW_NUMBER() OVER (
            PARTITION BY patient_id
            ORDER BY patient_id DESC
          ) AS rn
        FROM wave.patients_treatments
      ) pt ON pt.patient_id = b.patient_id AND pt.rn = 1
      ORDER BY b.bill_id DESC
    `);

    const formatted = rows.map((row) => {
      let parsedItems = [];
      if (Array.isArray(row.items)) {
        parsedItems = row.items;
      } else if (typeof row.items === "string" && row.items.trim()) {
        try {
          parsedItems = JSON.parse(row.items);
        } catch {
          parsedItems = [];
        }
      }

      const invoiceNumber = `INV-2026-${1040 + Number(row.bill_id || 0)}`;
      const dateStr = row.bill_date
        ? new Date(row.bill_date).toISOString().slice(0, 10)
        : "";

      return {
        id: row.bill_id,
        bill_id: row.bill_id,
        invoiceId: invoiceNumber,
        invoice_number: invoiceNumber,
        patientId: row.patient_id,
        patient_id: row.patient_id,
        patientName: row.patient_name || "",
        patient_name: row.patient_name || "",
        patientPhone: String(row.patient_phone || ""),
        patient_phone: String(row.patient_phone || ""),
        service: row.service || "",
        doctor: row.doctor || "Dr Ralph",
        date: dateStr,
        invoice_date: dateStr,
        bill_date: dateStr,
        totalAmount: Number(row.total_amount ?? 0),
        total_amount: Number(row.total_amount ?? 0),
        customTotal: Number(row.total_amount ?? 0),
        discount: Number(row.discount ?? 0),
        finalAmount: Number(row.final_amount ?? 0),
        final_amount: Number(row.final_amount ?? 0),
        paidAmount: Number(row.paid_amount ?? 0),
        paid_amount: Number(row.paid_amount ?? 0),
        payingNow: Number(row.paid_amount ?? 0),
        balanceAmount: Number(row.balance_amount ?? 0),
        balance_amount: Number(row.balance_amount ?? 0),
        status: row.payment_status || "Pending",
        payment_status: row.payment_status || "Pending",
        paymentMethod: row.payment_method || "UPI / Card",
        payment_method: row.payment_method || "UPI / Card",
        items: parsedItems
      };
    });

    return res.json(formatted);
  } catch (error) {
    next(error);
  }
});


router.put("/:billId", async (req, res, next) => {
  try {
    const billId = Number(req.params.billId);
    const body = req.body || {};

    const total = Number(body.total_amount ?? body.totalAmount ?? body.customTotal);
    const disc = Number(body.discount ?? 0);
    const payingNowRaw =
      body.paying_now ?? body.payingNow ?? body.paid_amount ?? body.paidAmount;

    if (
      !Number.isInteger(billId) ||
      billId <= 0 ||
      !Number.isFinite(total) ||
      !Number.isFinite(disc) ||
      total <= 0 ||
      disc < 0 ||
      disc > total
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid billing update details"
      });
    }

    const finalAmount = Math.max(0, total - disc);
    const paidAmount =
      payingNowRaw !== undefined && payingNowRaw !== null && payingNowRaw !== ""
        ? Math.max(0, Number(payingNowRaw))
        : body.status === "Paid" || body.payment_status === "Paid"
          ? finalAmount
          : 0;

    if (!Number.isFinite(paidAmount) || paidAmount < 0 || paidAmount > finalAmount) {
      return res.status(400).json({
        success: false,
        message: "Invalid paid amount"
      });
    }

    const balanceAmount = Math.max(0, finalAmount - paidAmount);
    const requestedStatus = body.payment_status ?? body.status;
    const paymentStatus =
      balanceAmount === 0 && finalAmount > 0
        ? "Paid"
        : balanceAmount > 0 && requestedStatus === "Paid"
          ? "Pending"
          : requestedStatus || (paidAmount > 0 ? "Pending" : "Unpaid");

    const paymentMethod =
      String(body.payment_method ?? body.paymentMethod ?? "UPI / Card")
        .trim()
        .slice(0, 50) || "UPI / Card";
    const rawDate = String(body.bill_date ?? body.date ?? "").slice(0, 10);
    const hasValidDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate);

    const normalizedItems = Array.isArray(body.items)
      ? body.items.map((it) => ({
          code: String(it.code ?? it.procedure_code ?? "D011"),
          description: String(it.description ?? it.procedure_name ?? ""),
          qty: Math.max(1, Number(it.qty ?? it.quantity ?? 1)),
          unitPrice: Math.max(0, Number(it.unitPrice ?? it.unit_price ?? 0))
        }))
      : [];
    const itemsJson = JSON.stringify(normalizedItems);

    const sql = hasValidDate
      ? `UPDATE wave.billing
         SET bill_date = ?,
             total_amount = ?,
             discount = ?,
             final_amount = ?,
             paid_amount = ?,
             balance_amount = ?,
             payment_status = ?,
             payment_method = ?,
             items = CAST(? AS JSON)
         WHERE bill_id = ?`
      : `UPDATE wave.billing
         SET total_amount = ?,
             discount = ?,
             final_amount = ?,
             paid_amount = ?,
             balance_amount = ?,
             payment_status = ?,
             payment_method = ?,
             items = CAST(? AS JSON)
         WHERE bill_id = ?`;

    const params = hasValidDate
      ? [
          rawDate,
          total,
          disc,
          finalAmount,
          paidAmount,
          balanceAmount,
          paymentStatus,
          paymentMethod,
          itemsJson,
          billId
        ]
      : [
          total,
          disc,
          finalAmount,
          paidAmount,
          balanceAmount,
          paymentStatus,
          paymentMethod,
          itemsJson,
          billId
        ];

    await db.query(sql, params);

    return res.json({
      success: true,
      message: "Bill updated successfully",
      bill_id: billId
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;