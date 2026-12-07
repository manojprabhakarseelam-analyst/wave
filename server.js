/**
 * Wave Dental Studio - Node.js Express Server
 * Serves the main home page on '/', admin portal on '/admin', 
 * and handles secure Nodemailer OTP authentication APIs.


const express = require('express');
const path = require('path');
const nodemailer = require('nodemailer');
const cors = require('cors');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 8000;

// Middleware
app.use(express.json());
app.use(cors());

// Serve static files from the current directory
app.use(express.static(path.join(__dirname)));

// ==========================================
// AUTHENTICATION & NODEMAILER CONFIGURATION
// ==========================================

// Temporary in-memory OTP storage (In production, consider using Redis or a database)
const otpStore = new Map();
const AUTHORIZED_ADMIN_EMAIL = "seelammanojprabhakar@gmail.com";

// Configure Nodemailer Transporter using environment variables
const transporter = nodemailer.createTransport({
    service: 'gmail', // or your chosen email service/SMTP host
    auth: {
        user: process.env.SMTP_USER, // e.g., your-email@gmail.com
        pass: process.env.SMTP_PASS  // e.g., your Gmail App Password
    }
});

/**
 * API Endpoint: Send 6-Digit OTP Email
 * POST /api/admin/send-otp
 
app.post('/api/admin/send-otp', async (req, res) => {
    const { email } = req.body;

    if (!email || email.toLowerCase().trim() !== AUTHORIZED_ADMIN_EMAIL) {
        return res.status(403).json({ success: false, message: 'Unauthorized admin email address.' });
    }

    // Generate secure 6-digit OTP
    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const expiresAt = Date.now() + 5 * 60 * 1000; // Valid for 5 minutes

    otpStore.set(email.toLowerCase(), { otp, expiresAt });

    // HTML Email Styling
  const mailOptions = {
    from: '"Wave Dental Studio Security" <no-reply@wavedentalvizag.com>',
    to: email,
    subject: '🔐 Admin Access Verification Code - Wave Dental Studio',
    html: `
        <div style="font-family: Arial, sans-serif; background-color: #061c14; padding: 30px; color: #ffffff; border-radius: 12px; text-align: center;">
            <!-- Embedded Logo Using CID -->
            <div style="margin-bottom: 20px; text-align: center;">
                <img src="cid:wavedentalogo" alt="Wave Dental Studio W Logo" width="90" height="90" style="width: 70px; height: 70px; border-radius: 14px; object-fit: cover; display: inline-block;">
            </div>

            <div style="background: #09291e; padding: 25px; border-radius: 10px; border: 1px solid #38bdf8; text-align: center;">
                <h3 style="margin-top: 0; color: #ffffff;">Admin Portal Login Verification</h3>
                <p style="color: #cbd5e1; font-size: 14px;">Your 6-digit security code for portal authentication is:</p>
                <div style="font-size: 32px; font-weight: bold; letter-spacing: 6px; color: #5eead4; margin: 20px 0; background: #061c14; padding: 12px; border-radius: 8px;">
                    ${otp}
                </div>
                <p style="color: #94a3b8; font-size: 12px;">This code will expire in 5 minutes. If you did not request this code, please secure your credentials immediately.</p>
            </div>
        </div>
    `,
    attachments: [
        {
            filename: 'Wave Dental Studio Logo.png',
            path: path.join(__dirname, 'Wave Dental Studio Logo.png'),
            cid: 'wavedentalogo' // Matches the cid in src="cid:wavedentalogo"
        }
    ]
};

    try {
        await transporter.sendMail(mailOptions);
        res.json({ success: true, message: 'OTP sent successfully to email.' });
    } catch (error) {
        console.error('Error sending OTP email:', error);
        res.status(500).json({ success: false, message: 'Failed to send OTP email. Check SMTP settings.' });
    }
});

/**
 * API Endpoint: Verify OTP Code
 * POST /api/admin/verify-otp
 
app.post('/api/admin/verify-otp', (req, res) => {
    const { email, otp } = req.body;
    
    if (!email || !otp) {
        return res.status(400).json({ success: false, message: 'Email and OTP are required.' });
    }

    const record = otpStore.get(email.toLowerCase());

    if (!record) {
        return res.status(400).json({ success: false, message: 'No active OTP found. Please request a new one.' });
    }

    if (Date.now() > record.expiresAt) {
        otpStore.delete(email.toLowerCase());
        return res.status(400).json({ success: false, message: 'OTP has expired. Request a new code.' });
    }

    if (record.otp === otp.trim()) {
        otpStore.delete(email.toLowerCase()); // Clear OTP once successfully verified
        return res.json({ success: true, message: 'OTP verified successfully.' });
    } else {
        return res.status(400).json({ success: false, message: 'Invalid OTP code entered.' });
    }
});



// Add this below your OTP routes in server.js

const WHATSAPP_PHONE_NUMBER_ID = process.env.WHATSAPP_PHONE_NUMBER_ID || '1474982872364907';
const WHATSAPP_TOKEN = process.env.WHATSAPP_TOKEN;
const WHATSAPP_API_VERSION = process.env.WHATSAPP_API_VERSION || 'v25.0';

function normalizeIndianWhatsAppPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return digits;
  return digits;
}

async function sendAppointmentWhatsApp({ name, phone, service, dentist, date, time, notes }) {
  if (!WHATSAPP_TOKEN) {
    throw new Error('Missing WHATSAPP_TOKEN in environment variables.');
  }

  const toPhone = normalizeIndianWhatsAppPhone(phone);
  if (!/^91\d{10}$/.test(toPhone)) {
    throw new Error('Invalid 10-digit phone number for WhatsApp.');
  }

  const url = `https://graph.facebook.com/${WHATSAPP_API_VERSION}/${WHATSAPP_PHONE_NUMBER_ID}/messages`;

  // Option A: Template message (recommended for initiating messages / test number)
  // Replace "hello_world" with your approved appointment template name when ready.
  const payload = {
    messaging_product: 'whatsapp',
    to: toPhone,
    type: 'template',
    template: {
      name: 'hello_world',
      language: { code: 'en_US' }
    }
  };

  // Option B: Free-form text message (works inside an active 24h customer-service window)
  // const payload = {
  //   messaging_product: 'whatsapp',
  //   to: toPhone,
  //   type: 'text',
  //   text: {
  //     preview_url: false,
  //     body: `Hello ${name}, your appointment request at Wave Dental Studio is received!\n\n` +
  //           `• Service: ${service}\n` +
  //           `• Dentist: ${dentist}\n` +
  //           `• Date: ${date}\n` +
  //           `• Time: ${time}` +
  //           (notes ? `\n• Notes: ${notes}` : '') +
  //           `\n\nLocation: Dutt Island, Siripuram Junction, Visakhapatnam.`
  //   }
  // };

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${WHATSAPP_TOKEN}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload)
  });

  const data = await response.json();
  if (!response.ok) {
    console.error('Meta WhatsApp API Error:', data);
    throw new Error(data?.error?.message || 'Failed to send WhatsApp message');
  }

  return data;
}

/**
 * API Endpoint: Book Appointment & Send WhatsApp Confirmation
 * POST /api/appointments/book
 
app.post('/api/appointments/book', async (req, res) => {
  const { name, phone, dentist, service, date, time, notes } = req.body || {};

  const cleanName = String(name || '').trim();
  const cleanPhone = String(phone || '').replace(/\D/g, '');
  const cleanDate = String(date || '').trim();

  if (!cleanName) {
    return res.status(400).json({ success: false, message: 'Please enter your full name before confirming.' });
  }
  if (cleanPhone.length !== 10) {
    return res.status(400).json({ success: false, message: 'number must be 10 digits' });
  }
  if (!cleanDate) {
    return res.status(400).json({ success: false, message: 'Please select a preferred appointment date.' });
  }

  // TODO: Save appointment to your database / admin store here if needed

  try {
    const waResult = await sendAppointmentWhatsApp({
      name: cleanName,
      phone: cleanPhone,
      dentist: dentist || 'First Available Dentist',
      service: service || 'Teeth Cleaning & Scaling',
      date: cleanDate,
      time: time || 'Morning (8:30 AM – 11:30 AM)',
      notes: String(notes || '').trim()
    });

    return res.json({
      success: true,
      message: 'Appointment booked and WhatsApp confirmation sent.',
      whatsappMessageId: waResult?.messages?.[0]?.id || null
    });
  } catch (error) {
    // Still let the booking succeed if WhatsApp fails, while surfacing status cleanly
    console.error('Booking WhatsApp notification error:', error.message);
    return res.json({
      success: true,
      whatsappSent: false,
      whatsappError: error.message,
      message: 'Appointment request received, though WhatsApp delivery could not be completed.'
    });
  }
});
// ==========================================
// PAGE ROUTES
// ==========================================

/**
 * Route: Main Home Page
 * Endpoint: GET /

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'ind.html'), (err) => {
        if (err) {
            res.status(404).send('ind.html not found');
        }
    });
});

/**
 * Route: Secure Admin Portal
 * Endpoint: GET /admin
 
app.get('/admin', (req, res) => {
    res.sendFile(path.join(__dirname,'public', 'ad.html'), (err) => {
        if (err) {
            res.status(404).send('admin.html not found');
        }
    });
});

// Start the Express server
app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server is running successfully!`);
    console.log(`- Home Page: http://localhost:${PORT}/`);
    console.log(`- Admin Portal: http://localhost:${PORT}/admin`);
}); */


 
const express = require('express');
const path = require('path');
const nodemailer = require('nodemailer');
const cors = require('cors');
const crypto = require('crypto');
const axios = require('axios');

