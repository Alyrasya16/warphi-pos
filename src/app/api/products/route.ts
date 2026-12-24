import { z } from "zod";
import { getServerSession } from "@/lib/session";
import { hasSameOrigin } from "@/lib/request";
import { hasOutletAccess } from "@/lib/outlet-access";
import { createSlug } from "@/lib/slug";
import { prisma } from "@/lib/prisma";

const productQuerySchema = z.object({
  outletId: z.string().min(1),
});

const priceSchema = z.number().finite().min(0).max(99_999_999.99);

const createProductSchema = z
  .object({
    name: z.string().trim().min(1).max(150),
    slug: z.string().trim().min(1).max(191).optional(),
    description: z.string().trim().max(2000).optional(),
    costPrice: priceSchema,
    basePrice: priceSchema,
    imageUrl: z
      .string()
      .regex(/^\/uploads\/products\/[a-f0-9-]+\.webp$/i)
      .optional(),
    modifierType: z.enum(["DRINK", "FOOD", "NONE"]).default("NONE"),
    categoryId: z.string().min(1),
    outletId: z.string().min(1),
    stock: z.number().int().min(0).max(2_147_483_647).default(0),
  })
  .strict();

const updateOutletStockSchema = z
  .object({
    productId: z.string().min(1),
    outletId: z.string().min(1),
    stock: z.number().int().min(0).max(2_147_483_647).optional(),
    isAvailable: z.boolean().optional(),
  })
  .strict()
  .refine(
    ({ stock, isAvailable }) =>
      stock !== undefined || isAvailable !== undefined,
    { message: "Berikan stock atau isAvailable untuk diperbarui." },
  );

const updateOutletProductSchema = z
  .object({
    productId: z.string().min(1),
    outletId: z.string().min(1),
    stock: z.number().int().min(0).max(2_147_483_647).optional(),
    isAvailable: z.boolean().optional(),
    name: z.string().trim().min(1).max(150).optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    costPrice: priceSchema.optional(),
    basePrice: priceSchema.optional(),
    imageUrl: z
      .string()
      .regex(/^\/uploads\/products\/[a-f0-9-]+\.webp$/i)
      .nullable()
      .optional(),
    modifierType: z.enum(["DRINK", "FOOD", "NONE"]).optional(),
    categoryId: z.string().min(1).optional(),
  })
  .strict()
  .refine(
    ({
      stock,
      isAvailable,
      name,
      description,
      costPrice,
      basePrice,
      imageUrl,
      modifierType,
      categoryId,
    }) =>
      stock !== undefined ||
      isAvailable !== undefined ||
      name !== undefined ||
      description !== undefined ||
      costPrice !== undefined ||
      basePrice !== undefined ||
      imageUrl !== undefined ||
      modifierType !== undefined ||
      categoryId !== undefined,
    { message: "Berikan stock atau isAvailable untuk diperbarui." },
  );

const editProductSchema = z
  .object({
    productId: z.string().min(1),
    name: z.string().trim().min(1).max(150).optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    costPrice: priceSchema.optional(),
    basePrice: priceSchema.optional(),
    imageUrl: z
      .string()
      .regex(/^\/uploads\/products\/[a-f0-9-]+\.webp$/i)
      .nullable()
      .optional(),
    modifierType: z.enum(["DRINK", "FOOD", "NONE"]).optional(),
    categoryId: z.string().min(1).optional(),
  })
  .strict()
  .refine(
    ({ name, description, costPrice, basePrice, imageUrl, modifierType, categoryId }) =>
      name !== undefined ||
      description !== undefined ||
      costPrice !== undefined ||
      basePrice !== undefined ||
      imageUrl !== undefined ||
      modifierType !== undefined ||
      categoryId !== undefined,
    { message: "Berikan setidaknya satu nilai menu untuk diperbarui." },
  );

const deleteProductSchema = z
  .object({
    productId: z.string().min(1),
    outletId: z.string().min(1),
  })
  .strict();

