import api from "./axios";

export type BookingHoldResponse = {
  id: string;
  holdToken?: string;
  status: "HELD";
  heldExpiresAt: string;
  expiryPendingUntil: string;
  version: number;
  slot: {
    professionalProfileId: number;
    serviceId: number;
    civilDate: string;
    startMin: number;
    endMin: number;
  };
  commercialSnapshot: {
    serviceName: string;
    price: string;
    currency: "MXN";
  };
};

export type BookingCheckoutResponse = {
  checkoutUrl: string;
  expiresAt: string;
};

export async function createBookingHold(input: {
  professionalProfileId: number;
  serviceId: number;
  date: string;
  startMin: number;
  idempotencyKey: string;
  guestName?: string;
  guestEmail?: string;
  guestPhone?: string;
}): Promise<BookingHoldResponse> {
  const { data } = await api.post<{ success: boolean; data: BookingHoldResponse }>(
    "/payments/holds",
    input,
  );
  return data.data;
}

export async function createBookingHoldCheckout(
  holdId: string,
  holdToken?: string,
): Promise<BookingCheckoutResponse> {
  const { data } = await api.post<{ success: boolean; data: BookingCheckoutResponse }>(
    `/payments/holds/${encodeURIComponent(holdId)}/checkout`,
    {},
    holdToken
      ? { headers: { "X-Hold-Token": holdToken } }
      : undefined,
  );
  return data.data;
}

export function createIdempotencyKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = "";
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
