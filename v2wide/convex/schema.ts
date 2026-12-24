import { defineSchema, defineTable } from 'convex/server'; import { v } from 'convex/values'
const id = v.id, s = v.string(), n = v.number(), o = v.optional, a = v.array, any = v.any()
export default defineSchema({
  meta: defineTable({ dataVersion: n }),
  settings: defineTable({ owner: s, instructions: s, models: any }).index('by_owner', ['owner']),
  projects: defineTable({ owner: s, archived: v.boolean(), name: s, goal: o(s), instructions: o(s), overrides: o(any) }).index('by_owner', ['owner']),
  threads: defineTable({ owner: s, project: id('projects'), title: s, kind: s, lead: s, state: any, modelStartsAt: o(n) }).index('by_project', ['project']),
  messages: defineTable({ owner: s, thread: id('threads'), n, role: s, shown: s, sent: s, model: o(s), status: s, words: n, citations: o(a(any)), photos: o(a(id('_storage'))) }).index('by_thread', ['thread', 'n']),
  log: defineTable({ owner: s, project: id('projects'), concept: o(id('concepts')), at: n, type: s, data: any }).index('by_project', ['project', 'at']).index('by_concept', ['concept', 'at']).index('by_owner', ['owner', 'at']),
  concepts: defineTable({ owner: s, project: id('projects'), name: s, parts: a(v.object({ id: s, text: s })), quotes: a(v.object({ source: id('sources'), page: n, words: s })), deleted: o(v.boolean()), status: s, p: n, due: any }).index('by_project', ['project']),
  links: defineTable({ owner: s, project: id('projects'), from: id('concepts'), to: id('concepts'), by: s, removed: o(v.boolean()) }).index('by_project', ['project']),
  sources: defineTable({ owner: s, project: id('projects'), name: s, kind: s, file: id('_storage') }).index('by_project', ['project']),
  chapters: defineTable({ owner: s, source: id('sources'), n, title: s, kind: s, from: n, to: n, conceptsFound: v.boolean() }).index('by_source', ['source', 'n']),
  pages: defineTable({ owner: s, source: id('sources'), n, printed: s, text: s, vision: o(s), visionModel: o(s), status: s }).index('by_source', ['source', 'n']),
  positions: defineTable({ owner: s, source: id('sources'), n, items: s }).index('by_source', ['source', 'n']),
  passages: defineTable({ owner: s, project: id('projects'), source: id('sources'), n, text: s }).index('by_source', ['source', 'n']).searchIndex('search', { searchField: 'text', filterFields: ['project'] }),
  requests: defineTable({ owner: s, at: n, project: o(id('projects')), projectName: o(s), job: s, model: s, cost: o(n) }).index('by_owner', ['owner', 'at']),
  jobs: defineTable({ owner: s, source: id('sources'), kind: s, n, status: s }).index('by_status', ['status']),
}, { schemaValidation: false })
