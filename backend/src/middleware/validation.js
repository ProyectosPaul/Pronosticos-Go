const Joi = require("joi");

/**
 * Middleware genérico de validación con Joi.
 * Uso: validateBody(schema) o validateQuery(schema)
 */
function validateBody(schema) {
  return (req, res, next) => {
    const { error, value } = schema.validate(req.body, {
      abortEarly: false,
      stripUnknown: true,
    });
    if (error) {
      return res.status(400).json({
        error: "Validación fallida",
        detalles: error.details.map((d) => d.message),
      });
    }
    req.body = value;
    next();
  };
}

function validateQuery(schema) {
  return (req, res, next) => {
    const { error, value } = schema.validate(req.query, {
      abortEarly: false,
      stripUnknown: true,
    });
    if (error) {
      return res.status(400).json({
        error: "Validación fallida en parámetros de consulta",
        detalles: error.details.map((d) => d.message),
      });
    }
    req.query = value;
    next();
  };
}

function validateParams(schema) {
  return (req, res, next) => {
    const { error, value } = schema.validate(req.params, {
      abortEarly: false,
      stripUnknown: true,
    });
    if (error) {
      return res.status(400).json({
        error: "Validación fallida en parámetros de ruta",
        detalles: error.details.map((d) => d.message),
      });
    }
    req.params = value;
    next();
  };
}

// Esquemas reutilizables
const uuidSchema = Joi.string().uuid().required().messages({
  "string.uuid": "El ID debe ser un UUID válido",
  "any.required": "El ID es obligatorio",
});

const positiveInt = Joi.number().integer().positive().messages({
  "number.integer": "Debe ser un número entero",
  "number.positive": "Debe ser un número positivo",
});

const probabilitySchema = Joi.number().min(0).max(100).messages({
  "number.min": "La probabilidad debe estar entre 0 y 100",
  "number.max": "La probabilidad debe estar entre 0 y 100",
});

const oddsSchema = Joi.number().positive().max(1000).messages({
  "number.positive": "La cuota debe ser un número positivo",
  "number.max": "La cuota es demasiado alta",
});

// Validaciones de eventos
const validateEvent = validateBody(
  Joi.object({
    competition_id: uuidSchema,
    home_participant_id: uuidSchema,
    away_participant_id: uuidSchema,
    sport_id: uuidSchema,
    scheduled_at: Joi.date().iso().required().messages({
      "date.iso": "scheduled_at debe ser una fecha ISO válida",
      "any.required": "scheduled_at es obligatorio",
    }),
    status: Joi.string()
      .valid("scheduled", "live", "finished", "postponed", "cancelled")
      .optional(),
    venue: Joi.string().max(150).optional(),
    referee: Joi.string().max(150).optional(),
    importance: Joi.string().valid("alta", "media", "baja").optional(),
    external_source_id: Joi.string().max(100).optional(),
  })
);

const validateEventId = validateParams(Joi.object({ id: uuidSchema }));
const validateEventIdParam = validateParams(Joi.object({ eventId: uuidSchema }));
const validateParticipantIdParam = validateParams(Joi.object({ participantId: uuidSchema }));

// Validaciones de cuotas
const validateOddsImport = validateBody(
  Joi.object({
    event_id: uuidSchema,
    source_name: Joi.string().required().messages({
      "any.required": "source_name es obligatorio",
    }),
    market: Joi.string().required().messages({
      "any.required": "market es obligatorio",
    }),
    selection: Joi.string().required().messages({
      "any.required": "selection es obligatorio",
    }),
    decimal_odds: oddsSchema.required().messages({
      "any.required": "decimal_odds es obligatorio",
    }),
    observed_at: Joi.date().iso().optional(),
  })
);

// Validaciones de predicciones
const validatePredictionFilters = validateQuery(
  Joi.object({
    confidence: Joi.string()
      .valid("90_plus", "85_89", "80_84")
      .optional(),
    sport: Joi.string().uuid().optional(),
    competition: Joi.string().uuid().optional(),
    market: Joi.string().optional(),
    min_probability: Joi.number().min(0).max(100).optional(),
    limit: positiveInt.optional(),
    offset: Joi.number().integer().min(0).optional(),
  })
);

const validateGeneratePredictions = validateBody(
  Joi.object({
    event_id: uuidSchema.optional(),
    force_regenerate: Joi.boolean().optional(),
  })
);

// Validaciones de participantes
const validateParticipantId = validateParams(
  Joi.object({ participantId: uuidSchema })
);

module.exports = {
  validateBody,
  validateQuery,
  validateParams,
  validateEvent,
  validateEventId,
  validateEventIdParam,
  validateParticipantIdParam,
  validateOddsImport,
  validatePredictionFilters,
  validateGeneratePredictions,
  validateParticipantId,
};
