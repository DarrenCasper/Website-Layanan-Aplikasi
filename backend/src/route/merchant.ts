import { prisma } from "../lib/db.ts"
import { Router, type Request, type Response, type ErrorRequestHandler } from "express"
import { requireAuth } from "../middleware/auth.ts"
import { MerchantRole } from "../generated/prisma/enums.ts"
import { Prisma } from "../generated/prisma/client.ts"
import { requireMerchantAccess } from "../middleware/merchantAccess.ts"

const merchantRouter = Router()
const merchantProfileRouter = Router()

merchantRouter.post("/merchant", requireAuth, async (req: Request, res: Response) => {
    try {
        const { namaToko, deskripsi } = req.body ?? {}

        if (typeof namaToko !== "string" || !namaToko.trim()) {
            return res.status(400).json({ message: "Merchant Store name is required" })
        }
        const userId = req.userId

        if (!userId) {
            return res.status(401).json({ message: "Unauthorized" })
        }

        const newMerchant = await prisma.merchant.create({
            data: {
                namaToko: namaToko,
                deskripsi: deskripsi,
                members: {
                    create: {
                        userId: userId,
                        role: MerchantRole.OWNER
                    },
                },
            },
            include: {
                members: {
                    include: {
                        user: {
                            select: {
                                id: true,
                                namaLengkap: true,
                                email: true
                            }
                        }
                    }
                }
            }
        })
        return res.status(201).json({
            message: "Merchant successfully created",
            data: newMerchant,
        })
    }
    catch (err) {
        console.error(err)
        return res.status(500).json({ message: "internal server error" })
    }
})

const profileSelect = {
    id: true,
    namaToko: true,
    deskripsi: true,
    status: true,
    createdAt: true,
    _count: {
        select: {
            products: true, services: true
        }
    },
} satisfies Prisma.MerchantSelect

const memberSelect = {
    userId: true,
    role: true,
    user: {
        select: {
            id: true,
            namaLengkap: true,
            username: true,
            email: true
        }
    }
} satisfies Prisma.MerchantMemberSelect

type MerchantProfileRow = Prisma.MerchantGetPayload<{
    select: typeof profileSelect
}>

function toProfile({ _count, ...merchant }: MerchantProfileRow) {
    return {
        ...merchant,
        productCount: _count.products,
        serviceCount: _count.services
    }
}

class MerchantRouteError extends Error {
    constructor(public readonly status: number, message: string) {
        super(message)
    }
}

function readObject(body: unknown): Record<string, unknown> {
    if (!body || typeof body !== "object" || Array.isArray(body)) {
        throw new MerchantRouteError(400, "A JSON object is required")
    }
    return body as Record<string, unknown>
}

async function withMerchantOwner<T>(
    merchantId: string,
    userId: string | undefined,
    action: (tx: Prisma.TransactionClient) => Promise<T>
): Promise<T> {
  if (!userId) throw new MerchantRouteError(401, "Authentication required")

  return prisma.$transaction(async (tx) => {
    const [merchant] = await tx.$queryRaw<Array<{ status: string }>>`
      SELECT status FROM Merchant WHERE id = ${merchantId} FOR UPDATE
    `

    if (!merchant || merchant.status === "SUSPENDED") {
      throw new MerchantRouteError(403, "Merchant access denied")
    }

    const membership = await tx.merchantMember.findUnique({
      where: { userId_merchantId: { userId, merchantId } },
      select: { role: true },
    })

    if (membership?.role !== MerchantRole.OWNER) {
      throw new MerchantRouteError(403, "Merchant owner access required")
    }

    return action(tx)
  })
}

merchantProfileRouter.get("/me", requireAuth, async (req: Request, res: Response) => {
    if(!req.userId) {
        return res.status(401).json({message: "Authentication required"})
    }

    const memberships = await prisma.merchantMember.findMany({
        where: {userId: req.userId},
        select: {role: true, merchant: {select: profileSelect}},
        orderBy: {joinedAt: "asc"}
    })

    return res.json({
        data: memberships.map(({merchant, role}) => ({
            ...toProfile(merchant),
            role,
        }))
    })
})

