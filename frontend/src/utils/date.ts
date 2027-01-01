import { format } from "date-fns";

// Ecuador (America/Guayaquil) = UTC-5, sin horario de verano
const ECUADOR_OFFSET_HOURS = -5;

/**
 * Convierte una fecha UTC a la hora local de Ecuador (UTC-5)
 * y la formatea con date-fns.
 *
 * Ej: 2027-01-02T23:39:30Z -> "02/01/2027 18:39"
 */
export function formatEcuador(
  date: string | Date | null | undefined,
  pattern = "dd/MM/yyyy HH:mm"
): string {
  if (!date) return "—";
  try {
    const d = typeof date === "string" ? new Date(date) : date;
    if (isNaN(d.getTime())) return "—";

    // Paso 1: obtener el tiempo UTC real
    const utcMs = d.getTime() + d.getTimezoneOffset() * 60000;
    // Paso 2: aplicar el offset de Ecuador (UTC-5)
    const ecuadorMs = utcMs + ECUADOR_OFFSET_HOURS * 3600000;
    const ecuadorDate = new Date(ecuadorMs);

    return format(ecuadorDate, pattern);
  } catch {
    return "—";
  }
}

/** Fecha corta Ecuador: "02/01/2027" */
export function formatDateEcuador(date: string | Date | null | undefined): string {
  return formatEcuador(date, "dd/MM/yyyy");
}

/** Hora corta Ecuador: "18:39" */
export function formatTimeEcuador(date: string | Date | null | undefined): string {
  return formatEcuador(date, "HH:mm");
}

/** Fecha y hora legible Ecuador: "sábado 02/01/2027 18:39" */
export function formatFullEcuador(date: string | Date | null | undefined): string {
  return formatEcuador(date, "EEEE dd/MM/yyyy HH:mm");
}
