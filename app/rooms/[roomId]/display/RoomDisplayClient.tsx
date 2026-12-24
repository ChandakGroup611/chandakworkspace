"use client";

import React, { useState, useEffect, useTransition } from "react";
import {
  Users, Monitor, Wifi, Clock, QrCode, AlertCircle, CheckCircle2,
  Calendar, RefreshCw, Plus, ShieldCheck, Flame, ChevronRight, X
} from "lucide-react";
import {
  bookNowFromDisplay,
  endEarlyFromDisplay,
  extendFromDisplay,
  getRoomDisplayData,
} from "@/lib/actions/meet/rooms";
import { toast } from "react-toastify";
import { confirmAction } from "@/components/ui/feedback/confirm";

interface Props {
  initialData: any;
  roomId: string;
}

export default function RoomDisplayClient({ initialData, roomId }: Props) {
  const [data, setData] = useState(initialData);
  const [currentTime, setCurrentTime] = useState(new Date());
  const [isPending, startTransition] = useTransition();
  const [shiftOffset, setShiftOffset] = useState({ x: 0, y: 0 });
  const [isReportOpen, setIsReportOpen] = useState(false);
  const [reportText, setReportText] = useState("");

  // Auto-refresh display data every 30s & update clock every second
  useEffect(() => {
    const clockInterval = setInterval(() => {
      setCurrentTime(new Date());
    }, 1000);

    const refreshInterval = setInterval(async () => {
      const fresh = await getRoomDisplayData(roomId);
      if (fresh?.room) setData(fresh);
    }, 30000);

    // Burn-in protection: shift layout by ±2px every 60s
    const burnInInterval = setInterval(() => {
      setShiftOffset({
        x: Math.floor(Math.random() * 5) - 2,
        y: Math.floor(Math.random() * 5) - 2,
      });
    }, 60000);

    return () => {
      clearInterval(clockInterval);
      clearInterval(refreshInterval);
      clearInterval(burnInInterval);
    };
  }, [roomId]);

  const handleBookNow = (minutes: number) => {
    startTransition(async () => {
      const res = await bookNowFromDisplay(roomId, minutes);
      if (res.success) {
        toast.success(res.message);
        const fresh = await getRoomDisplayData(roomId);
        setData(fresh);
      } else {
        toast.error(res.message);
      }
    });
  };

  const handleEndEarly = async () => {
    if (!(await confirmAction("End current meeting and make room available immediately?"))) return;
    startTransition(async () => {
      const res = await endEarlyFromDisplay(roomId);
      if (res.success) {
        toast.success("Room released and marked available.");
        const fresh = await getRoomDisplayData(roomId);
        setData(fresh);
      }
    });
  };

  const handleExtend = (extraMinutes: number) => {
    startTransition(async () => {
      const res = await extendFromDisplay(roomId, extraMinutes);
      if (res.success) {
        toast.success(res.message);
        const fresh = await getRoomDisplayData(roomId);
        setData(fresh);
      } else {
        toast.error(res.message);
      }
    });
  };

  const room = data.room;
  const status = data.status; // 'available' | 'in_use' | 'starting_soon'
  const current = data.currentBooking;
  const nextBookings = data.nextBookings || [];

  // Compute progress percent if current meeting
  let progressPercent = 0;
  if (current) {
    const startMs = new Date(current.start_at).getTime();
    const endMs = new Date(current.end_at).getTime();
    const nowMs = currentTime.getTime();
    progressPercent = Math.min(100, Math.max(0, ((nowMs - startMs) / (endMs - startMs)) * 100));
  }

  // Next available time
  const nextStartTime = nextBookings[0]
    ? new Date(nextBookings[0].startAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : "End of Day";

  return (
    <div
      style={{
        transform: `translate(${shiftOffset.x}px, ${shiftOffset.y}px)`,
        transition: "transform 1s ease-in-out",
      }}
      data-theme="control-room"
      data-mode="dark"
      className="min-h-screen bg-background text-foreground flex flex-col font-sans select-none overflow-hidden"
    >
      {/* Top Bar: Room Master & Live Clock */}
      <header className="px-8 py-5 border-b border-border bg-surface flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-black tracking-tight text-heading">{room.name}</h1>
            <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-sunken text-subtle border border-border">
              {room.location || "Head Office"} {room.floor ? `· Floor ${room.floor}` : ""}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs text-muted mt-1">
            <span className="flex items-center gap-1">
              <Users className="w-3.5 h-3.5 text-info" /> Max {room.capacity} seats
            </span>
            <span className="flex items-center gap-1">
              <Monitor className="w-3.5 h-3.5 text-success" /> Teams VC &amp; Projector
            </span>
            <span className="flex items-center gap-1">
              <Wifi className="w-3.5 h-3.5 text-accent" /> High-speed Wi-Fi
            </span>
          </div>
        </div>

        <div className="text-right">
          <div className="text-3xl font-black font-mono tracking-tight text-heading">
            {currentTime.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
          </div>
          <div className="text-xs text-muted font-medium">
            {currentTime.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "short", year: "numeric" })}
          </div>
        </div>
      </header>

      {/* Massive Status Band (3m readability) */}
      <div
        className={`px-8 py-6 flex flex-wrap items-center justify-between gap-4 border-y transition-colors duration-500 ${
          status === "in_use"
            ? "bg-danger-soft border-danger-border text-danger-text"
            : status === "starting_soon"
            ? "bg-warning-soft border-warning-border text-warning-text"
            : "bg-success-soft border-success-border text-success-text"
        }`}
      >
        <div className="flex items-center gap-4">
          <div
            className={`w-6 h-6 rounded-full animate-pulse ${
              status === "in_use"
                ? "bg-danger ring-4 ring-danger/30"
                : status === "starting_soon"
                ? "bg-warning ring-4 ring-warning/30"
                : "bg-success ring-4 ring-success/30"
            }`}
          />
          <div>
            <h2 className="text-2xl sm:text-3xl font-black tracking-wider uppercase">
              {status === "in_use"
                ? "In Use · Do Not Disturb"
                : status === "starting_soon"
                ? "Meeting Starting Soon"
                : `Available until ${nextStartTime}`}
            </h2>
            <p className="text-xs font-semibold opacity-80 mt-0.5">
              {status === "in_use"
                ? `Reserved until ${new Date(current.end_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
                : status === "starting_soon"
                ? "Pre-booking window active · please prepare to vacate"
                : "Free for ad-hoc collaborative work or instant booking"}
            </p>
          </div>
        </div>

        {/* Ad-Hoc Booking Buttons (If Available) */}
        {status === "available" && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-muted mr-2 uppercase tracking-wider">Book Now:</span>
            {[15, 30, 60].map((mins) => (
              <button
                type="button"
                key={mins}
                onClick={() => handleBookNow(mins)}
                disabled={isPending}
                className="px-4 py-2 text-sm font-bold rounded-lg bg-success hover:opacity-90 text-primary-foreground shadow-lg transition-transform active:scale-95"
              >
                +{mins}m
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Main Body Grid */}
      <div className="flex-1 p-8 grid grid-cols-1 lg:grid-cols-3 gap-6 overflow-hidden">
        {/* Left Column: Current Meeting & QR Check-in */}
        <div className="lg:col-span-2 flex flex-col gap-6">
          {current ? (
            <div className="p-6 rounded-2xl bg-surface border border-border shadow-xl flex flex-col justify-between flex-1">
              <div>
                <div className="flex items-center justify-between text-xs text-muted mb-2">
                  <span className="font-bold text-danger-text uppercase tracking-wider">Active Session</span>
                  <span>
                    {new Date(current.start_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} –{" "}
                    {new Date(current.end_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  </span>
                </div>

                <h3 className="text-2xl font-bold text-heading mb-2">{current.title}</h3>

                {/* Organizer details */}
                <div className="flex items-center gap-3 mt-4 p-3 rounded-xl bg-sunken border border-border">
                  <div className="w-12 h-12 rounded-full bg-info flex items-center justify-center font-bold text-lg text-primary-foreground">
                    {current.organizerName.charAt(0)}
                  </div>
                  <div>
                    <span className="text-xs text-muted block font-medium">Booked By</span>
                    <span className="text-base font-bold text-foreground">{current.organizerName}</span>
                  </div>
                </div>

                {/* Progress bar */}
                <div className="mt-6">
                  <div className="flex items-center justify-between text-xs text-muted mb-1.5 font-medium">
                    <span>Meeting Progress</span>
                    <span>{Math.round(progressPercent)}% elapsed</span>
                  </div>
                  <div className="h-3 w-full bg-sunken rounded-full overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-info to-danger transition-all duration-1000"
                      style={{ width: `${progressPercent}%` }}
                    />
                  </div>
                </div>
              </div>

              {/* Host Quick Actions */}
              <div className="flex flex-wrap items-center gap-3 mt-8 pt-6 border-t border-border">
                <button
                  type="button"
                  onClick={handleEndEarly}
                  disabled={isPending}
                  className="px-5 py-2.5 text-xs font-bold rounded-lg bg-sunken hover:bg-surface-hover text-danger-text border border-danger-border transition-colors"
                >
                  End Meeting Early
                </button>
                <button
                  type="button"
                  onClick={() => handleExtend(15)}
                  disabled={isPending}
                  className="px-5 py-2.5 text-xs font-bold rounded-lg bg-sunken hover:bg-surface-hover text-info-text border border-info-border transition-colors"
                >
                  Extend 15 min
                </button>
              </div>
            </div>
          ) : (
            <div className="p-8 rounded-2xl bg-surface border border-border shadow-xl flex flex-col items-center justify-center text-center flex-1">
              <CheckCircle2 className="w-16 h-16 text-success mb-3" />
              <h3 className="text-xl font-bold text-heading">Room is Currently Available</h3>
              <p className="text-xs text-muted mt-1 max-w-sm">
                No active meeting booked for this slot. Feel free to use this space or book immediately using the buttons above.
              </p>
            </div>
          )}
        </div>

        {/* Right Column: Upcoming Schedule & QR Code */}
        <div className="flex flex-col gap-6">
          {/* Upcoming Schedule Card */}
          <div className="p-5 rounded-2xl bg-surface border border-border shadow-xl flex-1 flex flex-col">
            <h4 className="text-xs font-bold text-subtle uppercase tracking-wider mb-4 flex items-center gap-2">
              <Calendar className="w-4 h-4 text-info" /> Today&apos;s Upcoming Meetings
            </h4>

            <div className="flex-1 space-y-3 overflow-y-auto">
              {nextBookings.length === 0 ? (
                <p className="text-xs text-muted py-6 text-center">No further bookings scheduled today.</p>
              ) : (
                nextBookings.map((b: any, idx: number) => (
                  <div key={idx} className="p-3.5 rounded-xl bg-sunken border border-border text-xs">
                    <div className="flex items-center justify-between text-muted mb-1">
                      <span className="font-bold text-info">
                        {new Date(b.startAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} –{" "}
                        {new Date(b.endAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                      </span>
                    </div>
                    <span className="font-bold text-foreground block text-sm">{b.title}</span>
                    <span className="text-muted text-[11px] mt-0.5 block">Host: {b.organizerName}</span>
                  </div>
                ))
              )}
            </div>

            {/* Bottom QR Check-in Box */}
            <div className="mt-4 pt-4 border-t border-border flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div data-theme="chandak-classic" data-mode="light" className="p-2 bg-surface rounded-lg border border-border">
                  <QrCode className="w-10 h-10 text-foreground" />
                </div>
                <div>
                  <span className="text-xs font-bold text-foreground block">Touchless Check-in</span>
                  <span className="text-[11px] text-muted">Scan with mobile app</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsReportOpen(true)}
                className="text-[11px] text-muted hover:text-foreground underline"
              >
                Report a problem
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Problem Report Modal */}
      {isReportOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="bg-surface border border-border rounded-xl max-w-sm w-full p-5 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <h4 className="text-sm font-bold text-heading flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 text-warning" /> Report Room Issue
              </h4>
              <button type="button" aria-label="Close report issue modal" onClick={() => setIsReportOpen(false)} className="text-muted hover:text-foreground">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="py-4 text-xs space-y-3">
              <textarea
                rows={3}
                value={reportText}
                onChange={(e) => setReportText(e.target.value)}
                placeholder="e.g. Projector HDMI cable loose, AC cooling issue..."
                className="w-full p-2.5 bg-background border border-border rounded-lg text-foreground focus:outline-none focus:border-primary"
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
              <button
                type="button"
                onClick={() => setIsReportOpen(false)}
                className="px-3 py-1.5 text-xs rounded border border-border text-subtle hover:bg-surface-hover"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  toast.success("Helpdesk ticket raised for Admin department");
                  setIsReportOpen(false);
                  setReportText("");
                }}
                className="px-4 py-1.5 text-xs font-bold rounded bg-primary hover:bg-primary-hover text-primary-foreground"
              >
                Submit Ticket
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
