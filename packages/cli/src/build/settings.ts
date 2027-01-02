// The settings of the agents that the skills start: the number of builds at one time, and the
// model of each role. The CLI starts no agent: it gives the values to the agent that does.
import { UsageError } from '../core/command'
import { CONFIG_PATH } from '../core/config'

/** What an agent that a skill starts does. */
export const ROLES = ['build', 'review', 'verify'] as const
export type Role = (typeof ROLES)[number]
export type Models = Partial<Record<Role, string>>

export interface AgentSettings {
  /** The largest number of tickets that build at one time (`build.parallel`). */
  parallel: number
  /** The model of each role (`models`). A role with no model uses the model of the session. */
  models: Models
}

export const DEFAULT_PARALLEL = 3
const MAX_PARALLEL = 8
/** A model name or alias, as the agent writes it: `sonnet`, `claude-opus-5-5`, `openai/gpt-5.5`. */
const MODEL = /^[A-Za-z0-9][\w.:/@-]*$/

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/** A section of the config, or an empty one. */
function section(raw: Record<string, unknown>, key: string): Record<string, unknown> {
  const value = raw[key] ?? {}
  if (!isObject(value)) throw new UsageError(`${CONFIG_PATH}: ${key} must be an object`)
  return value
}

function parallelOf(value: unknown): number {
  if (value === undefined) return DEFAULT_PARALLEL
  if (Number.isInteger(value) && (value as number) >= 1 && (value as number) <= MAX_PARALLEL)
    return value as number
  throw new UsageError(`${CONFIG_PATH}: build.parallel must be a number from 1 to ${MAX_PARALLEL}`)
}

function modelsOf(models: Record<string, unknown>): Models {
  const unknown = Object.keys(models).find(k => !ROLES.includes(k as Role))
  if (unknown !== undefined)
    throw new UsageError(`${CONFIG_PATH}: models.${unknown} is not a role: use ${ROLES.join(', ')}`)
  for (const [role, model] of Object.entries(models))
    if (typeof model !== 'string' || !MODEL.test(model))
      throw new UsageError(
        `${CONFIG_PATH}: models.${role} must be a model name, for example sonnet`,
      )
  return models as Models
}

/** The settings of `.skillsaw/config.json`, checked. */
export const agentSettings = (raw: Record<string, unknown>): AgentSettings => ({
  parallel: parallelOf(section(raw, 'build').parallel),
  models: modelsOf(section(raw, 'models')),
})
