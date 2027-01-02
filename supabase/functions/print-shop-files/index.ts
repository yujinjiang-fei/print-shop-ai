const bucket = "print-shop-inbox";
const maxFileSize = 30 * 1024 * 1024;
const allowedExtensions = new Set([
  "pdf", "png", "jpg", "jpeg", "webp",
  "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "zip"
]);
const contentTypeByExtension: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  txt: "text/plain",
  zip: "application/zip"
};
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8"
};

function respond(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

function chinaDateKey(date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function encodePath(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

async function digest(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function equalConstantTime(left: string, right: string): boolean {
  let mismatch = left.length ^ right.length;
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    mismatch |= (left.charCodeAt(index) || 0) ^ (right.charCodeAt(index) || 0);
  }
  return mismatch === 0;
}

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

async function adminFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("apikey", serviceKey);
  headers.set("Authorization", `Bearer ${serviceKey}`);
  return fetch(`${supabaseUrl}${path}`, { ...init, headers });
}

async function getRows(table: string, query: string): Promise<Record<string, unknown>[]> {
  const response = await adminFetch(`/rest/v1/${table}?${query}`, {
    headers: { "Accept": "application/json" }
  });
  if (!response.ok) throw new Error(`Database read failed: ${response.status}`);
  return await response.json();
}

async function insertRows(table: string, rows: Record<string, unknown>[]): Promise<void> {
  const response = await adminFetch(`/rest/v1/${table}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Prefer": "return=minimal" },
    body: JSON.stringify(rows)
  });
  if (!response.ok) throw new Error(`Database write failed: ${response.status}`);
}

async function deleteRows(table: string, query: string): Promise<void> {
  const response = await adminFetch(`/rest/v1/${table}?${query}`, { method: "DELETE" });
  if (!response.ok) throw new Error(`Database cleanup failed: ${response.status}`);
}

async function updateRows(table: string, query: string, values: Record<string, unknown>): Promise<void> {
  const response = await adminFetch(`/rest/v1/${table}?${query}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", "Prefer": "return=minimal" },
    body: JSON.stringify(values)
  });
  if (!response.ok) throw new Error(`Database update failed: ${response.status}`);
}

function requestIp(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0].trim() ||
    request.headers.get("cf-connecting-ip") || "unknown";
}

async function ipHash(request: Request): Promise<string> {
  const pepper = Deno.env.get("RATE_LIMIT_PEPPER");
  if (!pepper) throw new Error("RATE_LIMIT_PEPPER is not configured");
  return await digest(`${pepper}:${requestIp(request)}`);
}

async function checkRateLimit(table: string, hash: string, limit: number, minutes: number): Promise<boolean> {
  const since = new Date(Date.now() - minutes * 60_000).toISOString();
  const rows = await getRows(
    table,
    `ip_hash=eq.${hash}&created_at=gte.${encodeURIComponent(since)}&select=id&limit=${limit}`
  );
  return rows.length < limit;
}

async function recordAttempt(table: string, hash: string): Promise<void> {
  await insertRows(table, [{ ip_hash: hash }]);
}

