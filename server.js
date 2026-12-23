const path = require('path');
const express = require('express');
const cors = require('cors');
require('dotenv').config();

const { pool, initializeDatabase } = require('./db');

const app = express();
const PORT = Number(process.env.PORT) || 3000;

const GEAR_PRICES = {
  Ball: 100,
  Bibs: 150,
  'Water crate': 200,
};

const SPORT_META = {
  Football: { icon: '⚽', type: 'football' },
  Cricket: { icon: '🏏', type: 'cricket' },
  Pickleball: { icon: '🏓', type: 'pickle' },
  Badminton: { icon: '🏸', type: 'badminton' },
};

app.use(cors());
app.use(express.json({ limit: '1mb' }));

// Helper mappers
function mapFacility(row) {
  return {
    id: Number(row.id),
    name: row.name,
    sport: row.sport,
    area: row.area,
    price: Number(row.price),
    icon: row.icon,
    type: row.type,
  };
}

function mapBooking(row) {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    email: row.email || '',
    facility: row.facility_name,
    facilityId: Number(row.facility_id),
    sport: row.sport,
    date: row.booking_date,
    startHour: Number(row.start_hour),
    endHour: Number(row.end_hour),
    duration: Number(row.duration),
    amount: Number(row.amount),
    extras: Array.isArray(row.extras) ? row.extras : [],
    payment: row.payment,
    method: row.method,
    status: row.status,
    created: row.created_at ? new Date(row.created_at).getTime() : Date.now(),
  };
}

function mapSettings(row) {
  return {
    name: row.name,
    location: row.location || '',
    phone: row.phone || '',
    open: row.open_time || '06:00',
    close: row.close_time || '23:00',
  };
}

function todayIsoLocal() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
}

function isValidDateStr(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s || ''))) return false;
  const d = new Date(s + 'T00:00:00');
  if (Number.isNaN(d.getTime())) return false;
  const check = new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
  return check === s;
}

function happyHourDiscount(pricePerHour, dateStr, duration, endHour) {
  if (endHour > 16) return 0;
  const day = new Date(dateStr + 'T00:00:00').getDay();
  return day > 0 && day < 6 ? Math.round(pricePerHour * duration * 0.2) : 0;
}

async function upsertCustomer(client, { name, phone, email }) {
  const cleanEmail = String(email || '').trim();
  const res = await client.query(
    `INSERT INTO customers (name, phone, email, updated_at)
     VALUES ($1, $2, $3, NOW())
     ON CONFLICT (phone) DO UPDATE SET
       name = EXCLUDED.name,
       email = CASE WHEN EXCLUDED.email <> '' THEN EXCLUDED.email ELSE customers.email END,
       updated_at = NOW()
     RETURNING id`,
    [name, phone, cleanEmail]
  );
  return res.rows[0].id;
}

const BOOKING_SELECT = `
  SELECT
    id, name, phone, email,
    facility_id, facility_name, sport,
    to_char(booking_date, 'YYYY-MM-DD') AS booking_date,
    start_hour, end_hour, duration, amount,
    extras, payment, method, status, created_at
  FROM bookings
`;

