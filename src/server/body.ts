/**
 * Reads a request body as text, stopping as soon as it passes `maxBytes` (#338). The
 * `Content-Length` header only saves reading a body that admits it is too large: it can be
 * missing, so the bytes are counted as they arrive and never buffered past the cap.
 * `null` = too large.
 */
export async function readText(
  request: Request,
  maxBytes: number,
): Promise<string | null> {
  if (Number(request.headers.get("content-length") ?? 0) > maxBytes)
    return null;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let read = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    read += value.byteLength;
    if (read > maxBytes) {
      await reader.cancel().catch(() => {});
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}
