import { CoreApi } from "midtrans-client";

export class MidtransConfigurationError extends Error {}

export function getMidtransServerKey() {
  const serverKey = process.env.MIDTRANS_SERVER_KEY;

  if (!serverKey) {
    throw new MidtransConfigurationError(
      "MIDTRANS_SERVER_KEY must be configured.",
    );
  }

  return serverKey;
}

export function createMidtransCoreApi() {
  const serverKey = getMidtransServerKey();
  const clientKey = process.env.MIDTRANS_CLIENT_KEY;

  if (!clientKey) {
    throw new MidtransConfigurationError(
      "MIDTRANS_CLIENT_KEY must be configured.",
    );
  }

  return new CoreApi({
    isProduction: process.env.MIDTRANS_IS_PRODUCTION === "true",
    serverKey,
    clientKey,
  });
}