async function prepareUpload(body: Record<string, unknown>, request: Request): Promise<Response> {
  const ip = await ipHash(request);
  if (!await checkRateLimit("print_shop_upload_limits", ip, 10, 60)) {
    return respond({ error: "上传次数过多，请稍后再试。" }, 429);
  }

  const fileName = typeof body.name === "string" ? body.name.slice(0, 255) : "";
  const fileSize = Number(body.size);
  if (!fileName) return respond({ error: "缺少文件名。" }, 400);
  if (!Number.isSafeInteger(fileSize) || fileSize < 1 || fileSize > maxFileSize) {
    return respond({ error: "文件不能为空或超过 30 MB。" }, 413);
  }
  const extension = fileName.split(".").pop()?.toLowerCase() || "";
  if (!allowedExtensions.has(extension)) return respond({ error: "暂不支持此文件格式。" }, 415);
  const contentType = contentTypeByExtension[extension];

  const pageCount = Math.max(1, Math.min(10_000, Number(body.pageCount) || 1));
  const pageNote = String(body.pageNote || "页数为浏览器估算，请按打印预览确认。").slice(0, 200);
  const dateKey = chinaDateKey();
  const safeName = fileName.replace(/[^\p{L}\p{N}._-]/gu, "_").slice(0, 120) || `print-file.${extension}`;
  const path = `${dateKey}/${crypto.randomUUID()}-${safeName}`;
  await insertRows("print_shop_files", [{
    path,
    file_name: fileName,
    page_count: pageCount,
    page_note: pageNote,
    file_size: fileSize,
    content_type: contentType,
    date_key: dateKey,
    status: "pending"
  }]);
  try {
    const response = await adminFetch(`/storage/v1/object/upload/sign/${bucket}/${encodePath(path)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ upsert: false })
    });
    if (!response.ok) {
      await deleteRows("print_shop_files", `path=eq.${encodeURIComponent(path)}`);
      return respond({ error: "生成安全上传链接失败，请检查云端存储设置。" }, 502);
    }
    const signed = await response.json();
    await recordAttempt("print_shop_upload_limits", ip);
    return respond({
      path,
      token: signed.token,
      file: { path, name: fileName, pages: pageCount, pageNote, size: fileSize, dateKey }
    }, 201);
  } catch (error) {
    await deleteRows("print_shop_files", `path=eq.${encodeURIComponent(path)}`);
    throw error;
  }
}

async function confirmUpload(body: Record<string, unknown>): Promise<Response> {
  const path = body.path;
  const today = chinaDateKey();
  if (typeof path !== "string" || !path.startsWith(`${today}/`) || path.includes("..")) {
    return respond({ error: "文件路径无效或上传链接已过期。" }, 400);
  }
  const rows = await getRows(
    "print_shop_files",
    `path=eq.${encodeURIComponent(path)}&status=eq.pending&select=path,file_name,page_count,page_note,file_size,content_type,date_key&limit=1`
  );
  if (!rows.length) return respond({ error: "未找到待确认上传，请重新选择文件。" }, 404);
  const infoResponse = await adminFetch(`/storage/v1/object/info/${bucket}/${encodePath(path)}`);
  if (!infoResponse.ok) return respond({ error: "云端未找到上传的文件，请重试。" }, 404);
  await updateRows("print_shop_files", `path=eq.${encodeURIComponent(path)}&status=eq.pending`, {
    status: "uploaded",
    uploaded_at: new Date().toISOString()
  });
  const file = rows[0];
  return respond({
    file: {
      path: file.path,
      name: file.file_name,
      pages: file.page_count,
      pageNote: file.page_note,
      size: file.file_size,
      contentType: file.content_type,
      dateKey: file.date_key
    }
  }, 200);
}

async function uploadProxy(form: FormData): Promise<Response> {
  const path = form.get("path");
  const token = form.get("token");
  const file = form.get("file");
  const today = chinaDateKey();
  if (typeof path !== "string" || !path.startsWith(`${today}/`) || path.includes("..")) {
    return respond({ error: "文件路径无效或上传链接已过期。" }, 400);
  }
  if (typeof token !== "string" || token.length < 20 || token.length > 4096) {
    return respond({ error: "上传凭证无效或已过期。" }, 400);
  }
  if (!(file instanceof File) || file.size < 1 || file.size > maxFileSize) {
    return respond({ error: "文件为空或超过 30 MB。" }, 413);
  }

  const rows = await getRows(
    "print_shop_files",
    `path=eq.${encodeURIComponent(path)}&date_key=eq.${today}&status=eq.pending&select=file_size,content_type&limit=1`
  );
  if (!rows.length) return respond({ error: "未找到待上传文件，请重新选择。" }, 404);
  const record = rows[0];
  if (Number(record.file_size) !== file.size) {
    return respond({ error: "上传文件大小与申请信息不一致，请重新选择。" }, 400);
  }

  const uploadUrl = `/storage/v1/object/upload/sign/${bucket}/${encodePath(path)}?token=${encodeURIComponent(token)}`;
  const response = await adminFetch(uploadUrl, {
    method: "PUT",
    headers: {
      "Content-Type": String(record.content_type),
      "Cache-Control": "max-age=3600",
      "x-upsert": "false"
    },
    body: file
  });
  if (!response.ok) return respond({ error: `云端存储转存失败（HTTP ${response.status}）。` }, 502);
  return respond({ uploaded: true }, 200);
}

async function requirePin(request: Request, pin: unknown): Promise<Response | null> {
  const expectedPin = Deno.env.get("INBOX_PIN");
  const pepper = Deno.env.get("RATE_LIMIT_PEPPER");
  if (!expectedPin || !pepper) return respond({ error: "收件箱 PIN 尚未完成服务端配置。" }, 503);
  if (typeof pin !== "string" || pin.length < 6 || pin.length > 32) {
    return respond({ error: "请输入至少 6 位店主 PIN。" }, 400);
  }

  const ip = await ipHash(request);
  if (!await checkRateLimit("print_shop_inbox_failures", ip, 5, 15)) {
    return respond({ error: "PIN 错误次数过多，请 15 分钟后再试。" }, 429);
  }
  const valid = equalConstantTime(await digest(`${pepper}:${pin}`), await digest(`${pepper}:${expectedPin}`));
  if (!valid) {
    await recordAttempt("print_shop_inbox_failures", ip);
    return respond({ error: "PIN 不正确。" }, 401);
  }
  return null;
}

async function inboxAction(request: Request, body: Record<string, unknown>): Promise<Response> {
  const pinError = await requirePin(request, body.pin);
  if (pinError) return pinError;
  const action = body.operation;

  if (action === "list") {
    const today = chinaDateKey();
    const rows = await getRows(
      "print_shop_files",
      `date_key=eq.${today}&status=eq.uploaded&select=path,file_name,page_count,page_note,file_size,content_type,date_key,created_at&order=created_at.desc&limit=200`
    );
    return respond({ files: rows });
  }
  if (action === "delete") {
    const path = body.path;
    if (typeof path !== "string" || !path.startsWith(`${chinaDateKey()}/`) || path.includes("..")) {
      return respond({ error: "只能访问今天收件箱中的文件。" }, 400);
    }
    const matches = await getRows(
      "print_shop_files",
      `path=eq.${encodeURIComponent(path)}&status=eq.uploaded&select=path,file_name&limit=1`
    );
    if (!matches.length) return respond({ error: "未找到文件或文件已过期。" }, 404);

    const response = await adminFetch(`/storage/v1/object/${bucket}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prefixes: [path] })
    });
    if (!response.ok) return respond({ error: "删除云端文件失败。" }, 502);
    await deleteRows("print_shop_files", `path=eq.${encodeURIComponent(path)}`);
    return respond({ deleted: true });
  }
  return respond({ error: "不支持的收件箱操作。" }, 400);
}

