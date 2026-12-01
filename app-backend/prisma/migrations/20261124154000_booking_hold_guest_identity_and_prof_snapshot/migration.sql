-- Add guest identity and professional name snapshot columns to BookingHold

ALTER TABLE "BookingHold"
  ADD COLUMN IF NOT EXISTS "professionalNameSnapshot" TEXT,
  ADD COLUMN IF NOT EXISTS "professionalLastNameSnapshot" TEXT,
  ADD COLUMN IF NOT EXISTS "guestName" TEXT,
  ADD COLUMN IF NOT EXISTS "guestEmail" TEXT,
  ADD COLUMN IF NOT EXISTS "guestPhone" TEXT;