merchantProfileRouter.get("/:merchantId", async (req: Request, res: Response) => {
    const { merchantId } = req.params

    if (typeof merchantId !== "string") {
        return res.status(400).json({ message: "Invalid merchant ID" })
    }

    const merchant = await prisma.merchant.findFirst({
        where: { id: merchantId, status: "ACTIVE"},
        select: profileSelect,
    })

    if (!merchant) {
        return res.status(404).json({message: "Merchant not found"})
    }

    return res.json({data: toProfile(merchant)})
})
merchantProfileRouter.patch(
  "/:merchantId", requireAuth, requireMerchantAccess,
  async (req: Request, res: Response) => {
    const { merchantId } = req.params

    if (typeof merchantId !== "string") {
      return res.status(400).json({ message: "Invalid merchant ID" })
    }

    const merchant = await withMerchantOwner(merchantId, req.userId, async (tx) => {
      const body = readObject(req.body)
      const changes: { namaToko?: string; deskripsi?: string | null } = {}

      if ("namaToko" in body) {
        const name = typeof body.namaToko === "string" ? body.namaToko.trim() : ""

        if (!name || Array.from(name).length > 100) {
          throw new MerchantRouteError(400, "namaToko must contain 1 to 100 characters")
        }

        changes.namaToko = name
      }

      if ("deskripsi" in body) {
        const description = body.deskripsi

        if (
          description !== null &&
          (typeof description !== "string" || Array.from(description).length > 1000)
        ) {
          throw new MerchantRouteError(400, "deskripsi must be at most 1000 characters")
        }

        changes.deskripsi = description
      }

      if (Object.keys(changes).length === 0) {
        throw new MerchantRouteError(400, "Provide namaToko or deskripsi to update")
      }

      return tx.merchant.update({
        where: { id: merchantId },
        data: changes,
        select: profileSelect,
      })
    })

    return res.json({ data: toProfile(merchant) })
  },
)

merchantProfileRouter.get(
  "/:merchantId/members", requireAuth, requireMerchantAccess,
  async (req: Request, res: Response) => {
    const { merchantId } = req.params

    if (typeof merchantId !== "string") {
      return res.status(400).json({ message: "Invalid merchant ID" })
    }

    const data = await prisma.merchantMember.findMany({
      where: { merchantId },
      select: memberSelect,
      orderBy: { joinedAt: "asc" },
    })

    return res.json({ data })
  },
)

merchantProfileRouter.post(
  "/:merchantId/members", requireAuth, requireMerchantAccess,
  async (req: Request, res: Response) => {
    const { merchantId } = req.params

    if (typeof merchantId !== "string") {
      return res.status(400).json({ message: "Invalid merchant ID" })
    }

    const data = await withMerchantOwner(merchantId, req.userId, async (tx) => {
      const body = readObject(req.body)
      const identifier = typeof body.identifier === "string" ? body.identifier.trim() : ""

      if (!identifier) {
        throw new MerchantRouteError(400, "Provide a username or email in identifier")
      }

      const [user, secondMatch] = await tx.user.findMany({
        where: { OR: [{ username: identifier }, { email: identifier }] },
        select: { id: true },
        take: 2,
      })

      if (!user) throw new MerchantRouteError(404, "User not found")

      if (secondMatch) {
        throw new MerchantRouteError(409, "Identifier matches more than one user")
      }

      return tx.merchantMember.create({
        data: { merchantId, userId: user.id, role: MerchantRole.STAFF },
        select: memberSelect,
      })
    })

    return res.status(201).json({ data })
  },
)

merchantProfileRouter.delete(
  "/:merchantId/members/:userId", requireAuth, requireMerchantAccess,
  async (req: Request, res: Response) => {
    const { merchantId, userId } = req.params

    if (typeof merchantId !== "string" || typeof userId !== "string") {
      return res.status(400).json({ message: "Invalid merchant or user ID" })
    }

    await withMerchantOwner(merchantId, req.userId, async (tx) => {
      const where = { userId_merchantId: { userId, merchantId } }
      const target = await tx.merchantMember.findUnique({ where })

      if (!target) throw new MerchantRouteError(404, "Member not found")

      if (target.role === MerchantRole.OWNER) {
        const ownerCount = await tx.merchantMember.count({
          where: { merchantId, role: MerchantRole.OWNER },
        })

        if (ownerCount <= 1) {
          throw new MerchantRouteError(409, "Cannot remove the last merchant owner")
        }
      }

      await tx.merchantMember.delete({ where })
    })

    return res.status(204).end()
  },
)

const handleMerchantRouteError: ErrorRequestHandler = (error, _req, res, next) => {
  if (error instanceof MerchantRouteError) {
    res.status(error.status).json({ message: error.message })
    return
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    res.status(409).json({ message: "User already belongs to this merchant" })
    return
  }

  next(error)
}

merchantProfileRouter.use(handleMerchantRouteError)

export { merchantProfileRouter }
export default merchantRouter