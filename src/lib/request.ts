export function hasSameOrigin(request: Request) {
  const rawOrigin = request.headers.get("origin");

  if (!rawOrigin) {
    return true;
  }

  try {
    const origin = new URL(rawOrigin);
    const requestUrl = new URL(request.url);
    const host =
      request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ??
      request.headers.get("host") ??
      requestUrl.host;
    const protocol =
      request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ??
      requestUrl.protocol.slice(0, -1);

    return (
      origin.origin === requestUrl.origin ||
      origin.origin === new URL(`${protocol}://${host}`).origin
    );
  } catch {
    return false;
  }
}