async function cleanup(request: Request): Promise<Response> {
  const secret = Deno.env.get("CRON_SECRET");
  if (!secret || !equalConstantTime(request.headers.get("Authorization") || "", `Bearer ${secret}`)) {
    return respond({ error: "Unauthorized" }, 401);
  }
  const today = chinaDateKey();
  const uploadedRows = await getRows(
    "print_shop_files",
    `date_key=lt.${today}&status=eq.uploaded&select=path&order=date_key.asc&limit=1000`
  );
  const pendingTokenExpiry = new Date(Date.now() - 2 * 60 * 60_000 - 5 * 60_000).toISOString();
  const expiredPendingRows = await getRows(
    "print_shop_files",
    `date_key=lt.${today}&status=eq.pending&created_at=lt.${encodeURIComponent(pendingTokenExpiry)}&select=path&order=date_key.asc&limit=1000`
  );
  const rows = [...uploadedRows, ...expiredPendingRows];
  let removed = 0;
  for (let offset = 0; offset < rows.length; offset += 100) {
    const paths = rows.slice(offset, offset + 100).map((row) => row.path as string);
    const response = await adminFetch(`/storage/v1/object/${bucket}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prefixes: paths })
    });
    if (!response.ok) throw new Error(`Storage cleanup failed: ${response.status}`);
    const encodedPaths = paths.map((path) => `"${encodeURIComponent(path)}"`).join(",");
    await deleteRows("print_shop_files", `path=in.(${encodedPaths})`);
    removed += paths.length;
  }
  const yesterday = new Date(Date.now() - 24 * 60 * 60_000).toISOString();
  await deleteRows("print_shop_upload_limits", `created_at=lt.${encodeURIComponent(yesterday)}`);
  await deleteRows("print_shop_inbox_failures", `created_at=lt.${encodeURIComponent(yesterday)}`);
  return respond({ removed, date: today });
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return respond({ error: "Method not allowed" }, 405);
  try {
    if ((request.headers.get("content-type") || "").startsWith("multipart/form-data")) {
      const form = await request.formData();
      if (form.get("action") === "upload") return await uploadProxy(form);
      return respond({ error: "不支持的操作。" }, 400);
    }
    const body = await request.clone().json().catch(() => ({}));
    if (body.action === "cleanup") return await cleanup(request);
    if (typeof body !== "object" || body === null) return respond({ error: "无效请求。" }, 400);
    if (body.action === "prepare") return await prepareUpload(body as Record<string, unknown>, request);
    if (body.action === "confirm") return await confirmUpload(body as Record<string, unknown>);
    if (body.action === "inbox") {
      return await inboxAction(request, body as Record<string, unknown>);
    }
    return respond({ error: "不支持的操作。" }, 400);
  } catch (error) {
    console.error("print-shop-files request failed", error);
    return respond({ error: "云端文件服务暂不可用，请稍后重试。" }, 500);
  }
});
