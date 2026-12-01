import { afterEach, describe, expect, it } from "vitest";
import { seedPaymentsSandbox } from "@/seed/payments-sandbox.seed";

const originalNodeEnv = process.env.NODE_ENV;
const originalMerchantId = process.env.ID_Vendedor;
const originalAccessToken = process.env.PAYEE_SECRET_MP_TEST_TENANT;

afterEach(() => {
  if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = originalNodeEnv;
  if (originalMerchantId === undefined) delete process.env.ID_Vendedor;
  else process.env.ID_Vendedor = originalMerchantId;
  if (originalAccessToken === undefined) delete process.env.PAYEE_SECRET_MP_TEST_TENANT;
  else process.env.PAYEE_SECRET_MP_TEST_TENANT = originalAccessToken;
});

describe("Payments sandbox seed", () => {
  it("refuses to create sandbox data in production", async () => {
    process.env.NODE_ENV = "production";

    await expect(seedPaymentsSandbox()).rejects.toThrow(
      "PAYMENTS_SANDBOX_SEED no está permitido en producción",
    );
  });

  it("requires a numeric Mercado Pago test seller ID before writing", async () => {
    process.env.NODE_ENV = "development";
    delete process.env.ID_Vendedor;

    await expect(seedPaymentsSandbox()).rejects.toThrow(
      "ID_Vendedor debe contener el ID numérico",
    );
  });

  it("requires the selected sandbox access token before writing", async () => {
    process.env.NODE_ENV = "development";
    process.env.ID_Vendedor = "123";
    delete process.env.PAYEE_SECRET_MP_TEST_TENANT;

    await expect(seedPaymentsSandbox()).rejects.toThrow(
      "PAYEE_SECRET_MP_TEST_TENANT debe contener el Access Token",
    );
  });
});
