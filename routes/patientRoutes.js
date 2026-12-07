const express = require("express");
const router = express.Router();
const db = require("../config/db");

// Add patient
router.post("/", async (req, res, next) => {
    try {
        const { name, phone_number, email, gender, address } = req.body;

        if (!name || !phone_number) {
            return res.status(400).json({
                message: "Name and phone number are required"
            });
        }

        const [result] = await db.execute(
            `INSERT INTO patients
            (name, phone_number, email, gender, address)
            VALUES (?, ?, ?, ?, ?)`,
            [name, phone_number, email || null,
             gender || null, address || null]
        );

        res.status(201).json({
            message: "Patient created successfully",
            patient_id: result.insertId
        });
    } catch (error) {
        next(error);
    }
});

router.get("/", async (req, res, next) => {
    try {
        const [rows] = await db.execute(
            `SELECT
               pt.Patient_name AS patientName,
                pt.Phone_number,
                pt.Treatment,
                pt.Doctor,
                a.Date,
                DATE_FORMAT(a.Date, '%Y-%m-%d') AS date,
                a.Time,
                a.Time AS time,
                a.Status
             FROM appointments a
             INNER JOIN patients_treatments pt
                ON a.Patient_id = pt.Patient_id
             WHERE a.Date = CURDATE()
             ORDER BY a.Appointment_id DESC`
        );
        res.json(rows);
    } catch (error) {
        next(error);
    }
});
// Get patient by ID
router.get("/:id", async (req, res, next) => {
    try {
        const [rows] = await db.execute(
            "SELECT * FROM patients WHERE patient_id = ?",
            [req.params.id]
        );

        if (!rows.length) {
            return res.status(404).json({
                message: "Patient not found"
            });
        }

        res.json(rows[0]);
    } catch (error) {
        next(error);
    }
});

// Update patient
router.put("/:id", async (req, res, next) => {
    try {
        const { name, phone_number, email, gender, address } = req.body;

        const [result] = await db.execute(
            `UPDATE patients SET
            name = ?, phone_number = ?, email = ?,
            gender = ?, address = ?
            WHERE patient_id = ?`,
            [name, phone_number, email || null,
             gender || null, address || null, req.params.id]
        );

        if (!result.affectedRows) {
            return res.status(404).json({
                message: "Patient not found"
            });
        }

        res.json({ message: "Patient updated successfully" });
    } catch (error) {
        next(error);
    }
});

module.exports = router;