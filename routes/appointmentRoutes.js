const express = require("express");
const router = express.Router();
const pool = require("../config/db");



router.post("/create/appointment", async (req, res, next) => {

const conn = await pool.getConnection();

try {

const {patientName,patientPhone,service,doctor,date,time} = req.body;



const finalName = patientName.trim();

const finalPhone = patientPhone.trim();

const finalTreatment = service.trim();

const finalDoctor = doctor.trim();

const finalDate = date.trim();

const finalTime = time.trim();




if (!finalName || !finalPhone || !finalTreatment || !finalDoctor || !finalDate || !finalTime) {

return res.status(400).json({

message: "Required patient, treatment, doctor, date, and time details are missing"

});

}



await conn.beginTransaction();



// 1. Insert into patients_treatments (name, phone number, treatment, doctor)

const [ptResult] = await conn.execute(

`INSERT INTO patients_treatments

(Patient_name, Phone_number, Treatment, Doctor)

VALUES (?, ?, ?, ?)`,

[finalName, finalPhone, finalTreatment, finalDoctor]

);



const patientId = ptResult.insertId;



// 2. Insert into appointments (date, time, sitting, status linked to Patient_id)

const [apptResult] = await conn.execute(

`INSERT INTO appointments

(Patient_id, Date, Time)

VALUES (?, ?, ?)`,

[patientId, finalDate, finalTime]

);



await conn.commit();



res.status(201).json({

message: "Appointment and patient treatment saved successfully",

patient_id: patientId,

appointment_id: apptResult.insertId

});

} catch (error) {

await conn.rollback().catch(() => {});

if (error.code === "ER_DUP_ENTRY") {

return res.status(409).json({

message: "Duplicate appointment or sitting record"

});

}

next(error);

} finally {

conn.release();

}

});


// Get all appointments
router.get("/", async (req, res, next) => {
    try {
        const [rows] = await pool.query(`
            SELECT
                a.Time AS time,
                pt.Patient_id AS patientId,
                pt.Patient_name AS patientName,
                pt.Phone_number AS patientPhone,
                pt.Treatment AS service,
                pt.Doctor,
                pt.Doctor AS doctor,
                DATE_FORMAT(a.Date, '%Y-%m-%d') AS date
            FROM appointments a
            INNER JOIN patients_treatments pt
                ON pt.Patient_id = a.Patient_id
            WHERE a.Date = CURDATE()
            ORDER BY a.Date, a.Time
        `);

        res.json(rows);
    } catch (error) {
        next(error);
    }
});



router.delete('/delete/patient/:patientId', async (req, res) => {
  const { patientId } = req.params;
  if (!patientId) {
    return res.status(400).json({ success: false, message: 'patientId is required.' });
  }
  try {
    const [result] = await pool.query(
      'DELETE FROM appointments WHERE patient_id = ?',
      [patientId]
    );
    return res.json({
      success: true,
      deletedCount: result.affectedRows
    });
  } catch (err) {
    console.error('DELETE /api/appointments error:', err);
    return res.status(500).json({ success: false, message: 'Failed to delete appointment.' });
  }
});

router.get('/range', async (req, res) => {
  const fromDate = String(req.query.from ?? req.query.startDate ?? '').trim();
  const toDate = String(req.query.to ?? req.query.endDate ?? '').trim();
  const dateRegex = /^\d{4}-\d{2}-\d{2}$/;

  if (!fromDate || !toDate) {
    return res.status(400).json({
      success: false,
      message: 'Both "from" (or "startDate") and "to" (or "endDate") dates are required (YYYY-MM-DD).'
    });
  }

  if (!dateRegex.test(fromDate) || !dateRegex.test(toDate)) {
    return res.status(400).json({
      success: false,
      message: 'Dates must be in YYYY-MM-DD format.'
    });
  }

  const start = fromDate <= toDate ? fromDate : toDate;
  const end = fromDate <= toDate ? toDate : fromDate;

  try {
    // Adjust table/column names to match your schema
    const [rows] = await pool.query(
      `SELECT
          a.Time AS time,
                pt.Patient_id AS patientId,
                pt.Patient_name AS patientName,
                pt.Phone_number AS patientPhone,
                pt.Treatment AS service,
                pt.Doctor,
                pt.Doctor AS doctor,
         DATE_FORMAT(a.date, '%Y-%m-%d') AS date,
         a.time
       FROM appointments a
       LEFT JOIN patients_treatments pt ON a.patient_id = pt.patient_id
       WHERE DATE(a.date) BETWEEN ? AND ?
       ORDER BY a.date ASC, a.time ASC`,
      [start, end]
    );

    return res.json({
      success: true,
      from: start,
      to: end,
      count: rows.length,
      data: rows
    });
  } catch (err) {
    console.error('GET /appointments/range error:', err);
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve appointments across tables.'
    });
  }
});