// ---------- Health ----------
app.get('/api/health', async (_req, res) => {
  try {
    const r = await pool.query('SELECT NOW() AS now');
    res.json({ ok: true, db: 'connected', time: r.rows[0].now });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ---------- Facilities ----------
app.get('/api/facilities', async (req, res, next) => {
  try {
    const sport = String(req.query.sport || '').trim();
    const result = sport
      ? await pool.query(
          'SELECT * FROM facilities WHERE sport = $1 ORDER BY id ASC',
          [sport]
        )
      : await pool.query('SELECT * FROM facilities ORDER BY id ASC');
    res.json(result.rows.map(mapFacility));
  } catch (err) {
    next(err);
  }
});

app.post('/api/facilities', async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim();
    const sport = String(req.body.sport || '').trim();
    const area = String(req.body.area || 'Pune').trim() || 'Pune';
    const price = Math.round(Number(req.body.price));

    if (!name) return res.status(400).json({ error: 'Facility name is required.' });
    if (!sport) return res.status(400).json({ error: 'Sport is required.' });
    if (!Number.isFinite(price) || price < 1) {
      return res.status(400).json({ error: 'Enter a valid hourly price.' });
    }

    const meta = SPORT_META[sport] || { icon: '🏟️', type: sport.toLowerCase() };
    const icon = String(req.body.icon || meta.icon).trim() || meta.icon;
    const type = String(req.body.type || meta.type).trim() || meta.type;

    const result = await pool.query(
      `INSERT INTO facilities (name, sport, area, price, icon, type)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [name, sport, area, price, icon, type]
    );
    res.status(201).json(mapFacility(result.rows[0]));
  } catch (err) {
    next(err);
  }
});

app.put('/api/facilities/pricing', async (req, res, next) => {
  const items = Array.isArray(req.body.items) ? req.body.items : [];
  if (!items.length) {
    return res.status(400).json({ error: 'No pricing items provided.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const item of items) {
      const id = Number(item.id);
      const price = Math.round(Number(item.price));
      if (!Number.isInteger(id) || id < 1 || !Number.isFinite(price) || price < 1) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Invalid facility id or price.' });
      }
      await client.query(
        'UPDATE facilities SET price = $1, updated_at = NOW() WHERE id = $2',
        [price, id]
      );
    }
    const updated = await client.query('SELECT * FROM facilities ORDER BY id ASC');
    await client.query('COMMIT');
    res.json(updated.rows.map(mapFacility));
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

app.put('/api/facilities/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) {
      return res.status(400).json({ error: 'Invalid facility id.' });
    }
    const existing = await pool.query('SELECT * FROM facilities WHERE id = $1', [id]);
    if (!existing.rowCount) {
      return res.status(404).json({ error: 'Facility not found.' });
    }
    const cur = existing.rows[0];
    const name = req.body.name !== undefined ? String(req.body.name).trim() : cur.name;
    const sport = req.body.sport !== undefined ? String(req.body.sport).trim() : cur.sport;
    const area = req.body.area !== undefined ? String(req.body.area).trim() : cur.area;
    const price = req.body.price !== undefined ? Math.round(Number(req.body.price)) : Number(cur.price);

    if (!name || !sport || !Number.isFinite(price) || price < 1) {
      return res.status(400).json({ error: 'Invalid facility details.' });
    }
    const meta = SPORT_META[sport] || { icon: cur.icon, type: sport.toLowerCase() };
    const icon = req.body.icon !== undefined ? String(req.body.icon).trim() : (sport !== cur.sport ? meta.icon : cur.icon);
    const type = req.body.type !== undefined ? String(req.body.type).trim() : (sport !== cur.sport ? meta.type : cur.type);

    const updated = await pool.query(
      `UPDATE facilities
       SET name = $1, sport = $2, area = $3, price = $4, icon = $5, type = $6, updated_at = NOW()
       WHERE id = $7
       RETURNING *`,
      [name, sport, area, price, icon, type, id]
    );
    res.json(mapFacility(updated.rows[0]));
  } catch (err) {
    next(err);
  }
});

app.delete('/api/facilities/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) {
      return res.status(400).json({ error: 'Invalid facility id.' });
    }
    const deleted = await pool.query(
      'DELETE FROM facilities WHERE id = $1 RETURNING id',
      [id]
    );
    if (!deleted.rowCount) {
      return res.status(404).json({ error: 'Facility not found.' });
    }
    res.json({ deleted: id });
  } catch (err) {
    if (err.code === '23503') {
      return res.status(409).json({
        error: 'Cannot delete this facility because it has existing bookings.',
      });
    }
    next(err);
  }
});

// ---------- Bookings ----------
app.get('/api/bookings', async (req, res, next) => {
  try {
    const clauses = [];
    const params = [];

    if (req.query.date && isValidDateStr(req.query.date)) {
      params.push(req.query.date);
      clauses.push(`booking_date = $${params.length}`);
    }
    if (req.query.month && /^\d{4}-\d{2}$/.test(String(req.query.month))) {
      params.push(`${req.query.month}%`);
      clauses.push(`to_char(booking_date, 'YYYY-MM-DD') LIKE $${params.length}`);
    }
    if (req.query.facilityId) {
      const fId = Number(req.query.facilityId);
      if (Number.isInteger(fId)) {
        params.push(fId);
        clauses.push(`facility_id = $${params.length}`);
      }
    }
    if (req.query.sport) {
      params.push(String(req.query.sport).trim());
      clauses.push(`sport = $${params.length}`);
    }
    if (req.query.payment && ['online', 'cash', 'pending'].includes(String(req.query.payment))) {
      params.push(String(req.query.payment));
      clauses.push(`method = $${params.length}`);
    }
    if (req.query.search) {
      const q = `%${String(req.query.search).trim().toLowerCase()}%`;
      params.push(q);
      clauses.push(
        `(LOWER(id) LIKE $${params.length} OR LOWER(name) LIKE $${params.length} OR phone LIKE $${params.length} OR to_char(booking_date, 'YYYY-MM-DD') LIKE $${params.length})`
      );
    }

    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const result = await pool.query(
      `${BOOKING_SELECT} ${where} ORDER BY created_at DESC, id DESC`,
      params
    );
    res.json(result.rows.map(mapBooking));
  } catch (err) {
    next(err);
  }
});

app.get('/api/bookings/:id', async (req, res, next) => {
  try {
    const result = await pool.query(`${BOOKING_SELECT} WHERE id = $1`, [req.params.id]);
    if (!result.rowCount) {
      return res.status(404).json({ error: 'Booking not found.' });
    }
    res.json(mapBooking(result.rows[0]));
  } catch (err) {
    next(err);
  }
});

// Customer booking (and owner walk-in)
app.post('/api/bookings', async (req, res, next) => {
  const facilityId = Number(req.body.facilityId);
  const name = String(req.body.name || '').trim();
  const phone = String(req.body.phone || '').trim();
  const email = String(req.body.email || '').trim();
  const date = String(req.body.date || '').trim();
  const startHour = Number(req.body.startHour);
  const endHour =
    req.body.endHour !== undefined
      ? Number(req.body.endHour)
      : startHour + Number(req.body.duration);
  const duration = endHour - startHour;
  const payment = req.body.payment === 'venue' ? 'venue' : req.body.payment === 'cash' ? 'cash' : 'online';
  const isWalkIn = Boolean(req.body.isWalkIn);
  const rawExtras = Array.isArray(req.body.extras) ? req.body.extras : [];
  const validExtras = [...new Set(rawExtras.filter((e) => Object.prototype.hasOwnProperty.call(GEAR_PRICES, e)))];

  if (!Number.isInteger(facilityId) || facilityId < 1) {
    return res.status(400).json({ error: 'Please select a valid facility.' });
  }
  if (!name || !/^[0-9]{10}$/.test(phone)) {
    return res.status(400).json({ error: 'Enter your name and a valid 10-digit mobile number.' });
  }
  if (!isValidDateStr(date)) {
    return res.status(400).json({ error: 'Please choose a valid date.' });
  }
  if (!isWalkIn && date < todayIsoLocal()) {
    return res.status(400).json({ error: 'Choose today or a future date.' });
  }
  if (
    !Number.isInteger(startHour) ||
    !Number.isInteger(endHour) ||
    startHour < 6 ||
    endHour > 23 ||
    duration < 1
  ) {
    return res.status(400).json({ error: 'Invalid time slot selected.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Serialize bookings for this facility to prevent double-booking race conditions
    const facRes = await client.query(
      'SELECT * FROM facilities WHERE id = $1 FOR UPDATE',
      [facilityId]
    );
    if (!facRes.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Selected facility not found.' });
    }
    const facility = facRes.rows[0];

    const conflict = await client.query(
      `SELECT id FROM bookings
       WHERE facility_id = $1
         AND booking_date = $2::date
         AND start_hour < $4
         AND end_hour > $3
       LIMIT 1`,
      [facilityId, date, startHour, endHour]
    );
    if (conflict.rowCount > 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        error: 'Sorry, this slot was just booked. Please choose another.',
      });
    }

    const baseCourt = Number(facility.price) * duration;
    const discount = isWalkIn ? 0 : happyHourDiscount(Number(facility.price), date, duration, endHour);
    const extrasTotal = validExtras.reduce((sum, g) => sum + GEAR_PRICES[g], 0);
    const amount = Math.max(0, baseCourt - discount + extrasTotal);

    const method = payment === 'venue' ? 'pending' : payment === 'cash' ? 'cash' : 'online';
    const status =
      payment === 'venue'
        ? 'Pay at venue'
        : payment === 'cash'
          ? 'Paid (Cash)'
          : 'Paid (demo)';

    const customerId = await upsertCustomer(client, { name, phone, email });

    const insertRes = await client.query(
      `INSERT INTO bookings (
         customer_id, name, phone, email,
         facility_id, facility_name, sport,
         booking_date, start_hour, end_hour,
         amount, extras, payment, method, status
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8::date,$9,$10,$11,$12::jsonb,$13,$14,$15)
       RETURNING
         id, name, phone, email,
         facility_id, facility_name, sport,
         to_char(booking_date, 'YYYY-MM-DD') AS booking_date,
         start_hour, end_hour, duration, amount,
         extras, payment, method, status, created_at`,
      [
        customerId,
        name,
        phone,
        email,
        facility.id,
        facility.name,
        facility.sport,
        date,
        startHour,
        endHour,
        amount,
        JSON.stringify(validExtras),
        payment,
        method,
        status,
      ]
    );

    await client.query('COMMIT');
    res.status(201).json(mapBooking(insertRes.rows[0]));
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

// Owner slot board booking (supports multiple hours grouped into contiguous blocks)
app.post('/api/bookings/owner', async (req, res, next) => {
  const facilityId = Number(req.body.facilityId);
  const name = String(req.body.name || '').trim();
  const phone = String(req.body.phone || '').trim();
  const email = String(req.body.email || '').trim();
  const date = String(req.body.date || '').trim();
  const rawHours = Array.isArray(req.body.hours) ? req.body.hours : [];
  const hours = [...new Set(rawHours.map(Number))].sort((a, b) => a - b);
  const paid = Boolean(req.body.paid);
  const mode = ['UPI', 'Cash', 'Card'].includes(String(req.body.mode)) ? String(req.body.mode) : 'UPI';
  const requestedDiscount = Math.max(0, Math.round(Number(req.body.discount) || 0));

  if (!Number.isInteger(facilityId) || facilityId < 1 || !hours.length) {
    return res.status(400).json({ error: 'Choose at least one free slot.' });
  }
  if (hours.some((h) => !Number.isInteger(h) || h < 6 || h > 22)) {
    return res.status(400).json({ error: 'Invalid hour selected.' });
  }
  if (!name || !/^[0-9]{10}$/.test(phone)) {
    return res.status(400).json({ error: 'Enter the name and a 10-digit mobile number.' });
  }
  if (!isValidDateStr(date)) {
    return res.status(400).json({ error: 'Invalid booking date.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const facRes = await client.query(
      'SELECT * FROM facilities WHERE id = $1 FOR UPDATE',
      [facilityId]
    );
    if (!facRes.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Facility not found.' });
    }
    const facility = facRes.rows[0];

    // Check overlap for every requested hour
    const blocks = [];
    for (const h of hours) {
      const last = blocks[blocks.length - 1];
      if (last && last[1] === h) last[1] += 1;
      else blocks.push([h, h + 1]);
    }

    for (const [s, e] of blocks) {
      const conflict = await client.query(
        `SELECT id FROM bookings
         WHERE facility_id = $1
           AND booking_date = $2::date
           AND start_hour < $4
           AND end_hour > $3
         LIMIT 1`,
        [facilityId, date, s, e]
      );
      if (conflict.rowCount > 0) {
        await client.query('ROLLBACK');
        return res.status(409).json({
          error: 'One of those slots is already booked.',
        });
      }
    }

    const grossTotal = Number(facility.price) * hours.length;
    let remainingDiscount = Math.min(grossTotal, requestedDiscount);
    const method = paid ? (mode === 'Cash' ? 'cash' : 'online') : 'pending';
    const payment = paid ? method : 'venue';
    const status = paid ? `Paid (${mode})` : 'Pending';

    const customerId = await upsertCustomer(client, { name, phone, email });
    const created = [];

    for (const [s, e] of blocks) {
      const blockGross = Number(facility.price) * (e - s);
      const cut = Math.min(remainingDiscount, blockGross);
      remainingDiscount -= cut;
      const amount = blockGross - cut;

      const insertRes = await client.query(
        `INSERT INTO bookings (
           customer_id, name, phone, email,
           facility_id, facility_name, sport,
           booking_date, start_hour, end_hour,
           amount, extras, payment, method, status
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::date,$9,$10,$11,'[]'::jsonb,$12,$13,$14)
         RETURNING
           id, name, phone, email,
           facility_id, facility_name, sport,
           to_char(booking_date, 'YYYY-MM-DD') AS booking_date,
           start_hour, end_hour, duration, amount,
           extras, payment, method, status, created_at`,
        [
          customerId,
          name,
          phone,
          email,
          facility.id,
          facility.name,
          facility.sport,
          date,
          s,
          e,
          amount,
          payment,
          method,
          status,
        ]
      );
      created.push(mapBooking(insertRes.rows[0]));
    }

    await client.query('COMMIT');
    res.status(201).json(created);
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

// Mark pending booking as paid
app.patch('/api/bookings/:id/pay', async (req, res, next) => {
  try {
    const method = req.body.method === 'cash' ? 'cash' : req.body.method === 'online' ? 'online' : null;
    if (!method) {
      return res.status(400).json({ error: 'Method must be "cash" or "online".' });
    }
    const status = method === 'cash' ? 'Paid (Cash)' : 'Paid (Online)';

    const result = await pool.query(
      `UPDATE bookings
       SET method = $1, payment = $1, status = $2
       WHERE id = $3
       RETURNING
         id, name, phone, email,
         facility_id, facility_name, sport,
         to_char(booking_date, 'YYYY-MM-DD') AS booking_date,
         start_hour, end_hour, duration, amount,
         extras, payment, method, status, created_at`,
      [method, status, req.params.id]
    );
    if (!result.rowCount) {
      return res.status(404).json({ error: 'Booking not found.' });
    }
    res.json(mapBooking(result.rows[0]));
  } catch (err) {
    next(err);
  }
});

// Cancel (delete) booking
app.delete('/api/bookings/:id', async (req, res, next) => {
  try {
    const result = await pool.query(
      'DELETE FROM bookings WHERE id = $1 RETURNING id',
      [req.params.id]
    );
    if (!result.rowCount) {
      return res.status(404).json({ error: 'Booking not found.' });
    }
    res.json({ deleted: result.rows[0].id });
  } catch (err) {
    next(err);
  }
});

// ---------- Customers ----------
app.get('/api/customers', async (req, res, next) => {
  try {
    const search = String(req.query.search || '').trim().toLowerCase();
    const params = [];
    let where = '';
    if (search) {
      params.push(`%${search}%`);
      where = `WHERE LOWER(b.name) LIKE $1 OR b.phone LIKE $1 OR LOWER(COALESCE(b.email, '')) LIKE $1`;
    }

    const result = await pool.query(
      `SELECT
         b.phone,
         (ARRAY_AGG(b.name ORDER BY b.created_at DESC))[1] AS name,
         COALESCE(MAX(NULLIF(b.email, '')), '') AS email,
         COUNT(*)::int AS count,
         COALESCE(SUM(b.amount), 0)::int AS spent
       FROM bookings b
       ${where}
       GROUP BY b.phone
       ORDER BY spent DESC, name ASC`,
      params
    );
    res.json(result.rows);
  } catch (err) {
    next(err);
  }
});

// ---------- Settings ----------
app.get('/api/settings', async (_req, res, next) => {
  try {
    const result = await pool.query('SELECT * FROM settings WHERE id = 1');
    if (!result.rowCount) {
      return res.json({
        name: 'PlaySlot Demo Arena',
        location: 'Pune, Maharashtra',
        phone: '020 4000 1234',
        open: '06:00',
        close: '23:00',
      });
    }
    res.json(mapSettings(result.rows[0]));
  } catch (err) {
    next(err);
  }
});

app.put('/api/settings', async (req, res, next) => {
  try {
    const name = String(req.body.name || 'PlaySlot Demo Arena').trim() || 'PlaySlot Demo Arena';
    const location = String(req.body.location || '').trim();
    const phone = String(req.body.phone || '').trim();
    const open = String(req.body.open || '06:00').trim() || '06:00';
    const close = String(req.body.close || '23:00').trim() || '23:00';

    const result = await pool.query(
      `INSERT INTO settings (id, name, location, phone, open_time, close_time, updated_at)
       VALUES (1, $1, $2, $3, $4, $5, NOW())
       ON CONFLICT (id) DO UPDATE SET
         name = EXCLUDED.name,
         location = EXCLUDED.location,
         phone = EXCLUDED.phone,
         open_time = EXCLUDED.open_time,
         close_time = EXCLUDED.close_time,
         updated_at = NOW()
       RETURNING *`,
      [name, location, phone, open, close]
    );
    res.json(mapSettings(result.rows[0]));
  } catch (err) {
    next(err);
  }
});

// ---------- Reports ----------
app.get('/api/reports/summary', async (_req, res, next) => {
  try {
    const today = todayIsoLocal();
    const result = await pool.query(
      `SELECT
         COUNT(*)::int AS total_bookings,
         COALESCE(SUM(amount), 0)::int AS total_revenue,
         COUNT(DISTINCT phone)::int AS unique_customers,
         COUNT(*) FILTER (WHERE method = 'cash')::int AS cash_count,
         COALESCE(SUM(amount) FILTER (WHERE method = 'cash'), 0)::int AS cash_amount,
         COUNT(*) FILTER (WHERE method = 'online')::int AS online_count,
         COALESCE(SUM(amount) FILTER (WHERE method = 'online'), 0)::int AS online_amount,
         COUNT(*) FILTER (WHERE method = 'pending')::int AS pending_count,
         COALESCE(SUM(amount) FILTER (WHERE method = 'pending'), 0)::int AS pending_amount,
         COUNT(*) FILTER (WHERE booking_date = $1::date)::int AS today_bookings,
         COALESCE(SUM(amount) FILTER (WHERE booking_date = $1::date), 0)::int AS today_revenue,
         COUNT(*) FILTER (WHERE booking_date = $1::date AND method = 'cash')::int AS today_cash_count,
         COALESCE(SUM(amount) FILTER (WHERE booking_date = $1::date AND method = 'cash'), 0)::int AS today_cash_amount,
         COUNT(*) FILTER (WHERE booking_date = $1::date AND method = 'online')::int AS today_online_count,
         COALESCE(SUM(amount) FILTER (WHERE booking_date = $1::date AND method = 'online'), 0)::int AS today_online_amount,
         COUNT(*) FILTER (WHERE booking_date = $1::date AND method = 'pending')::int AS today_pending_count,
         COALESCE(SUM(amount) FILTER (WHERE booking_date = $1::date AND method = 'pending'), 0)::int AS today_pending_amount
       FROM bookings`,
      [today]
    );
    res.json({ date: today, ...result.rows[0] });
  } catch (err) {
    next(err);
  }
});

app.get('/api/reports/monthly', async (req, res, next) => {
  try {
    const month = /^\d{4}-\d{2}$/.test(String(req.query.month || ''))
      ? String(req.query.month)
      : todayIsoLocal().slice(0, 7);

    const rowsRes = await pool.query(
      `${BOOKING_SELECT}
       WHERE to_char(booking_date, 'YYYY-MM') = $1
       ORDER BY booking_date ASC, start_hour ASC`,
      [month]
    );
    const bookings = rowsRes.rows.map(mapBooking);

    const sumBy = (m) => {
      const f = bookings.filter((b) => b.method === m);
      return { rows: f, count: f.length, amount: f.reduce((a, b) => a + b.amount, 0) };
    };

    const cash = sumBy('cash');
    const online = sumBy('online');
    const pending = sumBy('pending');
    const total = bookings.reduce((a, b) => a + b.amount, 0);

    const custMap = {};
    for (const b of bookings) {
      if (!custMap[b.phone]) {
        custMap[b.phone] = {
          name: b.name,
          phone: b.phone,
          email: b.email || '',
          count: 0,
          cash: 0,
          online: 0,
          pending: 0,
          total: 0,
        };
      }
      const c = custMap[b.phone];
      if (!c.email && b.email) c.email = b.email;
      c.count += 1;
      c[b.method] += b.amount;
      c.total += b.amount;
    }

    res.json({
      month,
      bookings,
      cash,
      online,
      pending,
      total,
      customers: Object.values(custMap).sort((a, b) => b.total - a.total),
    });
  } catch (err) {
    next(err);
  }
});

// ---------- Static Frontend Routes ----------
app.get('/', (_req, res) => {
  res.sendFile(path.join(__dirname, 'customer.html'));
});
app.get('/owner', (_req, res) => {
  res.sendFile(path.join(__dirname, 'owner.html'));
});
app.get('/customer', (_req, res) => {
  res.sendFile(path.join(__dirname, 'customer.html'));
});
app.use(express.static(__dirname, { index: 'customer.html' }));

// ---------- Error Handler ----------
app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: err.message || 'Internal server error' });
});

async function start() {
  await initializeDatabase();
  app.listen(PORT, () => {
    console.log(`PlaySlot server running at http://localhost:${PORT}`);
    console.log(`  Customer page: http://localhost:${PORT}/customer.html`);
    console.log(`  Owner dashboard: http://localhost:${PORT}/owner.html`);
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