export async function GET(request: Request) {
  const session = await getServerSession();

  if (!session) {
    return Response.json({ error: "Sesi tidak valid." }, { status: 401 });
  }

  const parsedQuery = productQuerySchema.safeParse({
    outletId: new URL(request.url).searchParams.get("outletId"),
  });

  if (!parsedQuery.success) {
    return Response.json(
      { error: "Query outletId wajib diisi." },
      { status: 400 },
    );
  }

  const { outletId } = parsedQuery.data;

  if (!hasOutletAccess(session.user, outletId)) {
    return Response.json({ error: "Anda tidak memiliki akses ke cabang ini." }, { status: 403 });
  }
  const products = await prisma.product.findMany({
    where: {
      isActive: true,
      outletProducts: { some: { outletId } },
    },
    select: {
      id: true,
      name: true,
      slug: true,
      description: true,
      costPrice: true,
      basePrice: true,
      imageUrl: true,
      modifierType: true,
      category: {
        select: { id: true, name: true, slug: true },
      },
      outletProducts: {
        where: { outletId },
        select: {
          outletId: true,
          stock: true,
          isAvailable: true,
          nameOverride: true,
          slugOverride: true,
          descriptionOverride: true,
          costPriceOverride: true,
          basePriceOverride: true,
          imageUrlOverride: true,
          modifierTypeOverride: true,
          categoryOverride: {
            select: { id: true, name: true, slug: true },
          },
        },
      },
    },
  });

  const resolvedProducts = products
    .map((product) => {
      const { outletProducts, ...baseProduct } = product;
      const outletProduct = outletProducts[0];
      return {
        ...baseProduct,
        name: outletProduct?.nameOverride ?? product.name,
        slug: outletProduct?.slugOverride ?? product.slug,
        description:
          outletProduct?.descriptionOverride === ""
            ? null
            : outletProduct?.descriptionOverride ?? product.description,
        costPrice: outletProduct?.costPriceOverride ?? product.costPrice,
        basePrice: outletProduct?.basePriceOverride ?? product.basePrice,
        imageUrl:
          outletProduct?.imageUrlOverride === ""
            ? null
            : outletProduct?.imageUrlOverride ?? product.imageUrl,
        modifierType: outletProduct?.modifierTypeOverride ?? product.modifierType,
        category: outletProduct?.categoryOverride ?? product.category,
        outletProducts: outletProducts.map(({ outletId, stock, isAvailable }) => ({
          outletId,
          stock,
          isAvailable,
        })),
      };
    })
    .sort((left, right) => left.name.localeCompare(right.name));

  return Response.json({
    products:
      session.user.role === "CASHIER"
        ? resolvedProducts.map((product) =>
            Object.fromEntries(
              Object.entries(product).filter(([key]) => key !== "costPrice"),
            ),
          )
        : resolvedProducts,
  });
}