router.delete('/delete/patients/bulk', async (req, res) => {
  const rawIds = req.body?.patientIds ?? req.body?.ids ?? [];
  const patientIds = Array.isArray(rawIds)
    ? [...new Set(rawIds.map((id) => String(id).trim()).filter(Boolean))]
    : [];

  if (patientIds.length === 0) {
    return res.status(400).json({
      success: false,
      message: 'Please provide a non-empty array of patientIds.'
    });
  }

  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    // Example across two tables: child/follow-up table first, then main appointments table
    const [secondaryResult] = await connection.query(
      'DELETE FROM follow_up_appointments WHERE patient_id IN (?)',
      [patientIds]
    );

    const [primaryResult] = await connection.query(
      'DELETE FROM appointments WHERE patient_id IN (?)',
      [patientIds]
    );

    // Optional: if you also store standalone rows in a `patients` table, uncomment if intended:
    // const [patientsResult] = await connection.query(
    //   'DELETE FROM patients WHERE id IN (?)',
    //   [patientIds]
    // );

    await connection.commit();

    return res.json({
      success: true,
      deletedPatientIds: patientIds,
      deletedCounts: {
        follow_up_appointments: secondaryResult.affectedRows,
        appointments: primaryResult.affectedRows
      }
    });
  } catch (err) {
    await connection.rollback();
    console.error('DELETE /delete/patients/bulk error:', err);
    return res.status(500).json({
      success: false,
      message: 'Failed to delete selected patients across tables.'
    });
  } finally {
    connection.release();
  }
});


router.get("/patients/search", async (req, res, next) => {
  try {
    const q = String(req.query.q || "").trim();
    const like = `%${q}%`;
    const [patients] = await pool.query(
      `SELECT
         Patient_id AS patientId,
         Patient_name AS patientName,
         Phone_number AS patientPhone,
         Treatment AS service,
         Doctor AS doctor
       FROM wave.patients_treatments
       WHERE (? = '' OR Patient_name LIKE ? OR Phone_number LIKE ? OR Treatment LIKE ? OR Doctor LIKE ?)
       ORDER BY Patient_name ASC
       LIMIT 30`,
      [q, like, like, like, like]
    );
    
    res.json({ success: true, patients });
  } catch (err) {
    next(err);
  }
});



router.patch("/:patientId", async (req, res, next) => {
  try {
    const patientId = Number(req.params.patientId);
    const { date, time } = req.body || {};
    const finalDate = String(date || "").trim();
    const finalTime = String(time || "").trim();

    if (!Number.isInteger(patientId) || patientId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Valid patientId is required to reschedule."
      });
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(finalDate) || !finalTime) {
      return res.status(400).json({
        success: false,
        message: "Valid date (YYYY-MM-DD) and time slot are required."
      });
    }

    const [result] = await pool.query(
      `UPDATE appointments
       SET Date = ?, Time = ?
       WHERE patient_id = ?`,
      [finalDate, finalTime, patientId]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({
        success: false,
        message: "No appointment found for this patient ID."
      });
    }

    return res.json({
      success: true,
      message: "Appointment rescheduled successfully.",
      patientId,
      date: finalDate,
      time: finalTime,
      updatedCount: result.affectedRows
    });
  } catch (error) {
    next(error);
  }
});

router.post("/next-sitting", async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const body = req.body || {};
    const patientId = Number(body.patientId ?? body.patient_id);
    const nextDate = String(body.date ?? body.Date ?? "").trim();
    const nextTime = String(body.time ?? body.Time ?? "").trim();

    if (!Number.isInteger(patientId) || patientId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Valid patient_id is required to book next sitting."
      });
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(nextDate) || !nextTime) {
      return res.status(400).json({
        success: false,
        message: "Valid date (YYYY-MM-DD) and time slot are required."
      });
    }

    await conn.beginTransaction();

    const [existingRows] = await conn.query(
      `SELECT Sitting
       FROM wave.appointments
       WHERE Patient_id = ?
       FOR UPDATE`,
      [patientId]
    );

    const maxExistingSittingNum = existingRows.reduce((maxVal, row) => {
      const raw = String(row.Sitting ?? "");
      const match = raw.match(/\d+/);
      const parsedNum = match ? Number(match[0]) : 0;
      return Number.isFinite(parsedNum) && parsedNum > maxVal ? parsedNum : maxVal;
    }, 1);

    const nextSittingNum =
      existingRows.length === 0
        ? 2
        : Math.max(maxExistingSittingNum + 1, existingRows.length + 1);

    const nextSittingLabel = `Sitting ${nextSittingNum}`;

    const [insertResult] = await conn.execute(
      `INSERT INTO wave.appointments (Sitting, Patient_id, Time, Date, Status)
       VALUES (?, ?, ?, ?, 'Pending')`,
      [nextSittingLabel, patientId, nextTime, nextDate]
    );

    await conn.commit();

    return res.status(201).json({
      success: true,
      message: `${nextSittingLabel} booked successfully.`,
      sitting: nextSittingLabel,
      sittingNumber: nextSittingNum,
      patientId,
      patient_id: patientId,
      date: nextDate,
      time: nextTime,
      appointment_id: insertResult.insertId
    });
  } catch (error) {
    await conn.rollback().catch(() => {});
    next(error);
  } finally {
    conn.release();
  }
});


module.exports = router;