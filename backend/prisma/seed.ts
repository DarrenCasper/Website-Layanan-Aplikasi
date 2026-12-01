// Seeds the starter set of Category rows, including the "isFallback" one used
// when a product/service is created without an explicit categoryId.
//
// Idempotent (safe to re-run): upserts by the unique `slug`, so running this
// again after adding more categories here won't duplicate existing ones.
//
// Run with: npx tsx prisma/seed.ts

import { PrismaClient } from "../src/generated/prisma/client.ts"

const prisma = new PrismaClient()

const CATEGORIES = [
  { name: "Makanan & Minuman", slug: "makanan-minuman" },
  { name: "Jasa & Servis", slug: "jasa-servis" },
  { name: "Percetakan & Desain", slug: "percetakan-desain" },
  { name: "Les & Bimbingan", slug: "les-bimbingan" },
  { name: "Fashion & Aksesoris", slug: "fashion-aksesoris" },
  { name: "Lainnya", slug: "lainnya", isFallback: true },
]

async function main() {
  for (const category of CATEGORIES) {
    const result = await prisma.category.upsert({
      where: { slug: category.slug },
      update: {
        name: category.name,
        isFallback: category.isFallback ?? false,
      },
      create: {
        name: category.name,
        slug: category.slug,
        isFallback: category.isFallback ?? false,
      },
    })
    console.log(`Upserted category: ${result.name} (${result.slug})${result.isFallback ? " [fallback]" : ""}`)
  }

  const fallbackCount = await prisma.category.count({ where: { isFallback: true } })
  if (fallbackCount !== 1) {
    console.warn(
      `Warning: expected exactly 1 fallback category, found ${fallbackCount}. Catalog creation relies on there being exactly one.`,
    )
  }
}

main()
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