require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 8000;

// Database connection
const db = require('./config/db');

// Billing system API routes
const patientRoutes = require('./routes/patientRoutes');
const treatmentRoutes = require('./routes/treatmentRoutes');
const appointmentRoutes = require('./routes/appointmentRoutes');
const billRoutes = require('./routes/billRoutes');
const paymentRoutes = require('./routes/paymentRoutes');

// -------------------- MIDDLEWARE --------------------

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cors());

// Serve website files from public folder
app.use(express.static(path.join(__dirname, 'public')));

// -------------------- EMAIL CONFIGURATION --------------------

const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS
    }
});

// -------------------- ADMIN OTP SYSTEM --------------------

const otpStore = new Map();

const ADMIN_EMAIL = 'seelammanojprabhakar@gmail.com';

// Send OTP
app.post('/api/admin/send-otp', async (req, res) => {
    try {
        const { email } = req.body;
    
        if (!email || email.toLowerCase() !== ADMIN_EMAIL.toLowerCase()) {
            return res.status(403).json({
                success: false,
                message: 'Unauthorized email'
            });
        }

        const otp = crypto.randomInt(100000, 1000000).toString();

        otpStore.set(email.toLowerCase(), {
            otp,
            expiresAt: Date.now() + 5 * 60 * 1000
        });

        await transporter.sendMail({
            from: process.env.SMTP_USER,
            to: email,
            subject: 'Wave Dental Studio - Admin Login OTP',
            text: `Your login OTP is ${otp}. It is valid for 5 minutes.`
        });

        res.json({
            success: true,
            message: 'OTP sent successfully'
        });

    } catch (error) {
        console.error('OTP sending error:', error);

        res.status(500).json({
            success: false,
            message: 'Failed to send OTP'
        });
    }
});

