-- Dry-run de snapshots: solo cuenta y reporta nulidad, nunca rellena valores históricos.
SELECT
  COUNT(*) AS total_appointments,
  COUNT(*) FILTER (WHERE "snapshotStatus" = 'LEGACY_UNVERIFIED') AS legacy_unverified,
  COUNT(*) FILTER (WHERE "snapshotStatus" = 'VERIFIED') AS verified,
  COUNT(*) FILTER (WHERE "serviceNameSnapshot" IS NULL) AS missing_service_name,
  COUNT(*) FILTER (WHERE "serviceDescriptionSnapshot" IS NULL) AS missing_service_description,
  COUNT(*) FILTER (WHERE "servicePriceSnapshot" IS NULL) AS missing_service_price,
  COUNT(*) FILTER (WHERE "serviceCurrencySnapshot" IS NULL) AS missing_service_currency,
  COUNT(*) FILTER (WHERE "serviceDurationMinSnapshot" IS NULL) AS missing_service_duration,
  COUNT(*) FILTER (WHERE "professionalNameSnapshot" IS NULL) AS missing_professional_name,
  COUNT(*) FILTER (WHERE "tenantIdSnapshot" IS NULL) AS missing_tenant_snapshot,
  COUNT(*) FILTER (WHERE "affiliationIdSnapshot" IS NULL) AS missing_affiliation_snapshot
FROM "Appointment";

-- Distribución de origen; las filas legacy conservan LEGACY_UNKNOWN hasta evidencia auditada.
SELECT "creationSource", "snapshotStatus", COUNT(*) AS row_count
FROM "Appointment"
GROUP BY "creationSource", "snapshotStatus"
ORDER BY "creationSource", "snapshotStatus";
