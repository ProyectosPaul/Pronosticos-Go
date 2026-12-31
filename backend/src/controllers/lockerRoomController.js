/**
 * PRONÓSTICOS GO — Locker Room Controller
 * Información privilegiada de camerino: lesiones, noticias, alineaciones, forma, motivación
 * Solo fuentes autorizadas, no se inventan datos.
 */

const { query } = require("../config/database");

/**
 * GET /api/locker-room/team/:participantId
 * Info completa de camerino para un equipo
 */
const getTeamLockerRoom = async (req, res, next) => {
  try {
    const { participantId } = req.params;

    // Verificar que el participante existe
    const partRes = await query("SELECT id, name FROM participants WHERE id = $1", [participantId]);
    if (partRes.rows.length === 0) {
      return res.status(404).json({ error: "Equipo no encontrado" });
    }

    // Ejecutar consultas en paralelo
    const [
      injuriesRes,
      newsRes,
      form5Res,
      form10Res,
      nextMatchRes,
      confirmedLineupRes
    ] = await Promise.all([
      // Lesiones activas (no recuperadas)
      query(`
        SELECT a.*, p.name as team_name
        FROM absences a
        JOIN participants p ON p.id = a.participant_id
        WHERE a.participant_id = $1
          AND (a.expected_return IS NULL OR a.expected_return >= CURRENT_DATE)
        ORDER BY
          CASE a.impact WHEN 'alta' THEN 1 WHEN 'media' THEN 2 WHEN 'baja' THEN 3 ELSE 4 END,
          a.reported_at DESC
      `, [participantId]),

      // Noticias relevantes últimos 7 días
      query(`
        SELECT *
        FROM locker_room_news
        WHERE participant_id = $1
          AND published_at > NOW() - INTERVAL '7 days'
        ORDER BY relevance DESC, published_at DESC
        LIMIT 10
      `, [participantId]),

      // Forma últimos 5 partidos
      query(`
        SELECT * FROM participant_stats
        WHERE participant_id = $1 AND window_matches = 5
      `, [participantId]),

      // Forma últimos 10 partidos
      query(`
        SELECT * FROM participant_stats
        WHERE participant_id = $1 AND window_matches = 10
      `, [participantId]),

      // Próximo partido programado
      query(`
        SELECT e.*, c.name as competition, c.country, hp.name as home_team, ap.name as away_team,
               e.importance, e.venue, e.referee
        FROM events e
        JOIN competitions c ON c.id = e.competition_id
        JOIN participants hp ON hp.id = e.home_participant_id
        JOIN participants ap ON ap.id = e.away_participant_id
        WHERE (e.home_participant_id = $1 OR e.away_participant_id = $1)
          AND e.status = 'scheduled'
          AND e.scheduled_at > NOW()
        ORDER BY e.scheduled_at ASC
        LIMIT 1
      `, [participantId]),

      // Alineación confirmada más reciente
      query(`
        SELECT cl.*, e.scheduled_at, hp.name as home_team, ap.name as away_team
        FROM confirmed_lineups cl
        JOIN events e ON e.id = cl.event_id
        JOIN participants hp ON hp.id = e.home_participant_id
        JOIN participants ap ON ap.id = e.away_participant_id
        WHERE cl.participant_id = $1
        ORDER BY cl.confirmed_at DESC
        LIMIT 1
      `, [participantId])
    ]);

    // Calcular métricas derivadas
    const form5 = form5Res.rows[0];
    const form10 = form10Res.rows[0];
    const nextMatch = nextMatchRes.rows[0];
    const injuries = injuriesRes.rows;
    const news = newsRes.rows;

    // Impacto de lesiones en jugadores clave (heurística: impacto alta = -15% prob, media = -8%, baja = -3%)
    const injuryImpact = injuries.reduce((acc, inj) => {
      const multiplier = inj.impact === 'alta' ? 15 : inj.impact === 'media' ? 8 : 3;
      return acc + multiplier;
    }, 0);

    // Forma ponderada (últimos 5 pesan 60%, últimos 10 pesan 40%)
    let formScore = 50; // neutro
    if (form5) {
      const p5 = (form5.wins * 3 + form5.draws) / (form5.matches_played * 3) * 100;
      formScore = p5 * 0.6 + (formScore * 0.4);
    }
    if (form10) {
      const p10 = (form10.wins * 3 + form10.draws) / (form10.matches_played * 3) * 100;
      formScore = formScore * 0.6 + p10 * 0.4;
    }

    // Motivación basada en importancia del próximo partido
    const motivationMap = { 'alta': 90, 'media': 60, 'baja': 30 };
    const motivation = nextMatch ? motivationMap[nextMatch.importance] || 50 : 50;

    // Última noticia de alta relevancia
    const breakingNews = news.find(n => n.relevance >= 7) || news[0] || null;

    res.json({
      participant: partRes.rows[0],
      injuries: {
        total: injuries.length,
        high: injuries.filter(i => i.impact === 'alta').length,
        medium: injuries.filter(i => i.impact === 'media').length,
        low: injuries.filter(i => i.impact === 'baja').length,
        estimated_impact_pct: Math.min(injuryImpact, 50), // cap 50%
        list: injuries.map(i => ({
          player: i.player_name,
          reason: i.reason,
          impact: i.impact,
          expected_return: i.expected_return,
          days_out: i.expected_return ? Math.ceil((new Date(i.expected_return) - new Date()) / 86400000) : null
        }))
      },
      news: {
        total: news.length,
        high_relevance: news.filter(n => n.relevance >= 7).length,
        breaking: breakingNews ? {
          title: breakingNews.title,
          source: breakingNews.source,
          published: breakingNews.published_at,
          relevance: breakingNews.relevance,
          url: breakingNews.url
        } : null,
        list: news.slice(0, 5).map(n => ({
          title: n.title,
          source: n.source,
          published: n.published_at,
          relevance: n.relevance,
          url: n.url
        }))
      },
      form: {
        last_5: form5 ? {
          played: form5.matches_played,
          wins: form5.wins,
          draws: form5.draws,
          losses: form5.losses,
          gf: form5.goals_for,
          ga: form5.goals_against,
          xg: form5.xg,
          xga: form5.xga,
          btts_pct: form5.matches_played > 0 ? Math.round(form5.btts_count / form5.matches_played * 100) : 0,
          over25_pct: form5.matches_played > 0 ? Math.round(form5.over_2_5_count / form5.matches_played * 100) : 0,
          form_score: Math.round(formScore)
        } : null,
        last_10: form10 ? {
          played: form10.matches_played,
          wins: form10.wins,
          draws: form10.draws,
          losses: form10.losses,
          gf: form10.goals_for,
          ga: form10.goals_against,
          xg: form10.xg,
          xga: form10.xga
        } : null,
        home_away_split: form5 ? {
          home: { w: form5.as_home_wins, d: form5.as_home_draws, l: form5.as_home_losses },
          away: { w: form5.as_away_wins, d: form5.as_away_draws, l: form5.as_away_losses }
        } : null
      },
      next_match: nextMatch ? {
        id: nextMatch.id,
        datetime: nextMatch.scheduled_at,
        competition: nextMatch.competition,
        home: nextMatch.home_team,
        away: nextMatch.away_team,
        is_home: nextMatch.home_participant_id === participantId,
        importance: nextMatch.importance,
        motivation_pct: motivation,
        venue: nextMatch.venue,
        referee: nextMatch.referee
      } : null,
      confirmed_lineup: confirmedLineupRes.rows[0] ? {
        formation: confirmedLineupRes.rows[0].formation,
        starting_xi: confirmedLineupRes.rows[0].starting_xi,
        substitutes: confirmedLineupRes.rows[0].substitutes,
        confirmed_at: confirmedLineupRes.rows[0].confirmed_at,
        source: confirmedLineupRes.rows[0].source
      } : null,
      summary: {
        overall_rating: Math.round(
          (formScore * 0.4) +
          (motivation * 0.2) +
          ((100 - Math.min(injuryImpact, 50)) * 0.2) +
          (50 * 0.2) // factor cancha neutral
        ),
        key_factors: [
          form5 && `Forma: ${form5.wins}V-${form5.draws}E-${form5.losses}D (score: ${Math.round(formScore)})`,
          injuries.length > 0 ? `${injuries.length} bajas (${injuries.filter(i => i.impact === 'alta').length} altas)` : "Sin bajas significativas",
          nextMatch ? `Motivación ${nextMatch.importance} vs ${nextMatch.is_home ? nextMatch.away_team : nextMatch.home_team}` : "Sin próximo partido",
          breakingNews ? `Noticia clave: ${breakingNews.title.substring(0, 50)}...` : "Sin noticias urgentes"
        ].filter(Boolean)
      }
    });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/locker-room/match/:eventId
 * Info completa de camerino para un partido (ambos equipos + contexto)
 */
const getMatchLockerRoom = async (req, res, next) => {
  try {
    const { eventId } = req.params;

    // Obtener evento con equipos
    const eventRes = await query(`
      SELECT e.*, hp.name as home_team, hp.id as home_id, ap.name as away_team, ap.id as away_id,
             c.name as competition, s.name as sport
      FROM events e
      JOIN participants hp ON hp.id = e.home_participant_id
      JOIN participants ap ON ap.id = e.away_participant_id
      JOIN competitions c ON c.id = e.competition_id
      JOIN sports s ON s.id = e.sport_id
      WHERE e.id = $1
    `, [eventId]);

    if (eventRes.rows.length === 0) {
      return res.status(404).json({ error: "Partido no encontrado" });
    }

    const event = eventRes.rows[0];

    // Obtener camerino de ambos equipos en paralelo
    const [homeInfo, awayInfo] = await Promise.all([
      getTeamLockerRoomData(event.home_id),
      getTeamLockerRoomData(event.away_id)
    ]);

    // H2H
    const h2hRes = await query(`
      SELECT * FROM h2h_stats
      WHERE participant_a_id = $1 AND participant_b_id = $2
         OR participant_a_id = $2 AND participant_b_id = $1
    `, [event.home_id, event.away_id]);

    // Alineaciones confirmadas para este partido
    const lineupsRes = await query(`
      SELECT cl.*, p.name as team_name
      FROM confirmed_lineups cl
      JOIN participants p ON p.id = cl.participant_id
      WHERE cl.event_id = $1
    `, [eventId]);

    // Comparativa directa
    const comparison = buildComparison(homeInfo, awayInfo, h2hRes.rows[0]);

    res.json({
      event: {
        id: event.id,
        datetime: event.scheduled_at,
        status: event.status,
        competition: event.competition,
        sport: event.sport,
        home: { id: event.home_id, name: event.home_team },
        away: { id: event.away_id, name: event.away_team },
        venue: event.venue,
        referee: event.referee,
        importance: event.importance
      },
      home: homeInfo,
      away: awayInfo,
      h2h: h2hRes.rows[0] ? {
        played: h2hRes.rows[0].matches_played,
        home_wins: h2hRes.rows[0].a_wins,
        draws: h2hRes.rows[0].draws,
        away_wins: h2hRes.rows[0].b_wins,
        home_goals_avg: h2hRes.rows[0].matches_played > 0
          ? +(h2hRes.rows[0].a_goals_for / h2hRes.rows[0].matches_played).toFixed(2) : 0,
        away_goals_avg: h2hRes.rows[0].matches_played > 0
          ? +(h2hRes.rows[0].b_goals_for / h2hRes.rows[0].matches_played).toFixed(2) : 0,
        last_meeting: h2hRes.rows[0].last_meeting_at
      } : null,
      lineups: lineupsRes.rows.map(l => ({
        team: l.team_name,
        formation: l.formation,
        starting_xi: l.starting_xi,
        substitutes: l.substitutes,
        confirmed_at: l.confirmed_at,
        source: l.source
      })),
      comparison,
      betting_context: buildBettingContext(event, homeInfo, awayInfo, comparison)
    });
  } catch (err) {
    next(err);
  }
};

/**
 * Función interna para obtener datos de camerino (sin respuesta HTTP)
 */
async function getTeamLockerRoomData(participantId) {
  const [
    injuriesRes,
    newsRes,
    form5Res,
    nextMatchRes,
    confirmedLineupRes
  ] = await Promise.all([
    query(`
      SELECT * FROM absences
      WHERE participant_id = $1
        AND (expected_return IS NULL OR expected_return >= CURRENT_DATE)
      ORDER BY
        CASE impact WHEN 'alta' THEN 1 WHEN 'media' THEN 2 WHEN 'baja' THEN 3 ELSE 4 END,
        reported_at DESC
    `, [participantId]),
    query(`
      SELECT * FROM locker_room_news
      WHERE participant_id = $1 AND published_at > NOW() - INTERVAL '7 days'
      ORDER BY relevance DESC, published_at DESC
      LIMIT 5
    `, [participantId]),
    query(`SELECT * FROM participant_stats WHERE participant_id = $1 AND window_matches = 5`, [participantId]),
    query(`
      SELECT e.*, c.name as competition, hp.name as home_team, ap.name as away_team, e.importance
      FROM events e
      JOIN competitions c ON c.id = e.competition_id
      JOIN participants hp ON hp.id = e.home_participant_id
      JOIN participants ap ON ap.id = e.away_participant_id
      WHERE (e.home_participant_id = $1 OR e.away_participant_id = $1)
        AND e.status = 'scheduled' AND e.scheduled_at > NOW()
      ORDER BY e.scheduled_at ASC LIMIT 1
    `, [participantId]),
    query(`
      SELECT * FROM confirmed_lineups
      WHERE participant_id = $1 ORDER BY confirmed_at DESC LIMIT 1
    `, [participantId])
  ]);

  const form5 = form5Res.rows[0];
  const injuries = injuriesRes.rows;

  let formScore = 50;
  if (form5 && form5.matches_played > 0) {
    formScore = (form5.wins * 3 + form5.draws) / (form5.matches_played * 3) * 100;
  }

  const injuryImpact = injuries.reduce((acc, inj) => {
    return acc + (inj.impact === 'alta' ? 15 : inj.impact === 'media' ? 8 : 3);
  }, 0);

  return {
    injuries: {
      total: injuries.length,
      high: injuries.filter(i => i.impact === 'alta').length,
      list: injuries.map(i => ({
        player: i.player_name,
        reason: i.reason,
        impact: i.impact,
        expected_return: i.expected_return
      }))
    },
    news: newsRes.rows.map(n => ({
      title: n.title,
      source: n.source,
      published: n.published_at,
      relevance: n.relevance,
      url: n.url
    })),
    form: form5 ? {
      played: form5.matches_played,
      wins: form5.wins,
      draws: form5.draws,
      losses: form5.losses,
      gf: form5.goals_for,
      ga: form5.goals_against,
      xg: form5.xg,
      xga: form5.xga,
      btts_pct: form5.matches_played > 0 ? Math.round(form5.btts_count / form5.matches_played * 100) : 0,
      over25_pct: form5.matches_played > 0 ? Math.round(form5.over_2_5_count / form5.matches_played * 100) : 0,
      form_score: Math.round(formScore),
      home_split: { w: form5.as_home_wins, d: form5.as_home_draws, l: form5.as_home_losses },
      away_split: { w: form5.as_away_wins, d: form5.as_away_draws, l: form5.as_away_losses }
    } : null,
    next_match: nextMatchRes.rows[0] ? {
      competition: nextMatchRes.rows[0].competition,
      importance: nextMatchRes.rows[0].importance,
      is_home: nextMatchRes.rows[0].home_participant_id === participantId,
      opponent: nextMatchRes.rows[0].home_participant_id === participantId
        ? nextMatchRes.rows[0].away_team : nextMatchRes.rows[0].home_team
    } : null,
    confirmed_lineup: confirmedLineupRes.rows[0] ? {
      formation: confirmedLineupRes.rows[0].formation,
      starting_xi: confirmedLineupRes.rows[0].starting_xi,
      confirmed_at: confirmedLineupRes.rows[0].confirmed_at
    } : null,
    injury_impact_pct: Math.min(injuryImpact, 50)
  };
}

function buildComparison(home, away, h2h) {
  const homeForm = home.form?.form_score || 50;
  const awayForm = away.form?.form_score || 50;
  const homeInjury = home.injury_impact_pct || 0;
  const awayInjury = away.injury_impact_pct || 0;

  // Ajustar forma por lesiones
  const adjHomeForm = homeForm * (1 - homeInjury / 100);
  const adjAwayForm = awayForm * (1 - awayInjury / 100);

  // Ventaja de localía histórica (~5-10%)
  const homeAdvantage = 7;

  const homeStrength = adjHomeForm + homeAdvantage;
  const awayStrength = adjAwayForm;

  const total = homeStrength + awayStrength;
  const homeWinProb = (homeStrength / total) * 100;
  const awayWinProb = (awayStrength / total) * 100;
  const drawProb = 100 - homeWinProb - awayWinProb;

  return {
    form_advantage: homeForm > awayForm ? "home" : awayForm > homeForm ? "away" : "even",
    form_diff: Math.abs(homeForm - awayForm),
    injury_advantage: homeInjury < awayInjury ? "home" : awayInjury < homeInjury ? "away" : "even",
    injury_diff: Math.abs(homeInjury - awayInjury),
    projected: {
      home_win_pct: Math.round(homeWinProb),
      draw_pct: Math.round(Math.max(0, drawProb)),
      away_win_pct: Math.round(awayWinProb)
    },
    h2h_edge: h2h ? (h2h.a_wins > h2h.b_wins ? "home" : h2h.b_wins > h2h.a_wins ? "away" : "even") : "no_data",
    key_matchup: home.injuries.high > 0 || away.injuries.high > 0
      ? "Lesiones clave pueden definir el partido"
      : "Partido equilibrado según forma actual"
  };
}

function buildBettingContext(event, home, away, comparison) {
  const context = {
    recommended_markets: [],
    avoid_markets: [],
    key_insights: []
  };

  // Basado en comparación
  if (comparison.projected.home_win_pct > 60) {
    context.recommended_markets.push({
      market: "1X2",
      selection: "home",
      reason: `Local fuerte (${comparison.projected.home_win_pct}% proyectado)`
    });
  } else if (comparison.projected.away_win_pct > 55) {
    context.recommended_markets.push({
      market: "1X2",
      selection: "away",
      reason: `Visitante con ventaja (${comparison.projected.away_win_pct}% proyectado)`
    });
  }

  // Over/Under basado en xG y forma
  const avgGoals = (home.form?.xg || 1.3) + (away.form?.xg || 1.2) + (home.form?.xga || 1.1) + (away.form?.xga || 1.2);
  const avgGoalsPerTeam = avgGoals / 4 * 2; // promedio por equipo en el partido

  if (avgGoalsPerTeam > 2.7 && home.form?.over25_pct > 60 && away.form?.over25_pct > 50) {
    context.recommended_markets.push({
      market: "over_2_5",
      selection: "over",
      reason: `Alta producción ofensiva (xG combinado: ${avgGoalsPerTeam.toFixed(1)})`
    });
  } else if (avgGoalsPerTeam < 2.3 && home.form?.over25_pct < 40 && away.form?.over25_pct < 40) {
    context.recommended_markets.push({
      market: "over_2_5",
      selection: "under",
      reason: `Baja producción ofensiva esperada`
    });
  }

  // BTTS
  if (home.form?.btts_pct > 60 && away.form?.btts_pct > 50) {
    context.recommended_markets.push({
      market: "btts",
      selection: "yes",
      reason: `Ambos marcan frecuente (Local: ${home.form.btts_pct}%, Visita: ${away.form.btts_pct}%)`
    });
  }

  // Insights clave
  if (home.injuries.high > 0) {
    context.key_insights.push({
      type: "warning",
      message: `${home.injuries.high} baja(s) clave en local: ${home.injuries.list.filter(i => i.impact === 'alta').map(i => i.player).join(", ")}`
    });
  }
  if (away.injuries.high > 0) {
    context.key_insights.push({
      type: "warning",
      message: `${away.injuries.high} baja(s) clave en visita: ${away.injuries.list.filter(i => i.impact === 'alta').map(i => i.player).join(", ")}`
    });
  }
  if (home.news.find(n => n.relevance >= 7)) {
    context.key_insights.push({
      type: "info",
      message: `Noticia urgente local: ${home.news.find(n => n.relevance >= 7).title}`
    });
  }
  if (away.news.find(n => n.relevance >= 7)) {
    context.key_insights.push({
      type: "info",
      message: `Noticia urgente visita: ${away.news.find(n => n.relevance >= 7).title}`
    });
  }

  return context;
}

/**
 * GET /api/locker-room/odds-context/:eventId
 * Contexto de camerino aplicado a cuotas BET593 para detectar value bets
 */
const getOddsWithLockerContext = async (req, res, next) => {
  try {
    const { eventId } = req.params;

    // Obtener cuotas BET593 para el evento
    const oddsRes = await query(`
      SELECT o.*, ds.name as source
      FROM odds o
      JOIN data_sources ds ON ds.id = o.source_id
      WHERE o.event_id = $1 AND o.is_bet593 = TRUE
      ORDER BY o.market, o.selection
    `, [eventId]);

    if (oddsRes.rows.length === 0) {
      return res.json({ message: "No hay cuotas BET593 para este evento", odds: [] });
    }

    // Obtener contexto de camerino
    const lockerRes = await getMatchLockerRoomData(eventId); // Reutilizar lógica interna

    // Ajustar probabilidades implícitas según camerino
    const adjustedOdds = oddsRes.rows.map(odd => {
      const implied = odd.implied_probability || (1 / odd.decimal_odds);
      let adjustedProb = implied * 100;

      // Ajustes heurísticos basados en camerino
      if (odd.market === "1X2") {
        if (odd.selection === "home") {
          adjustedProb = lockerRes.comparison?.projected?.home_win_pct || adjustedProb;
        } else if (odd.selection === "away") {
          adjustedProb = lockerRes.comparison?.projected?.away_win_pct || adjustedProb;
        } else {
          adjustedProb = lockerRes.comparison?.projected?.draw_pct || adjustedProb;
        }
      } else if (odd.market === "over_2_5" && odd.selection === "over") {
        const avgGoals = (lockerRes.home.form?.xg || 1.3) + (lockerRes.away.form?.xg || 1.2);
        adjustedProb = Math.min(90, Math.max(10, avgGoals * 25)); // heurística simple
      } else if (odd.market === "over_2_5" && odd.selection === "under") {
        adjustedProb = 100 - (lockerRes.comparison?.projected?.home_win_pct || 50);
      } else if (odd.market === "btts") {
        const bttsPct = ((lockerRes.home.form?.btts_pct || 50) + (lockerRes.away.form?.btts_pct || 50)) / 2;
        adjustedProb = odd.selection === "yes" ? bttsPct : 100 - bttsPct;
      }

      const edge = adjustedProb - implied * 100;
      const expectedValue = (adjustedProb / 100) * odd.decimal_odds - 1;
      const inOptimalRange = odd.decimal_odds >= 1.9 && odd.decimal_odds <= 2.5;

      return {
        ...odd,
        implied_probability_pct: Math.round(implied * 1000) / 10,
        locker_adjusted_probability_pct: Math.round(adjustedProb * 10) / 10,
        edge_pct: Math.round(edge * 10) / 10,
        expected_value: Math.round(expectedValue * 1000) / 1000,
        is_value_bet: expectedValue > 0.02,
        in_optimal_range: inOptimalRange,
        confidence: expectedValue > 0.05 ? "high" : expectedValue > 0.02 ? "medium" : "low"
      };
    });

    // Ordenar por valor esperado descendente
    adjustedOdds.sort((a, b) => b.expected_value - a.expected_value);

    res.json({
      event_id: eventId,
      odds: adjustedOdds,
      best_value: adjustedOdds[0] || null,
      locker_summary: lockerRes.comparison
    });
  } catch (err) {
    next(err);
  }
}

// Función interna reutilizable
async function getMatchLockerRoomData(eventId) {
  const eventRes = await query(`
    SELECT e.*, hp.id as home_id, ap.id as away_id
    FROM events e
    JOIN participants hp ON hp.id = e.home_participant_id
    JOIN participants ap ON ap.id = e.away_participant_id
    WHERE e.id = $1
  `, [eventId]);

  if (eventRes.rows.length === 0) throw new Error("Evento no encontrado");

  const event = eventRes.rows[0];
  const [homeInfo, awayInfo] = await Promise.all([
    getTeamLockerRoomData(event.home_id),
    getTeamLockerRoomData(event.away_id)
  ]);

  const h2hRes = await query(`
    SELECT * FROM h2h_stats
    WHERE (participant_a_id = $1 AND participant_b_id = $2) OR (participant_a_id = $2 AND participant_b_id = $1)
  `, [event.home_id, event.away_id]);

  const comparison = buildComparison(homeInfo, awayInfo, h2hRes.rows[0]);

  return { event, home: homeInfo, away: awayInfo, comparison, h2h: h2hRes.rows[0] };
}

module.exports = {
  getTeamLockerRoom,
  getMatchLockerRoom,
  getOddsWithLockerContext
};