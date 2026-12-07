const express = require("express");
const router = express.Router();
const db = require("../config/db");

// Add treatment
router.post("/", async (req, res, next) => {
    try {
        const {
            patient_id,
            treatment_name,
            doctor_id,
            total_sittings,
            total_cost
        } = req.body;

        if (!patient_id || !treatment_name) {
            return res.status(400).json({
                message: "Patient and treatment are required"
            });
        }

        const [result] = await db.execute(
            `INSERT INTO treatments
            (patient_id, treatment_name, doctor_id,
             total_sittings, total_cost)
            VALUES (?, ?, ?, ?, ?)`,
            [
                patient_id,
                treatment_name,
                doctor_id || null,
                total_sittings || 1,
                total_cost || 0
            ]
        );

        res.status(201).json({
            message: "Treatment added successfully",
            treatment_id: result.insertId
        });
    } catch (error) {
        next(error);
    }
});

// Get all treatments
router.get("/", async (req, res, next) => {
    try {
        const [rows] = await db.execute(`
            SELECT t.*, p.name AS patient_name,
                   p.phone_number
            FROM treatments t
            JOIN patients p ON p.patient_id = t.patient_id
            ORDER BY t.treatment_id DESC
        `);

        res.json(rows);
    } catch (error) {
        next(error);
    }
});

// Get treatments by patient
router.get("/patient/:patientId", async (req, res, next) => {
    try {
        const [rows] = await db.execute(
            `SELECT * FROM treatments
             WHERE patient_id = ?`,
            [req.params.patientId]
        );

        res.json(rows);
    } catch (error) {
        next(error);
    }
});

// Update treatment
router.put("/:id", async (req, res, next) => {
    try {
        const {
            treatment_name,
            doctor_id,
            total_sittings,
            total_cost,
            treatment_status
        } = req.body;

        const [result] = await db.execute(
            `UPDATE treatments SET
            treatment_name = ?,
            doctor_id = ?,
            total_sittings = ?,
            total_cost = ?,
            treatment_status = ?
            WHERE treatment_id = ?`,
            [
                treatment_name,
                doctor_id || null,
                total_sittings,
                total_cost,
                treatment_status,
                req.params.id
            ]
        );

        if (!result.affectedRows) {
            return res.status(404).json({
                message: "Treatment not found"
            });
        }

        res.json({ message: "Treatment updated successfully" });
    } catch (error) {
        next(error);
    }
});

module.exports = router;