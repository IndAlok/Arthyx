import { createClient, SupabaseClient } from "@supabase/supabase-js";

let supabaseInstance: SupabaseClient | null = null;
let supabaseAdminInstance: SupabaseClient | null = null;

function getSupabaseUrl(): string | undefined {
  return process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
}

function getSupabaseAnonKey(): string | undefined {
  return (
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY
  );
}

function getSupabaseServiceRoleKey(): string | undefined {
  return (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_KEY
  );
}

export function isSupabaseDormancyError(message: string): boolean {
  const normalized = message.toLowerCase();
  return (
    normalized.includes("project has been paused") ||
    normalized.includes("project is paused") ||
    normalized.includes("inactivity") ||
    normalized.includes("540")
  );
}

function formatSupabaseError(action: string, message: string): Error {
  if (isSupabaseDormancyError(message)) {
    return new Error(
      `Supabase is unavailable because the project appears paused due to inactivity. ${action} can resume after the project wakes up, or you can avoid future pauses by upgrading the Supabase project.`,
    );
  }

  return new Error(`${action}: ${message}`);
}

function getSupabaseClient(): SupabaseClient {
  if (supabaseInstance) {
    return supabaseInstance;
  }

  const supabaseUrl = getSupabaseUrl();
  const supabaseKey = getSupabaseAnonKey();

  if (!supabaseUrl || !supabaseKey) {
    const missing: string[] = [];
    if (!supabaseUrl)
      missing.push("NEXT_PUBLIC_SUPABASE_URL (or SUPABASE_URL)");
    if (!supabaseKey)
      missing.push("NEXT_PUBLIC_SUPABASE_ANON_KEY (or SUPABASE_ANON_KEY)");
    throw new Error(
      `Supabase URL and Key are required. Missing: ${missing.join(", ")}. ` +
        "For client-side uploads, you must set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.",
    );
  }

  supabaseInstance = createClient(supabaseUrl, supabaseKey);
  return supabaseInstance;
}

function getSupabaseAdminClient(): SupabaseClient {
  if (supabaseAdminInstance) {
    return supabaseAdminInstance;
  }

  const supabaseUrl = getSupabaseUrl();

  // Server-only key. In Supabase dashboard this is typically labeled as the "Secret key".
  // Do NOT expose this to the browser (never put it in NEXT_PUBLIC_*).
  const serviceRoleKey = getSupabaseServiceRoleKey();

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error(
      "Supabase admin client not configured. Set SUPABASE_SERVICE_ROLE_KEY (server-only) and SUPABASE_URL/NEXT_PUBLIC_SUPABASE_URL.",
    );
  }

  supabaseAdminInstance = createClient(supabaseUrl, serviceRoleKey);
  return supabaseAdminInstance;
}

export async function uploadFile(
  file: File,
  bucket: string = "documents",
): Promise<{ url: string; path: string }> {
  const supabase = getSupabaseClient();
  const timestamp = Date.now();
  const safeName = file.name.replace(/[^a-zA-Z0-9.-]/g, "_");
  const path = `${timestamp}_${safeName}`;

  const { data, error } = await supabase.storage
    .from(bucket)
    .upload(path, file, {
      cacheControl: "3600",
      upsert: false,
    });

  if (error) {
    throw formatSupabaseError("Upload failed", error.message);
  }

  const { data: urlData } = supabase.storage
    .from(bucket)
    .getPublicUrl(data.path);

  return {
    url: urlData.publicUrl,
    path: data.path,
  };
}

export async function deleteFile(
  path: string,
  bucket: string = "documents",
): Promise<void> {
  const supabase = getSupabaseClient();
  const { error } = await supabase.storage.from(bucket).remove([path]);
  if (error) {
    throw formatSupabaseError("Delete failed", error.message);
  }
}

export async function deleteFileAdmin(
  path: string,
  bucket: string = "documents",
): Promise<void> {
  const supabase = getSupabaseAdminClient();
  const { error } = await supabase.storage.from(bucket).remove([path]);
  if (error) {
    throw formatSupabaseError("Admin delete failed", error.message);
  }
}

export async function getSignedUploadUrl(
  filename: string,
  bucket: string = "documents",
): Promise<{ signedUrl: string; path: string }> {
  const supabase = getSupabaseClient();
  const timestamp = Date.now();
  const safeName = filename.replace(/[^a-zA-Z0-9.-]/g, "_");
  const path = `${timestamp}_${safeName}`;

  const { data, error } = await supabase.storage
    .from(bucket)
    .createSignedUploadUrl(path);

  if (error) {
    throw formatSupabaseError("Signed URL failed", error.message);
  }

  return {
    signedUrl: data.signedUrl,
    path: data.path,
  };
}

export async function probeSupabase(): Promise<{
  status: "ok" | "error";
  detail: string;
  httpStatus?: number;
}> {
  const supabaseUrl = getSupabaseUrl();
  const supabaseKey = getSupabaseServiceRoleKey() || getSupabaseAnonKey();

  if (!supabaseUrl || !supabaseKey) {
    return {
      status: "error",
      detail: "Supabase environment variables are missing",
    };
  }

  try {
    const response = await fetch(`${supabaseUrl}/rest/v1/`, {
      headers: {
        apikey: supabaseKey,
        Authorization: `Bearer ${supabaseKey}`,
      },
      cache: "no-store",
    });

    if (response.ok) {
      return {
        status: "ok",
        detail: "Supabase REST API reachable",
        httpStatus: response.status,
      };
    }

    const responseText = await response.text().catch(() => "");
    const detail = responseText || response.statusText || "Unknown error";

    if (isSupabaseDormancyError(detail) || response.status === 540) {
      return {
        status: "error",
        detail: "Supabase project appears paused due to inactivity",
        httpStatus: response.status,
      };
    }

    return {
      status: "error",
      detail: `Supabase probe failed: HTTP ${response.status}`,
      httpStatus: response.status,
    };
  } catch (error) {
    return {
      status: "error",
      detail: `Supabase probe failed: ${String(error)}`,
    };
  }
}