export async function POST(request: Request) {
  if (!hasSameOrigin(request)) {
    return Response.json({ error: "Origin tidak diizinkan." }, { status: 403 });
  }

  const session = await getServerSession();

  if (!session) {
    return Response.json({ error: "Sesi tidak valid." }, { status: 401 });
  }

  if (session.user.role !== "OWNER") {
    return Response.json({ error: "Hanya OWNER yang dapat menambah menu." }, { status: 403 });
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Body harus berupa JSON yang valid." }, { status: 400 });
  }

  const parsed = createProductSchema.safeParse(body);

  if (!parsed.success) {
    return Response.json(
      {
        error: "Data menu tidak valid.",
        issues: parsed.error.issues.map(({ path, message }) => ({
          path,
          message,
        })),
      },
      { status: 400 },
    );
  }

  const input = parsed.data;
  const slug = createSlug(input.slug ?? input.name);

  if (!slug || slug.length > 191) {
    return Response.json({ error: "Nama menu tidak dapat dijadikan slug." }, { status: 400 });
  }

  const [category, outlet, existingProduct] = await Promise.all([
    prisma.category.findUnique({
      where: { id: input.categoryId },
      select: { id: true },
    }),
    prisma.outlet.findFirst({
      where: { id: input.outletId, isActive: true },
      select: { id: true },
    }),
    prisma.product.findUnique({
      where: { slug },
      select: { id: true },
    }),
  ]);

  if (!category) {
    return Response.json({ error: "Kategori tidak ditemukan." }, { status: 400 });
  }

  if (!outlet) {
    return Response.json({ error: "Cabang tidak ditemukan atau tidak aktif." }, { status: 400 });
  }

  if (existingProduct) {
    return Response.json({ error: "Slug menu sudah digunakan." }, { status: 409 });
  }

  try {
    const product = await prisma.product.create({
      data: {
        name: input.name,
        slug,
        description: input.description || null,
        costPrice: input.costPrice,
        basePrice: input.basePrice,
        imageUrl: input.imageUrl ?? null,
        modifierType: input.modifierType,
        categoryId: category.id,
        outletProducts: {
          create: {
            outletId: outlet.id,
            stock: input.stock,
            isAvailable: input.stock > 0,
          },
        },
      },
      select: {
        id: true,
        name: true,
        slug: true,
        description: true,
        costPrice: true,
        basePrice: true,
        imageUrl: true,
        modifierType: true,
        category: {
          select: { id: true, name: true, slug: true },
        },
        outletProducts: {
          select: {
            outletId: true,
            stock: true,
            isAvailable: true,
          },
        },
      },
    });

    return Response.json({ product }, { status: 201 });
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "P2002"
    ) {
      return Response.json({ error: "Slug menu sudah digunakan." }, { status: 409 });
    }

    console.error("Gagal membuat menu:", error);
    return Response.json(
      { error: "Terjadi kesalahan saat membuat menu." },
      { status: 500 },
    );
  }
}

