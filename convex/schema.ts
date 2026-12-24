import { defineSchema, defineTable } from 'convex/server'; import { v } from 'convex/values'
// One table a corpus, so that each has its own word statistics.
const t = () => defineTable({ page: v.number(), k: v.string(), raw: v.string(), stem: v.string(), stemt: v.string() })
  .searchIndex('raw', { searchField: 'raw' }).searchIndex('stem', { searchField: 'stem' }).searchIndex('stemt', { searchField: 'stemt' })
export default defineSchema({ hl_page: t(), hl_chunk: t(), hv_page: t(), hv_chunk: t(), j_page: t(), j_chunk: t() })