// Verify OTP
app.post('/api/admin/verify-otp', (req, res) => {
    const { email, otp } = req.body;

    if (!email || !otp) {
        return res.status(400).json({
            success: false,
            message: 'Email and OTP are required'
        });
    }

    const key = email.toLowerCase();
    const storedData = otpStore.get(key);

    if (!storedData) {
        return res.status(400).json({
            success: false,
            message: 'OTP not found or expired'
        });
    }

    if (Date.now() > storedData.expiresAt) {
        otpStore.delete(key);

        return res.status(400).json({
            success: false,
            message: 'OTP expired'
        });
    }

    if (storedData.otp !== String(otp)) {
        return res.status(400).json({
            success: false,
            message: 'Invalid OTP'
        });
    }

    otpStore.delete(key);

    res.json({
        success: true,
        message: 'Admin login successful'
    });
});



// -------------------- PUBLIC APPOINTMENT BOOKING --------------------

// This keeps your existing website booking endpoint.
// It sends a WhatsApp notification.
// Database saving can be added to this endpoint separately.
app.post('/api/appointments/book', async (req, res) => {
    try {
        const {
            name,
            phone,
            date,
            time,
            treatment
        } = req.body;

        if (!name || !phone || !date) {
            return res.status(400).json({
                success: false,
                message: 'Name, phone number and date are required'
            });
        }

        if (!/^\d{10}$/.test(String(phone))) {
            return res.status(400).json({
                success: false,
                message: 'Please enter a valid 10-digit phone number'
            });
        }

        const appointment = {
            name,
            phone: `91${phone}`,
            date,
            time,
            treatment
        };

        let whatsappSent = false;

        try {
            await sendAppointmentWhatsApp(appointment);
            whatsappSent = true;
        } catch (whatsappError) {
            console.error('WhatsApp notification could not be sent');
        }

        res.json({
            success: true,
            message: 'Appointment request received',
            whatsappSent
        });

    } catch (error) {
        console.error('Appointment booking error:', error);

        res.status(500).json({
            success: false,
            message: 'Unable to process appointment request'
        });
    }
});

// -------------------- BILLING SYSTEM API ROUTES --------------------

app.use('/api/patients', patientRoutes);

app.use('/api/treatments', treatmentRoutes);

// This router handles billing-system appointment endpoints.
// Your public booking endpoint above remains available at /book.
app.use('/api/admin/appointments', appointmentRoutes);

app.use('/api/admin/bills', billRoutes);

app.use('/api/payments', paymentRoutes);

// -------------------- WEBSITE PAGE ROUTES --------------------

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'ind.html'), (err) => {
        if (err) {
            res.status(404).send('ind.html not found');
        }
    });
});

app.get('/admin', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'ad.html'));
});

// -------------------- HEALTH CHECK --------------------

app.get('/api/health', (req, res) => {
    res.json({
        success: true,
        message: 'Wave Dental Studio server is running'
    });
});

// -------------------- ERROR HANDLER --------------------

app.use((err, req, res, next) => {
    console.error('Server error:', err);

    res.status(500).json({
        success: false,
        message: 'Internal server error'
    });
});

// -------------------- START SERVER --------------------

app.listen(PORT, '0.0.0.0', () => {
    console.log(`Wave Dental Studio server running on port ${PORT}`);
});
