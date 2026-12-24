import { check } from './check'
import { defineSchema, defineTable } from 'convex/server'; import { v } from 'convex/values'
export default defineSchema({
  messages: defineTable({ owner: v.string(), role: v.string(), text: v.string(), status: v.string(), attempt: v.number(), beat: v.number(), model: v.string(), log: v.array(v.string()), stars: v.optional(v.number()) }).index('by_owner', ['owner']),
  sources: defineTable({ owner: v.string(), name: v.string(), file: v.id('_storage'), status: v.string(), note: v.string() }).index('by_owner', ['owner']),
  pages: defineTable({ source: v.id('sources'), n: v.number(), text: v.string() }).index('by_source', ['source', 'n']),
}, { schemaValidation: check })