export async function PATCH(request: Request) {
  if (!hasSameOrigin(request)) {
    return Response.json({ error: "Origin tidak diizinkan." }, { status: 403 });
  }

  const session = await getServerSession();

  if (!session) {
    return Response.json({ error: "Sesi tidak valid." }, { status: 401 });
  }

  if (session.user.role === "CASHIER") {
    return Response.json(
      { error: "Hanya OWNER dan MANAGER yang dapat mengubah stok menu." },
      { status: 403 },
    );
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Body harus berupa JSON yang valid." }, { status: 400 });
  }

  if (session.user.role === "MANAGER") {
    const parsedOutletEdit = updateOutletProductSchema.safeParse(body);
    if (!parsedOutletEdit.success) {
      return Response.json(
        {
          error: "Data produk cabang tidak valid.",
          issues: parsedOutletEdit.error.issues.map(({ path, message }) => ({ path, message })),
        },
        { status: 400 },
      );
    }

    const input = parsedOutletEdit.data;
    if (!hasOutletAccess(session.user, input.outletId)) {
      return Response.json({ error: "Anda tidak memiliki akses ke cabang ini." }, { status: 403 });
    }
    const current = await prisma.outletProduct.findUnique({
      where: {
        outletId_productId: {
          outletId: input.outletId,
          productId: input.productId,
        },
      },
      select: {
        outletId: true,
        productId: true,
        stock: true,
        isAvailable: true,
        nameOverride: true,
        slugOverride: true,
        descriptionOverride: true,
        costPriceOverride: true,
        basePriceOverride: true,
        imageUrlOverride: true,
        modifierTypeOverride: true,
        product: { select: { isActive: true, slug: true } },
      },
    });

    if (!current?.product.isActive) {
      return Response.json({ error: "Menu tidak ditemukan di cabang Anda." }, { status: 404 });
    }

    if (input.categoryId) {
      const category = await prisma.category.findUnique({
        where: { id: input.categoryId },
        select: { id: true },
      });
      if (!category) {
        return Response.json({ error: "Kategori tidak ditemukan." }, { status: 400 });
      }
    }

    const stock = input.stock ?? current.stock;
    const isAvailable = stock === 0 ? false : input.isAvailable ?? current.isAvailable;
    if (stock === 0 && input.isAvailable === true) {
      return Response.json({ error: "Menu dengan stok 0 tidak dapat ditandai tersedia." }, { status: 400 });
    }

    const slugOverride =
      input.name === undefined ? undefined : createSlug(input.name);
    if (slugOverride !== undefined) {
      if (!slugOverride || slugOverride.length > 191) {
        return Response.json({ error: "Nama menu tidak dapat dijadikan slug." }, { status: 400 });
      }
      const outletProducts = await prisma.outletProduct.findMany({
        where: {
          outletId: input.outletId,
          product: { isActive: true },
          productId: { not: input.productId },
        },
        select: {
          slugOverride: true,
          product: { select: { slug: true } },
        },
      });
      const slugTaken = outletProducts.some(
        (candidate) => (candidate.slugOverride ?? candidate.product.slug) === slugOverride,
      );
      if (slugTaken) {
        return Response.json({ error: "Slug menu sudah digunakan di cabang ini." }, { status: 409 });
      }
    }

    try {
      const outletProduct = await prisma.outletProduct.update({
        where: {
          outletId_productId: {
            outletId: input.outletId,
            productId: input.productId,
          },
        },
        data: {
          stock,
          isAvailable,
          ...(input.name !== undefined
            ? { nameOverride: input.name, slugOverride }
            : {}),
          ...(input.description !== undefined
            ? { descriptionOverride: input.description ?? "" }
            : {}),
          ...(input.costPrice !== undefined ? { costPriceOverride: input.costPrice } : {}),
          ...(input.basePrice !== undefined ? { basePriceOverride: input.basePrice } : {}),
          ...(input.imageUrl !== undefined ? { imageUrlOverride: input.imageUrl ?? "" } : {}),
          ...(input.modifierType !== undefined
            ? { modifierTypeOverride: input.modifierType }
            : {}),
          ...(input.categoryId !== undefined
            ? { categoryOverrideId: input.categoryId }
            : {}),
        },
        select: {
          outletId: true,
          productId: true,
          stock: true,
          isAvailable: true,
          nameOverride: true,
          slugOverride: true,
          descriptionOverride: true,
          costPriceOverride: true,
          basePriceOverride: true,
          imageUrlOverride: true,
          modifierTypeOverride: true,
          categoryOverrideId: true,
        },
      });
      return Response.json({ outletProduct });
    } catch (caught) {
      if (caught && typeof caught === "object" && "code" in caught && caught.code === "P2002") {
        return Response.json({ error: "Slug menu sudah digunakan di cabang ini." }, { status: 409 });
      }
      console.error("Gagal memperbarui menu cabang:", caught);
      return Response.json({ error: "Terjadi kesalahan saat memperbarui menu cabang." }, { status: 500 });
    }
  }

  const parsedStock = updateOutletStockSchema.safeParse(body);
  if (!parsedStock.success && session.user.role === "OWNER") {
    const parsedProduct = editProductSchema.safeParse(body);
    if (parsedProduct.success) {
      const input = parsedProduct.data;
      const current = await prisma.product.findFirst({
        where: { id: input.productId, isActive: true },
        select: { id: true, name: true, slug: true },
      });
      if (!current) {
        return Response.json({ error: "Menu tidak ditemukan atau tidak aktif." }, { status: 404 });
      }

      const slug = input.name === undefined ? current.slug : createSlug(input.name);
      if (!slug || slug.length > 191) {
        return Response.json({ error: "Nama menu tidak dapat dijadikan slug." }, { status: 400 });
      }
      if (input.categoryId) {
        const category = await prisma.category.findUnique({
          where: { id: input.categoryId },
          select: { id: true },
        });
        if (!category) {
          return Response.json({ error: "Kategori tidak ditemukan." }, { status: 400 });
        }
      }

      try {
        const product = await prisma.product.update({
          where: { id: current.id },
          data: {
            ...(input.name !== undefined ? { name: input.name, slug } : {}),
            ...(input.description !== undefined ? { description: input.description || null } : {}),
            ...(input.costPrice !== undefined ? { costPrice: input.costPrice } : {}),
            ...(input.basePrice !== undefined ? { basePrice: input.basePrice } : {}),
            ...(input.imageUrl !== undefined ? { imageUrl: input.imageUrl } : {}),
            ...(input.modifierType !== undefined ? { modifierType: input.modifierType } : {}),
            ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),
          },
          select: {
            id: true,
            name: true,
            slug: true,
            description: true,
            costPrice: true,
            basePrice: true,
            imageUrl: true,
            modifierType: true,
            category: { select: { id: true, name: true, slug: true } },
            outletProducts: { select: { outletId: true, stock: true, isAvailable: true } },
          },
        });
        return Response.json({ product });
      } catch (caught) {
        if (caught && typeof caught === "object" && "code" in caught && caught.code === "P2002") {
          return Response.json({ error: "Slug menu sudah digunakan." }, { status: 409 });
        }
        console.error("Gagal memperbarui menu:", caught);
        return Response.json({ error: "Terjadi kesalahan saat memperbarui menu." }, { status: 500 });
      }
    }
  }

  if (!parsedStock.success) {
    return Response.json(
      {
        error: "Data stok atau menu tidak valid.",
        issues: parsedStock.error.issues.map(({ path, message }) => ({ path, message })),
      },
      { status: 400 },
    );
  }

  const input = parsedStock.data;

  if (!hasOutletAccess(session.user, input.outletId)) {
    return Response.json({ error: "Anda tidak memiliki akses ke cabang ini." }, { status: 403 });
  }

  const [product, outlet] = await Promise.all([
    prisma.product.findFirst({
      where: { id: input.productId, isActive: true },
      select: { id: true, name: true },
    }),
    prisma.outlet.findFirst({
      where: { id: input.outletId, isActive: true },
      select: { id: true },
    }),
  ]);

  if (!product || !outlet) {
    return Response.json({ error: "Menu atau cabang tidak ditemukan atau tidak aktif." }, { status: 404 });
  }

  const current = await prisma.outletProduct.findUnique({
    where: {
      outletId_productId: {
        outletId: outlet.id,
        productId: product.id,
      },
    },
    select: { stock: true, isAvailable: true },
  });
  const stock = input.stock ?? current?.stock ?? 0;
  const isAvailable =
    stock === 0
      ? false
      : input.isAvailable ?? current?.isAvailable ?? true;

  if (stock === 0 && input.isAvailable === true) {
    return Response.json(
      { error: "Menu dengan stok 0 tidak dapat ditandai tersedia." },
      { status: 400 },
    );
  }

  const outletProduct = await prisma.outletProduct.upsert({
    where: {
      outletId_productId: {
        outletId: outlet.id,
        productId: product.id,
      },
    },
    create: {
      outletId: outlet.id,
      productId: product.id,
      stock,
      isAvailable,
    },
    update: {
      stock,
      isAvailable,
    },
    select: {
      outletId: true,
      productId: true,
      stock: true,
      isAvailable: true,
      updatedAt: true,
    },
  });

  return Response.json({ product, outletProduct });
}

