import "dotenv/config";
import { hashPassword } from "better-auth/crypto";
import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { PrismaClient } from "../src/generated/prisma/client";

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error("DATABASE_URL must be set before running the Prisma seed.");
}

const parsedDatabaseUrl = new URL(databaseUrl);

if (parsedDatabaseUrl.protocol !== "mysql:") {
  throw new Error("DATABASE_URL must use the mysql:// protocol.");
}

const databaseName = decodeURIComponent(parsedDatabaseUrl.pathname.slice(1));

if (!databaseName) {
  throw new Error("DATABASE_URL must include a database name.");
}

const adapter = new PrismaMariaDb({
  host: parsedDatabaseUrl.hostname,
  port: Number(parsedDatabaseUrl.port || 3306),
  user: decodeURIComponent(parsedDatabaseUrl.username),
  password: decodeURIComponent(parsedDatabaseUrl.password),
  database: databaseName,
  connectionLimit: 5,
});
const prisma = new PrismaClient({ adapter });

function getSeedValue(name: string, developmentValue: string) {
  const value = process.env[name]?.trim();

  if (process.env.NODE_ENV === "production" && !value) {
    throw new Error(`${name} must be set before seeding production.`);
  }

  return value || developmentValue;
}

const outlets = [
  { name: "Warphi Pusat - Bandung", slug: "warphi-pusat-bandung" },
  { name: "Warphi Cabang Dago", slug: "warphi-cabang-dago" },
] as const;

const users = [
  {
    name: "Owner Warphi",
    email: getSeedValue("SEED_OWNER_EMAIL", "owner@warphi.com").toLowerCase(),
    password: getSeedValue("SEED_OWNER_PASSWORD", "warphi123"),
    securityPin: getSeedValue("SEED_OWNER_PIN", "123456"),
    role: "OWNER",
    outletSlugs: outlets.map((outlet) => outlet.slug),
  },
  {
    name: "Manager Cabang Pusat",
    email: getSeedValue("SEED_MANAGER_EMAIL", "manager.pusat@warphi.com").toLowerCase(),
    password: getSeedValue("SEED_MANAGER_PASSWORD", "warphi123"),
    securityPin: getSeedValue("SEED_MANAGER_PIN", "112233"),
    role: "MANAGER",
    outletSlugs: ["warphi-pusat-bandung"],
  },
  {
    name: "Kasir Cabang Pusat",
    email: getSeedValue("SEED_CASHIER_EMAIL", "kasir.pusat@warphi.com").toLowerCase(),
    password: getSeedValue("SEED_CASHIER_PASSWORD", "warphi123"),
    securityPin: getSeedValue("SEED_CASHIER_PIN", "1234"),
    role: "CASHIER",
    outletSlugs: ["warphi-pusat-bandung"],
  },
] as const;

const categories = [
  { name: "Kopi", slug: "kopi" },
  { name: "Minuman Non-Kopi", slug: "minuman-non-kopi" },
  { name: "Makanan", slug: "makanan" },
] as const;

const products = [
  {
    name: "Kopi Susu Warphi",
    slug: "kopi-susu-warphi",
    categorySlug: "kopi",
    costPrice: "7000",
    basePrice: "18000",
    modifierType: "DRINK",
    stock: 40,
  },
  {
    name: "Americano",
    slug: "americano",
    categorySlug: "kopi",
    costPrice: "5000",
    basePrice: "15000",
    modifierType: "DRINK",
    stock: 30,
  },
  {
    name: "Es Teh Manis",
    slug: "es-teh-manis",
    categorySlug: "minuman-non-kopi",
    costPrice: "2500",
    basePrice: "8000",
    modifierType: "DRINK",
    stock: 50,
  },
  {
    name: "Cokelat",
    slug: "cokelat",
    categorySlug: "minuman-non-kopi",
    costPrice: "6000",
    basePrice: "16000",
    modifierType: "DRINK",
    stock: 24,
  },
  {
    name: "Indomie Goreng",
    slug: "indomie-goreng",
    categorySlug: "makanan",
    costPrice: "6500",
    basePrice: "14000",
    modifierType: "FOOD",
    stock: 20,
  },
  {
    name: "Roti Bakar Cokelat",
    slug: "roti-bakar-cokelat",
    categorySlug: "makanan",
    costPrice: "8000",
    basePrice: "18000",
    modifierType: "FOOD",
    stock: 0,
  },
] as const;

