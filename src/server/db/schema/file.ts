import { defineRelationsPart } from 'drizzle-orm'
import { bigint, index, pgTable, text, timestamp, unique } from 'drizzle-orm/pg-core'
import { user } from '@/server/db/schema/auth'

export const blob = pgTable('blob', {
  sha256: text('sha256').primaryKey(),
  byteSize: bigint('byte_size', { mode: 'number' }).notNull(),
  mime: text('mime').notNull(),
  blurhash: text('blurhash'),
})

export const file = pgTable(
  'file',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    blobSha256: text('blob_sha256')
      .notNull()
      .references(() => blob.sha256),
    extension: text('extension').notNull(),
    kind: text('kind').notNull(),
    originalName: text('original_name'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    unique('file_owner_blob_unique').on(table.ownerId, table.blobSha256),
    index('file_ownerId_idx').on(table.ownerId),
  ],
)

export const imageVariantCache = pgTable(
  'image_variant_cache',
  {
    key: text('key').primaryKey(),
    blobSha256: text('blob_sha256')
      .notNull()
      .references(() => blob.sha256, { onDelete: 'cascade' }),
    byteSize: bigint('byte_size', { mode: 'number' }).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('image_variant_cache_created_at_idx').on(table.createdAt)],
)

export const fileRelations = defineRelationsPart({ user, blob, file, imageVariantCache }, (r) => ({
  blob: {
    files: r.many.file({
      from: r.blob.sha256,
      to: r.file.blobSha256,
    }),
    variants: r.many.imageVariantCache({
      from: r.blob.sha256,
      to: r.imageVariantCache.blobSha256,
    }),
  },
  file: {
    owner: r.one.user({
      from: r.file.ownerId,
      to: r.user.id,
    }),
    blob: r.one.blob({
      from: r.file.blobSha256,
      to: r.blob.sha256,
    }),
  },
  imageVariantCache: {
    blob: r.one.blob({
      from: r.imageVariantCache.blobSha256,
      to: r.blob.sha256,
    }),
  },
}))