export async function DELETE(request: Request) {
  if (!hasSameOrigin(request)) {
    return Response.json({ error: "Origin tidak diizinkan." }, { status: 403 });
  }

  const session = await getServerSession();
  if (!session) {
    return Response.json({ error: "Sesi tidak valid." }, { status: 401 });
  }
  if (session.user.role === "CASHIER") {
    return Response.json({ error: "Tidak memiliki izin menghapus menu." }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Body harus berupa JSON yang valid." }, { status: 400 });
  }
  const parsed = deleteProductSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "productId dan outletId wajib diisi." }, { status: 400 });
  }

  const { productId, outletId } = parsed.data;
  if (!hasOutletAccess(session.user, outletId)) {
    return Response.json({ error: "Anda tidak memiliki akses ke cabang ini." }, { status: 403 });
  }
  const product = await prisma.product.findFirst({
    where: { id: productId, isActive: true },
    select: { id: true },
  });
  if (!product) {
    return Response.json({ error: "Menu tidak ditemukan atau sudah dihapus." }, { status: 404 });
  }

  if (session.user.role === "OWNER") {
    await prisma.product.update({
      where: { id: productId },
      data: { isActive: false },
    });
  } else {
    const removed = await prisma.outletProduct.deleteMany({
      where: { productId, outletId },
    });
    if (removed.count === 0) {
      return Response.json({ error: "Menu tidak tersedia di cabang Anda." }, { status: 404 });
    }
  }

  return Response.json({ success: true });
}
