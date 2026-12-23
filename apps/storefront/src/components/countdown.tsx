"use client";
import { useEffect, useState } from "react";

const UNITS = [
  { label: "Días", seconds: 86_400, mod: Number.POSITIVE_INFINITY },
  { label: "Horas", seconds: 3_600, mod: 24 },
  { label: "Minutos", seconds: 60, mod: 60 },
  { label: "Segundos", seconds: 1, mod: 60 },
] as const;

/** Cuánto falta, por unidad; nunca negativo. */
export function timeLeft(endsAt: number, now: number): { label: string; value: number }[] {
  const total = Math.trunc(Math.max(0, endsAt - now) / 1000);
  return UNITS.map(({ label, seconds, mod }) => ({
    label,
    value: Math.trunc(total / seconds) % mod,
  }));
}

/** Cuenta regresiva de la campaña (WP-S12). El HTML estático trae la del momento del build. */
export function Countdown({
  endsAt,
  label,
  initialNow,
}: {
  endsAt: number;
  label: string;
  initialNow: number;
}) {
  const [now, setNow] = useState(initialNow);
  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <div className="countdown">
      <p>{label}</p>
      {/* Sin anuncios por segundo: el lector de pantalla lo lee cuando llega a él. */}
      <div role="timer" aria-live="off">
        {timeLeft(endsAt, now).map((unit) => (
          <span key={unit.label}>
            <strong>{String(unit.value).padStart(2, "0")}</strong>
            <small>{unit.label}</small>
          </span>
        ))}
      </div>
    </div>
  );
}
