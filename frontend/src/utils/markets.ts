// Etiquetas legibles de mercados y selecciones (fútbol + otros deportes)

const MARKET_LABELS: Record<string, string> = {
  "1X2": "1X2",
  double_chance: "Doble oportunidad",
  draw_no_bet: "Sin empate",
  btts: "Ambos marcan",
  over_0_5: "Total goles",
  over_1_5: "Total goles",
  over_2_5: "Total goles",
  over_3_5: "Total goles",
  under_0_5: "Total goles",
  under_1_5: "Total goles",
  under_2_5: "Total goles",
  under_3_5: "Total goles",
  total_corners: "Tiros de esquina",
  cards: "Tarjetas amarillas",
  moneyline: "Ganador",
  total_points: "Total de puntos",
  total_goals: "Total de goles",
};

const SELECTION_LABELS: Record<string, string> = {
  home: "Gana local",
  away: "Gana visitante",
  draw: "Empate",
  home_draw: "Local o empate (1X)",
  draw_away: "Empate o visitante (X2)",
  home_away: "Sin empate (12)",
  yes: "Sí",
  no: "No",
  over: "Más de 2.5 goles",
  under: "Menos de 2.5 goles",
};

function parseLine(s: string): { side: string; line: string } | null {
  const m = /^(over|under)_([0-9]+(?:_[0-9]+)?)$/.exec(s || "");
  return m ? { side: m[1], line: m[2].replace("_", ".") } : null;
}

export function marketLabel(market: string): string {
  return MARKET_LABELS[market] || market;
}

export function selectionLabel(selection: string, market: string): string {
  const l = parseLine(selection);
  if (l && ["total_corners", "cards", "total_points", "total_goals"].includes(market)) {
    const noun =
      market === "total_corners"
        ? "tiros de esquina"
        : market === "cards"
        ? "tarjetas amarillas"
        : market === "total_points"
        ? "puntos"
        : "goles";
    return l.side === "over" ? `Más de ${l.line} ${noun}` : `Menos de ${l.line} ${noun}`;
  }

  if (/^over_\d+_\d+$/.test(market) && (selection === "over" || selection === "under")) {
    const line = market.replace("over_", "").replace("_", ".");
    return selection === "over" ? `Más de ${line} goles` : `Menos de ${line} goles`;
  }

  if (l && market === "1X2") {
    // selecciones con línea no aplicables a 1X2
  }

  return SELECTION_LABELS[selection] || selection;
}
