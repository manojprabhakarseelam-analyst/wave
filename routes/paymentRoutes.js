const express = require("express");
const router = express.Router();
const db = require("../config/db");

// Record payment
router.post("/", async (req, res, next) => {
    const connection = await db.getConnection();

    try {
        const {
            bill_id,
            amount,
            payment_mode,
            transaction_reference
        } = req.body;

        const paymentAmount = Number(amount);

        const allowedModes = [
            "Cash", "UPI", "Card", "Bank Transfer"
        ];

        if (
            !bill_id ||
            !Number.isFinite(paymentAmount) ||
            paymentAmount <= 0 ||
            !allowedModes.includes(payment_mode)
        ) {
            return res.status(400).json({
                message: "Invalid payment details"
            });
        }

        await connection.beginTransaction();

        // Lock bill while processing payment
        const [bills] = await connection.execute(
            `SELECT * FROM bills
             WHERE bill_id = ?
             FOR UPDATE`,
            [bill_id]
        );

        if (!bills.length) {
            await connection.rollback();

            return res.status(404).json({
                message: "Bill not found"
            });
        }

        const bill = bills[0];
        const balance = Number(bill.balance_amount);

        if (paymentAmount > balance) {
            await connection.rollback();

            return res.status(400).json({
                message: "Payment exceeds remaining balance",
                balance_amount: balance
            });
        }

        // Insert payment
        const [payment] = await connection.execute(
            `INSERT INTO payments
            (bill_id, amount, payment_mode,
             transaction_reference)
            VALUES (?, ?, ?, ?)`,
            [
                bill_id,
                paymentAmount,
                payment_mode,
                transaction_reference || null
            ]
        );

        const paidAmount =
            Number(bill.paid_amount) + paymentAmount;

        const balanceAmount =
            Number(bill.final_amount) - paidAmount;

        const paymentStatus =
            balanceAmount === 0
                ? "Paid"
                : "Partially Paid";

        // Update bill
        await connection.execute(
            `UPDATE bills SET
             paid_amount = ?,
             balance_amount = ?,
             payment_status = ?
             WHERE bill_id = ?`,
            [
                paidAmount,
                balanceAmount,
                paymentStatus,
                bill_id
            ]
        );

        await connection.commit();

        res.status(201).json({
            message: "Payment recorded successfully",
            payment_id: payment.insertId,
            bill_id,
            paid_amount: paidAmount,
            balance_amount: balanceAmount,
            payment_status: paymentStatus
        });

    } catch (error) {
        await connection.rollback();
        next(error);
    } finally {
        connection.release();
    }
});

// Get all payments
router.get("/", async (req, res, next) => {
    try {
        const [rows] = await db.execute(`
            SELECT p.*, b.invoice_number,
                   b.patient_id, pt.name AS patient_name
            FROM payments p
            JOIN bills b ON b.bill_id = p.bill_id
            JOIN patients pt ON pt.patient_id = b.patient_id
            ORDER BY p.payment_date DESC
        `);

        res.json(rows);
    } catch (error) {
        next(error);
    }
});

// Get payments by bill
router.get("/bill/:id", async (req, res, next) => {
    try {
        const [rows] = await db.execute(
            `SELECT * FROM payments
             WHERE bill_id = ?
             ORDER BY payment_date DESC`,
            [req.params.id]
        );

        res.json(rows);
    } catch (error) {
        next(error);
    }
});

// Get payments by patient
router.get("/patient/:id", async (req, res, next) => {
    try {
        const [rows] = await db.execute(
            `SELECT p.*, b.invoice_number
             FROM payments p
             JOIN bills b ON b.bill_id = p.bill_id
             WHERE b.patient_id = ?
             ORDER BY p.payment_date DESC`,
            [req.params.id]
        );

        res.json(rows);
    } catch (error) {
        next(error);
    }
});

// Daily collection report
router.get("/report/daily", async (req, res, next) => {
    try {
        const [rows] = await db.execute(`
            SELECT
                DATE(payment_date) AS payment_date,
                SUM(amount) AS total_collection,
                COUNT(*) AS total_transactions
            FROM payments
            WHERE payment_status = 'Success'
            AND DATE(payment_date) = CURDATE()
            GROUP BY DATE(payment_date)
        `);

        res.json(rows);
    } catch (error) {
        next(error);
    }
});

// Monthly collection report
router.get("/report/monthly", async (req, res, next) => {
    try {
        const [rows] = await db.execute(`
            SELECT
                YEAR(payment_date) AS year,
                MONTH(payment_date) AS month,
                SUM(amount) AS total_collection,
                COUNT(*) AS total_transactions
            FROM payments
            WHERE payment_status = 'Success'
            AND YEAR(payment_date) = YEAR(CURDATE())
            GROUP BY YEAR(payment_date), MONTH(payment_date)
            ORDER BY month DESC
        `);

        res.json(rows);
    } catch (error) {
        next(error);
    }
});

module.exports = router;