async function seed() {
  for (const user of users) {
    const requiredPinLength = user.role === "CASHIER" ? 4 : 6;

    if (user.password.length < 8) {
      throw new Error(`Seed password for ${user.email} must be at least 8 characters.`);
    }

    if (!new RegExp(`^\\d{${requiredPinLength}}$`).test(user.securityPin)) {
      throw new Error(
        `Seed PIN for ${user.email} must contain exactly ${requiredPinLength} digits.`,
      );
    }
  }

  const outletRecords = new Map<string, { id: string }>();

  for (const outlet of outlets) {
    const record = await prisma.outlet.upsert({
      where: { slug: outlet.slug },
      create: outlet,
      update: { name: outlet.name, isActive: true },
      select: { id: true },
    });
    outletRecords.set(outlet.slug, record);
  }

  const categoryRecords = new Map<string, { id: string }>();

  for (const category of categories) {
    const record = await prisma.category.upsert({
      where: { slug: category.slug },
      create: category,
      update: { name: category.name },
      select: { id: true },
    });
    categoryRecords.set(category.slug, record);
  }

  const productRecords = new Map<string, { id: string }>();

  for (const product of products) {
    const category = categoryRecords.get(product.categorySlug);

    if (!category) {
      throw new Error(`Missing category "${product.categorySlug}".`);
    }

    const record = await prisma.product.upsert({
      where: { slug: product.slug },
      create: {
        name: product.name,
        slug: product.slug,
        costPrice: product.costPrice,
        basePrice: product.basePrice,
        modifierType: product.modifierType,
        categoryId: category.id,
      },
      update: {
        name: product.name,
        costPrice: product.costPrice,
        basePrice: product.basePrice,
        modifierType: product.modifierType,
        categoryId: category.id,
        isActive: true,
      },
      select: { id: true },
    });
    productRecords.set(product.slug, record);
  }

  for (const outlet of outlets) {
    const outletRecord = outletRecords.get(outlet.slug);

    if (!outletRecord) {
      throw new Error(`Missing outlet "${outlet.slug}".`);
    }

    for (const product of products) {
      const productRecord = productRecords.get(product.slug);

      if (!productRecord) {
        throw new Error(`Missing product "${product.slug}".`);
      }

      await prisma.outletProduct.upsert({
        where: {
          outletId_productId: {
            outletId: outletRecord.id,
            productId: productRecord.id,
          },
        },
        create: {
          outletId: outletRecord.id,
          productId: productRecord.id,
          stock: product.stock,
          isAvailable: product.stock > 0,
        },
        update: {},
      });
    }
  }

  for (const user of users) {
    const [passwordHash, pinHash] = await Promise.all([
      hashPassword(user.password),
      hashPassword(user.securityPin),
    ]);
    const userRecord = await prisma.user.upsert({
      where: { email: user.email },
      create: {
        name: user.name,
        email: user.email,
        emailVerified: true,
        role: user.role,
        securityPin: pinHash,
      },
      update: {
        name: user.name,
        emailVerified: true,
        role: user.role,
        securityPin: pinHash,
      },
      select: { id: true },
    });

    await prisma.account.upsert({
      where: {
        providerId_accountId: {
          providerId: "credential",
          accountId: userRecord.id,
        },
      },
      create: {
        accountId: userRecord.id,
        providerId: "credential",
        userId: userRecord.id,
        password: passwordHash,
      },
      update: { password: passwordHash },
    });

    for (const outletSlug of user.outletSlugs) {
      const outletRecord = outletRecords.get(outletSlug);

      if (!outletRecord) {
        throw new Error(`Missing outlet "${outletSlug}".`);
      }

      await prisma.userOutlet.upsert({
        where: {
          userId_outletId: {
            userId: userRecord.id,
            outletId: outletRecord.id,
          },
        },
        create: {
          userId: userRecord.id,
          outletId: outletRecord.id,
        },
        update: {},
      });
    }
  }

  console.info("Seeded 3 users, 2 outlets, 3 categories, and 6 products.");
}

seed()
  .catch((error: unknown) => {
    console.error("Prisma seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
