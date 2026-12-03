-- Crash detection, false alarms, and reporter emergency contacts.

-- New incident status for alerts the user cancelled during the countdown.
ALTER TYPE "IncidentStatus" ADD VALUE 'FALSE_ALARM';

-- How the incident was reported.
CREATE TYPE "ReportSource" AS ENUM ('MANUAL', 'AUTO_DETECTED');

ALTER TABLE "incidents"
  ADD COLUMN "report_source" "ReportSource" NOT NULL DEFAULT 'MANUAL',
  ADD COLUMN "detection_data" TEXT;

CREATE INDEX "incidents_report_source_idx" ON "incidents"("report_source");
CREATE INDEX "incidents_created_by_user_id_idx" ON "incidents"("created_by_user_id");

-- Emergency contacts registered by reporters.
CREATE TABLE "emergency_contacts" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "relationship" TEXT,
    "notify_sms" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "emergency_contacts_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "emergency_contacts_user_id_idx" ON "emergency_contacts"("user_id");

ALTER TABLE "emergency_contacts" ADD CONSTRAINT "emergency_contacts_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Notification deliveries addressed to an emergency contact.
ALTER TABLE "notification_deliveries"
  ADD COLUMN "recipient_contact_id" TEXT,
  ADD COLUMN "recipient_address" TEXT,
  ADD COLUMN "message_body" TEXT;

ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_recipient_contact_id_fkey"
  FOREIGN KEY ("recipient_contact_id") REFERENCES "emergency_contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
