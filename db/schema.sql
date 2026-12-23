-- PlaySlot PostgreSQL Schema

CREATE SEQUENCE IF NOT EXISTS booking_id_seq START 1000001;

CREATE TABLE IF NOT EXISTS facilities (
  id BIGSERIAL PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  sport VARCHAR(50) NOT NULL,
  area VARCHAR(150) NOT NULL DEFAULT 'Pune',
  price INTEGER NOT NULL CHECK (price > 0),
  icon VARCHAR(16) NOT NULL DEFAULT '🏟️',
  type VARCHAR(50) NOT NULL DEFAULT 'football',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS customers (
  id BIGSERIAL PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  phone VARCHAR(10) NOT NULL UNIQUE CHECK (phone ~ '^[0-9]{10}$'),
  email VARCHAR(255) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS bookings (
  id VARCHAR(32) PRIMARY KEY DEFAULT ('PS' || nextval('booking_id_seq')::text),
  customer_id BIGINT REFERENCES customers(id) ON DELETE SET NULL,
  name VARCHAR(150) NOT NULL,
  phone VARCHAR(10) NOT NULL CHECK (phone ~ '^[0-9]{10}$'),
  email VARCHAR(255) NOT NULL DEFAULT '',
  facility_id BIGINT NOT NULL REFERENCES facilities(id) ON DELETE RESTRICT,
  facility_name VARCHAR(150) NOT NULL,
  sport VARCHAR(50) NOT NULL,
  booking_date DATE NOT NULL,
  start_hour SMALLINT NOT NULL CHECK (start_hour >= 0 AND start_hour < 24),
  end_hour SMALLINT NOT NULL CHECK (end_hour > start_hour AND end_hour <= 24),
  duration SMALLINT GENERATED ALWAYS AS (end_hour - start_hour) STORED,
  amount INTEGER NOT NULL CHECK (amount >= 0),
  extras JSONB NOT NULL DEFAULT '[]'::jsonb,
  payment VARCHAR(20) NOT NULL CHECK (payment IN ('online', 'venue', 'cash')),
  method VARCHAR(20) NOT NULL CHECK (method IN ('online', 'cash', 'pending')),
  status VARCHAR(50) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bookings_facility_date ON bookings (facility_id, booking_date);
CREATE INDEX IF NOT EXISTS idx_bookings_date ON bookings (booking_date);
CREATE INDEX IF NOT EXISTS idx_bookings_phone ON bookings (phone);
CREATE INDEX IF NOT EXISTS idx_bookings_created_at ON bookings (created_at DESC);

CREATE TABLE IF NOT EXISTS settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  name VARCHAR(150) NOT NULL DEFAULT 'PlaySlot Demo Arena',
  location VARCHAR(200) NOT NULL DEFAULT 'Pune, Maharashtra',
  phone VARCHAR(50) NOT NULL DEFAULT '020 4000 1234',
  open_time VARCHAR(5) NOT NULL DEFAULT '06:00',
  close_time VARCHAR(5) NOT NULL DEFAULT '23:00',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
