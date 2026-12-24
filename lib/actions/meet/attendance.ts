"use server";

import { supabaseAdmin } from "@/lib/supabase/service_role";
import { getCachedUser } from "@/lib/auth/cached-user";
import { revalidatePath } from "next/cache";
import crypto from "crypto";
import { requireMeet } from "@/lib/permissions/meet";

function getAttendanceSecret(): string {
  const secret =
    process.env.MEET_ATTENDANCE_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXTAUTH_SECRET ||
    process.env.JWT_SECRET;
  if (!secret) {
    throw new Error("Attendance signing secret is not configured.");
  }
  return secret;
}

export async function markAttendance(
  sessionId: string,
  userId: string,
  status: "present" | "late" | "absent" | "excused",
  method: "qr" | "video" | "self" | "manual" = "manual",
  lateMinutes: number = 0,
  qrToken?: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const { user } = await getCachedUser();
    if (!user) return { success: false, error: "Authentication required" };
    const actorId = user.id;

    // Require Meet access to this session (handles confidentiality & participant/organizer membership)
    const viewAuth = await requireMeet("MEET_VIEW", { sessionId });
    if (!viewAuth.allowed) {
      return { success: false, error: viewAuth.error || "Permission denied for this session." };
    }

    let resolvedStatus = status;
    let resolvedLateMinutes = Math.max(0, Number(lateMinutes) || 0);

    // S2 & E-9: Prevent marking others present without organizer, chair, or manager role; validate self check-in cleanly
    if (userId !== actorId) {
      const auth = await requireMeet("MEET_SESSION_RUN", {
        sessionId,
        requireOrganizerOrChair: true,
      });
      if (!auth.allowed) {
        return {
          success: false,
          error: "Permission denied: Only session organizers, chairs, or meeting managers can mark attendance for other participants.",
        };
      }
    } else {
      const managerAuth = await requireMeet("MEET_SESSION_RUN", {
        sessionId,
        requireOrganizerOrChair: true,
      });
      if (!managerAuth.allowed) {
        // Verify attendee membership on self check-in
        const { data: attRow } = await supabaseAdmin
          .from("meet_session_attendees")
          .select("id")
          .eq("session_id", sessionId)
          .eq("user_id", actorId)
          .maybeSingle();
        if (!attRow) {
          return { success: false, error: "Only invited session participants can check in." };
        }
        if (method === "qr") {
          const parts = String(qrToken || "").split(":");
          const [, tokenSessionId, expStr, sig] = parts;
          const expSec = Number(expStr);
          if (parts[0] !== "CHANDAK_MEET_QR" || tokenSessionId !== sessionId || !Number.isFinite(expSec) || expSec < Math.floor(Date.now() / 1000)) {
            return { success: false, error: "QR check-in code is invalid or expired." };
          }
          const expectedHash = crypto.createHmac("sha256", getAttendanceSecret()).update(`${sessionId}:${expStr}`).digest("hex").slice(0, 16);
          if (sig !== expectedHash) {
            return { success: false, error: "QR check-in signature verification failed." };
          }
        }
        // Standard self check-ins cannot self-grant "excused" or manipulate past manual states
        if (resolvedStatus === "excused") resolvedStatus = "present";
      }
    }

    const now = new Date().toISOString();

    const { error } = await supabaseAdmin
      .from("meet_session_attendees")
      .update({
        attendance: resolvedStatus,
        check_in_at: resolvedStatus === "present" || resolvedStatus === "late" ? now : null,
        check_in_method: method,
        late_minutes: resolvedLateMinutes,
        marked_by: actorId,
      })
      .eq("session_id", sessionId)
      .eq("user_id", userId);

    if (error) throw error;

    // Audit log
    await supabaseAdmin.from("meet_activity_log").insert({
      entity_type: "session_attendee",
      entity_id: `${sessionId}:${userId}`,
      action: "attendance_marked",
      field: "attendance",
      new_value: status,
      user_id: actorId,
      channel: method === "qr" ? "qr" : "web",
    });

    revalidatePath(`/meet/sessions/${sessionId}`);
    revalidatePath(`/meet/live/${sessionId}`);
    return { success: true };
  } catch (err: any) {
    console.error("Error marking attendance:", err);
    return { success: false, error: err.message };
  }
}

export async function generateSessionCheckInQR(sessionId: string): Promise<{ qrString: string; expiresAt: number; error?: string }> {
  try {
    const auth = await requireMeet("MEET_SESSION_RUN", { sessionId });
    if (!auth.allowed) {
      return { qrString: "", expiresAt: 0, error: auth.error || "Permission denied" };
    }

    const expiresAt = Math.floor(Date.now() / 1000) + 60; // 60s rotating window
    const secret = getAttendanceSecret();
    const hash = crypto.createHmac("sha256", secret).update(`${sessionId}:${expiresAt}`).digest("hex");
    const qrString = `CHANDAK_MEET_QR:${sessionId}:${expiresAt}:${hash.slice(0, 16)}`;
    return { qrString, expiresAt };
  } catch (err: any) {
    return { qrString: "", expiresAt: 0, error: err.message };
  }
}

export async function checkInWithQR(
  sessionId: string,
  qrToken: string
): Promise<{ success: boolean; message: string; status?: string; lateMinutes?: number }> {
  try {
    const { user } = await getCachedUser();
    if (!user) return { success: false, message: "Please log in to check in" };

    const parts = qrToken.split(":");
    if (parts.length !== 4 || parts[0] !== "CHANDAK_MEET_QR") {
      return { success: false, message: "Invalid check-in QR code" };
    }

    const [, tokenSessionId, expiresStr, hashSub] = parts;
    if (tokenSessionId !== sessionId) {
      return { success: false, message: "QR code belongs to a different session" };
    }

    const expiresAt = parseInt(expiresStr, 10);
    if (Date.now() / 1000 > expiresAt + 60) {
      return { success: false, message: "QR code has expired. Please rescan fresh code." };
    }

    // Verify HMAC using dynamic server secret
    const secret = getAttendanceSecret();
    const expected = crypto.createHmac("sha256", secret).update(`${sessionId}:${expiresAt}`).digest("hex").slice(0, 16);
    if (hashSub !== expected) {
      return { success: false, message: "Security signature mismatch on QR code" };
    }

    // Check session scheduled start for late calculation (> 5 min late)
    const { data: session } = await supabaseAdmin
      .from("meet_sessions")
      .select("scheduled_start")
      .eq("id", sessionId)
      .single();

    let lateMinutes = 0;
    let attendanceStatus: "present" | "late" = "present";

    if (session?.scheduled_start) {
      const scheduledMs = new Date(session.scheduled_start).getTime();
      const diffMinutes = Math.floor((Date.now() - scheduledMs) / 60000);
      if (diffMinutes > 5) {
        lateMinutes = diffMinutes;
        attendanceStatus = "late";
      }
    }

    // Mark check-in
    const res = await markAttendance(sessionId, user.id, attendanceStatus, "qr", lateMinutes);
    if (!res.success) {
      return { success: false, message: res.error || "Failed to record check-in" };
    }

    return {
      success: true,
      message: attendanceStatus === "late" ? `Checked in late by ${lateMinutes} minutes` : "Checked in successfully",
      status: attendanceStatus,
      lateMinutes,
    };
  } catch (err: any) {
    console.error("Error checking in with QR:", err);
    return { success: false, message: err.message };
  }
}
