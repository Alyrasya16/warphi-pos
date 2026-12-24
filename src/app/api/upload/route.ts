import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { getServerSession } from "@/lib/session";
import { hasSameOrigin } from "@/lib/request";

const maxFileSize = 3 * 1024 * 1024;
const allowedFormats = {
  "image/jpeg": "jpeg",
  "image/png": "png",
  "image/webp": "webp",
} as const;

export async function POST(request: Request) {
  if (!hasSameOrigin(request)) {
    return Response.json({ error: "Origin tidak diizinkan." }, { status: 403 });
  }

  const session = await getServerSession();

  if (!session) {
    return Response.json({ error: "Sesi tidak valid." }, { status: 401 });
  }

  if (session.user.role === "CASHIER") {
    return Response.json(
      { error: "Hanya OWNER dan MANAGER yang dapat mengunggah gambar." },
      { status: 403 },
    );
  }

  let formData: FormData;

  try {
    formData = await request.formData();
  } catch {
    return Response.json({ error: "FormData tidak valid." }, { status: 400 });
  }

  const file = formData.get("file");

  if (!(file instanceof File)) {
    return Response.json({ error: "File gambar wajib diunggah." }, { status: 400 });
  }

  if (file.size === 0 || file.size > maxFileSize) {
    return Response.json(
      { error: "Ukuran file harus lebih dari 0 dan maksimal 3 MB." },
      { status: 400 },
    );
  }

  const expectedFormat =
    allowedFormats[file.type as keyof typeof allowedFormats];

  if (!expectedFormat) {
    return Response.json(
      { error: "Format file harus JPEG, PNG, atau WebP." },
      { status: 400 },
    );
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  let detectedFormat: string | undefined;

  try {
    const metadata = await sharp(buffer, {
      failOn: "error",
      limitInputPixels: 20_000_000,
    }).metadata();
    detectedFormat = metadata.format;
  } catch {
    return Response.json({ error: "File bukan gambar yang valid." }, { status: 400 });
  }

  if (detectedFormat !== expectedFormat) {
    return Response.json(
      { error: "Tipe file tidak sesuai dengan isi gambar." },
      { status: 400 },
    );
  }

  const uploadDirectory = path.join(
    process.cwd(),
    "public",
    "uploads",
    "products",
  );
  const filename = `${randomUUID()}.webp`;

  try {
    await mkdir(uploadDirectory, { recursive: true });
    await sharp(buffer, {
      failOn: "error",
      limitInputPixels: 20_000_000,
    })
      .rotate()
      .resize(400, 400, { fit: "cover", position: "centre" })
      .webp({ quality: 82 })
      .toFile(path.join(uploadDirectory, filename));
  } catch (error) {
    console.error("Gagal memproses atau menyimpan gambar:", error);
    return Response.json(
      { error: "Terjadi kesalahan saat memproses gambar." },
      { status: 500 },
    );
  }

  return Response.json(
    { url: `/uploads/products/${filename}` },
    { status: 201 },
  );
}
