import { Router, type Request, type Response, type ErrorRequestHandler } from "express"
import { prisma } from "../lib/db.ts"
import { Prisma } from "../generated/prisma/client.ts"
import { requireAuth } from "../middleware/auth.ts"
import { chatReadLimiter } from "../middleware/rateLimiter.ts"


class ChatReadInputError extends Error { }

function readChatLimit(value: unknown, fallback: number, max: number): number {
    if (value === undefined) {
        return fallback
    }

    if (typeof value !== "string" || !/^\d+$/.test(value)) {
        throw new ChatReadInputError("Invalid limit value")
    }

    const limit = Number(value)

    if (limit < 1 || limit > max) {
        throw new ChatReadInputError(`Limit must be between 1 and ${max}`)
    }

    return limit
}

function readChatCursor(value: unknown, field: string, maxLength = 191) {
    if (value === undefined) return undefined

    if (typeof value !== "string" || !value || value.length > maxLength || value.trim() !== value) {
        throw new ChatReadInputError(`Invalid ${field} value`)
    }

    return value
}

function readInboxCursor(value: unknown) {
    const cursor = readChatCursor(value, "cursor", 230)
    if (!cursor) return undefined

    const [timestamp, id, ...extra] = cursor.split("~")
    if (!timestamp || !id || id.length > 191 || extra.length) {
        throw new ChatReadInputError("Invalid cursor")
    }

    const updatedAt = new Date(timestamp)
    if (Number.isNaN(updatedAt.getTime()) || updatedAt.toISOString() !== timestamp) {
        throw new ChatReadInputError("Invalid cursor timestamp")
    }

    return { updatedAt, id }
}

const inboxSelect = {
    id: true,
    buyerId: true,
    merchantId: true,
    updatedAt: true,
    buyer: { select: { id: true, namaLengkap: true } },
    merchant: { select: { id: true, namaToko: true } },
    messages: {
        take: 1,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: { id: true, body: true, createdAt: true, senderId: true },
    },
} satisfies Prisma.ConversationSelect


const chatRouter = Router()


async function findAccesibleConversation(conversationId: string, userId: string) {
    return prisma.conversation.findFirst({
        where: {
            id: conversationId,

            OR: [
                { buyerId: userId },
                {
                    merchant: {
                        members: {
                            some: {
                                userId: userId,
                                role: {
                                    in: ["OWNER", "STAFF"]
                                }
                            }
                        }
                    }
                }
            ]
        },
        select: {
            id: true,
            merchant: {
                select: {
                    status: true
                }
            }
        }
    })
}


chatRouter.post("/conversation", requireAuth, async (req: Request, res: Response) => {
    try {
        const buyerId = req.userId

        if (!buyerId) {
            return res.status(401).json({ message: "You must log in first!" })
        }

        const rawMerchantId = req.body?.merchantId

        if (typeof rawMerchantId !== "string" || rawMerchantId.length > 191 || !rawMerchantId.trim()) {
            return res.status(400).json({ message: "Invalid merchant ID" })
        }

        const merchantId = rawMerchantId.trim()

        const merchant = await prisma.merchant.findUnique({
            where: { id: merchantId },
            select: {
                id: true,
                status: true,
            }
        })

        if (!merchant) {
            return res.status(404).json({ message: "Merchant not found" })
        }

        if (merchant.status !== "ACTIVE") {
            return res.status(403).json({ message: "Merchant is not active" })
        }

        const membership = await prisma.merchantMember.findUnique({
            where: {
                userId_merchantId: {
                    userId: buyerId,
                    merchantId
                }
            },
            select: {
                id: true
            }
        })

        if (membership) {
            return res.status(400).json({ message: "You cannot start a buyer-seller chat with a merchant you are a member of" })
        }

        const conversationWhere = {
            buyerId_merchantId: {
                buyerId,
                merchantId
            }
        }

        const existing = await prisma.conversation.findUnique({
            where: conversationWhere
        })

        if (existing) {
            return res.status(200).json({ message: "Conversation already exists", data: existing })
        }

        try {
            const conversation = await prisma.conversation.create({
                data: {
                    buyerId,
                    merchantId
                }
            })
            return res.status(201).json({ message: "Conversation created", data: conversation })
        }
        catch (err) {
            if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
                const existingAfterConflict = await prisma.conversation.findUnique({
                    where: conversationWhere
                })

                if (existingAfterConflict) {
                    return res.status(200).json({ message: "Conversation already exists", data: existingAfterConflict })
                }
            }
            throw err
        }
    }
    catch (err) {
        console.error("Failed to open conversation", err)
        return res.status(500).json({ message: "server internal error" })
    }
})

chatRouter.post("/conversation/:conversationId/messages", requireAuth, async (req: Request, res: Response) => {
    try {
        const senderId = req.userId

        if (!senderId) {
            return res.status(401).json({ message: "You must log in first!" })
        }

        const rawConversationId = req.params?.conversationId

        if (typeof rawConversationId !== "string" || rawConversationId.length > 191 || !rawConversationId.trim()) {
            return res.status(400).json({ message: "Invalid conversation ID" })
        }

        const conversationId = rawConversationId.trim()

        const rawBody = req.body?.body

        if (typeof rawBody !== "string") {
            return res.status(400).json({ message: "Message body cannot be empty" })
        }

        const body = rawBody.trim()

        if (body.length === 0 || body.length > 2000) {
            return res.status(400).json({ message: "Message body must be between 1 and 2000 characters" })
        }

        const conversation = await findAccesibleConversation(conversationId, senderId)

        if (!conversation) {
            return res.status(404).json({ message: "Conversation not found" })
        }

        if (conversation.merchant.status !== "ACTIVE") {
            return res.status(403).json({ message: "Messaging is not allowed with this merchant" })
        }

        const message = await prisma.$transaction(async (tx) => {
            await tx.conversation.update({
                where: { id: conversationId },
                data: {
                    updatedAt: new Date()
                }
            })

            return tx.message.create({
                data: {
                    conversationId,
                    senderId,
                    body
                },
                include: {
                    sender: {
                        select: {
                            id: true,
                            namaLengkap: true
                        }
                    }
                }
            })
        })

        return res.status(201).json({ message: "Message sent", data: message })
    }
    catch (err) {
        console.error("Failed to send message", err)
        return res.status(500).json({ message: "Server internal error" })
    }
})

