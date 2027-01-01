-- ============================================================================
-- TABLA DE COMBINACIONES (ACUMULADAS)
-- ============================================================================

CREATE TABLE IF NOT EXISTS combos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  signature TEXT UNIQUE NOT NULL,
  legs JSONB NOT NULL,
  num_legs INTEGER NOT NULL,
  total_odds DECIMAL(10,2) NOT NULL,
  total_probability DECIMAL(5,2) NOT NULL,
  min_leg_probability DECIMAL(5,2) NOT NULL,
  avg_edge DECIMAL(5,2) NOT NULL,
  avg_uncertainty DECIMAL(5,2) NOT NULL,
  score DECIMAL(10,2) NOT NULL,
  kelly_stake_pct DECIMAL(5,2) NOT NULL,
  justification TEXT,
  risk_level TEXT CHECK (risk_level IN ('bajo', 'medio', 'alto', 'muy_alto')),
  status TEXT CHECK (status IN ('active', 'won', 'lost', 'void')) DEFAULT 'active',
  result TEXT,
  evaluated_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Índices para búsquedas rápidas
CREATE INDEX IF NOT EXISTS idx_combos_status ON combos(status);
CREATE INDEX IF NOT EXISTS idx_combos_created ON combos(created_at);
CREATE INDEX IF NOT EXISTS idx_combos_score ON combos(score DESC);
CREATE INDEX IF NOT EXISTS idx_combos_signature ON combos(signature);

-- Trigger para actualizar updated_at
CREATE OR REPLACE FUNCTION update_combos_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_combos_updated_at ON combos;
CREATE TRIGGER trigger_combos_updated_at
  BEFORE UPDATE ON combos
  FOR EACH ROW
  EXECUTE FUNCTION update_combos_updated_at();

-- Tabla de historial de efectividad
CREATE TABLE IF NOT EXISTS combo_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  combo_id UUID REFERENCES combos(id) ON DELETE CASCADE,
  evaluation_date DATE NOT NULL,
  result TEXT NOT NULL,
  profit_loss DECIMAL(10,2) DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_combo_history_date ON combo_history(evaluation_date);
CREATE INDEX IF NOT EXISTS idx_combo_history_result ON combo_history(result);

-- Vista de estadísticas rápidas
CREATE OR REPLACE VIEW combo_stats_view AS
SELECT
  COUNT(*) as total,
  COUNT(*) FILTER (WHERE status = 'won') as won,
  COUNT(*) FILTER (WHERE status = 'lost') as lost,
  COUNT(*) FILTER (WHERE status = 'active') as active,
  ROUND(
    CASE 
      WHEN COUNT(*) FILTER (WHERE status IN ('won', 'lost')) > 0 
      THEN (COUNT(*) FILTER (WHERE status = 'won') * 100.0 / 
            COUNT(*) FILTER (WHERE status IN ('won', 'lost')))
      ELSE 0 
    END, 1
  ) as hit_rate,
  ROUND(AVG(total_odds), 2) as avg_odds,
  ROUND(AVG(total_probability), 1) as avg_probability,
  ROUND(AVG(kelly_stake_pct), 2) as avg_stake
FROM combos
WHERE created_at >= NOW() - INTERVAL '30 days';
