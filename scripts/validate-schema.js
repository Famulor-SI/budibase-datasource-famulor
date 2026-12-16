// Mirror of the datasource part of Budibase's plugin schema validator
// (packages/backend-core/src/plugin/utils.ts, validateDatasource), so the
// build and the tests reject a schema.json that Budibase would refuse on
// upload without pulling in @budibase/backend-core.
const joi = require("joi")
const { DatasourceFieldType, QueryType, DatasourceFeature } = require("@budibase/types")

const DATASOURCE_TYPES = [
  "Relational",
  "Non-relational",
  "Spreadsheet",
  "Object store",
  "Graph",
  "API",
]

const fieldValidator = joi.object({
  type: joi.string().valid(...Object.values(DatasourceFieldType)).required(),
  required: joi.boolean().required(),
  default: joi.any(),
  display: joi.string(),
})

const queryValidator = joi
  .object({
    type: joi.string().valid(...Object.values(QueryType)),
    readable: joi.boolean(),
    displayName: joi.string(),
    fields: joi.object().pattern(joi.string(), fieldValidator),
  })
  .required()

const validator = joi.object({
  type: joi.string().valid("datasource").required(),
  metadata: joi.object().unknown(true).required(),
  hash: joi.string().optional(),
  version: joi.string().optional(),
  schema: joi.object({
    docs: joi.string(),
    plus: joi.boolean().optional(),
    isSQL: joi.boolean().optional(),
    auth: joi.object({ type: joi.string().required() }).optional(),
    features: joi
      .object(
        Object.fromEntries(
          Object.values(DatasourceFeature).map(key => [key, joi.boolean().optional()])
        )
      )
      .optional(),
    relationships: joi.boolean().optional(),
    description: joi.string().required(),
    friendlyName: joi.string().required(),
    type: joi.string().valid(...DATASOURCE_TYPES),
    datasource: joi.object().pattern(joi.string(), fieldValidator).required(),
    query: joi.object().pattern(joi.string(), queryValidator).unknown(true).required(),
    extra: joi.object(),
  }),
})

function validate(schema) {
  const { error } = validator.validate(schema)
  if (error) throw error
}

module.exports = { validate }