chatRouter.get("/conversations", requireAuth, chatReadLimiter, async (req: Request, res: Response) => {
    const userId = req.userId

    if (!userId) {
        return res.status(401).json({ message: "Authentication required" })
    }

    const limit = readChatLimit(req.query.limit, 20, 100)
    const cursor = readInboxCursor(req.query.cursor)

    const boundary: Prisma.ConversationWhereInput = cursor ? {
        OR: [
            { updatedAt: { lt: cursor.updatedAt } },
            { updatedAt: cursor.updatedAt, id: { lt: cursor.id } }
        ]
    } : {}

    const memberships = await prisma.merchantMember.findMany({
        where: { userId, role: { in: ["OWNER", "STAFF"] } },
        select: { merchantId: true }
    })

    const merchantIds = memberships.map(m => m.merchantId)

    const pageQuery = {
        select: inboxSelect,
        orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
        take: limit + 1,
    } satisfies Prisma.ConversationFindManyArgs

    const [buyerRows, merchantRows] = await Promise.all([
        prisma.conversation.findMany({
            ...pageQuery,
            where: { ...boundary, buyerId: userId },
        }),
        merchantIds.length
            ? prisma.conversation.findMany({
                ...pageQuery,
                where: {
                    ...boundary,
                    merchantId: { in: merchantIds },
                    buyerId: { not: userId },
                },
            })
            : [],
    ])

    const rows = [...buyerRows, ...merchantRows].sort((a, b) => {
        const byTime = b.updatedAt.getTime() - a.updatedAt.getTime()
        if (byTime) return byTime
        return a.id < b.id ? 1 : a.id > b.id ? -1 : 0
    })

    const page = rows.slice(0, limit)
    const last = page.at(-1)

    return res.json({
        data: page.map(({ messages, ...conversation }) => {
            const preview = messages[0]

            return {
                ...conversation,
                role: conversation.buyerId === userId ? "buyer" : "merchant",
                lastMessage: preview
                    ? { ...preview, body: Array.from(preview.body).slice(0, 100).join("") }
                    : null,
            }
        }),
        nextCursor: rows.length > limit && last
            ? `${last.updatedAt.toISOString()}~${last.id}`
            : null,
    })
})

chatRouter.get(
  "/conversation/:conversationId/messages",
  requireAuth,
  chatReadLimiter,
  async (req: Request, res: Response) => {
    const userId = req.userId
    if (!userId) return res.status(401).json({ message: "Authentication required" })

    const { conversationId } = req.params

    if (typeof conversationId !== "string") {
      return res.status(400).json({ message: "Invalid conversation ID" })
    }

    const conversation = await findAccesibleConversation(conversationId, userId)

    if (!conversation) {
      const exists = await prisma.conversation.findUnique({
        where: { id: conversationId },
        select: { id: true },
      })

      return exists
        ? res.status(403).json({ message: "You are not a participant" })
        : res.status(404).json({ message: "Conversation not found" })
    }

    const limit = readChatLimit(req.query.limit, 30, 100)
    const before = readChatCursor(req.query.before, "before")
    const after = readChatCursor(req.query.after, "after")

    if (before && after) {
      throw new ChatReadInputError("Use either before or after")
    }

    const where: Prisma.MessageWhereInput = { conversationId }
    const cursorId = after ?? before

    if (cursorId) {
      const anchor = await prisma.message.findFirst({
        where: { id: cursorId, conversationId },
        select: { id: true, createdAt: true },
      })

      if (!anchor) {
        throw new ChatReadInputError("Message cursor is invalid for this conversation")
      }

      const timeRange = after ? { gt: anchor.createdAt } : { lt: anchor.createdAt }
      const idRange = after ? { gt: anchor.id } : { lt: anchor.id }

      where.OR = [
        { createdAt: timeRange },
        { createdAt: anchor.createdAt, id: idRange },
      ]
    }

    const order = after ? "asc" : "desc"
    const rows = await prisma.message.findMany({
      where,
      orderBy: [{ createdAt: order }, { id: order }],
      take: limit + 1,
      select: { id: true, body: true, senderId: true, createdAt: true },
    })

    const data = rows.slice(0, limit)
    const hasMore = rows.length > limit
    const lastId = data.at(-1)?.id

    if (after) {
      return res.json({ data, hasMore, nextAfter: lastId ?? after })
    }

    return res.json({
      data,
      hasMore,
      nextBefore: hasMore ? lastId ?? null : null,
    })
  },
)

const handleChatReadError: ErrorRequestHandler = (error, _req, res, next) => {
  if (error instanceof ChatReadInputError) {
    res.status(400).json({ message: error.message })
    return
  }

  next(error)
}

chatRouter.use(handleChatReadError)


export default chatRouter