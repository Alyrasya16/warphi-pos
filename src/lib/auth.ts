import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { prisma } from "@/lib/prisma";

const secret = process.env.BETTER_AUTH_SECRET;

if (!secret || secret.length < 32) {
  throw new Error("BETTER_AUTH_SECRET must be set to at least 32 characters.");
}

const configuredTrustedOrigins = (
  process.env.BETTER_AUTH_TRUSTED_ORIGINS ?? ""
)
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean)
  .map((origin) => new URL(origin).origin);
const baseUrlOrigin = process.env.BETTER_AUTH_URL
  ? new URL(process.env.BETTER_AUTH_URL).origin
  : undefined;
const developmentTrustedOrigins =
  process.env.NODE_ENV === "production"
    ? []
    : ["http://localhost:3000", "http://192.168.18.72:3000"];

export const auth = betterAuth({
  database: prismaAdapter(prisma, { provider: "mysql" }),
  secret,
  baseURL: process.env.BETTER_AUTH_URL,
  trustedOrigins: [
    ...new Set([
      ...(baseUrlOrigin ? [baseUrlOrigin] : []),
      ...configuredTrustedOrigins,
      ...developmentTrustedOrigins,
    ]),
  ],
  emailAndPassword: {
    enabled: true,
    disableSignUp: true,
    minPasswordLength: 8,
    maxPasswordLength: 128,
  },
  user: {
    additionalFields: {
      role: {
        type: "string",
        required: false,
        defaultValue: "CASHIER",
        input: false,
      },
      securityPin: {
        type: "string",
        required: false,
        input: false,
        returned: false,
      },
    },
  },
});
