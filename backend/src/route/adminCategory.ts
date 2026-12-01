import {Router, type Request, type RequestHandler, type Response} from "express"
import { prisma } from "../lib/db.ts"
import { requireAdminAuth } from "../middleware/auth.ts"
import { Prisma } from "../generated/prisma/client.ts"

const adminCategoryRouter = Router()

const requireAdmin: RequestHandler = async(req: Request, res: Response, next) => {
    if(!req.userId) {
        return res.status(403).json({message: "Admin Access required"})
    }

    const user = await prisma.user.findUnique({
        where: {id: req.userId},
        select: {isAdmin: true}
    })

    if(!user?.isAdmin){
        return res.status(403).json({message: "Admin Access required"})
    }

    next()
}

adminCategoryRouter.use(requireAdminAuth, requireAdmin)

class CategoryInputError extends Error {}

type CategoryInput = {
    name?: string,
    slug?: string,
    isFallback?: boolean
}

function readText(value: unknown, field: "name" | "slug"): string {
    if(typeof value !== "string"){
        throw new CategoryInputError(`Field ${field} must be a string`)
    }

    const text = value.trim()

    if(!text || Array.from(text).length > 191){
        throw new CategoryInputError(`Field ${field} is invalid`)
    }

    return text
}

function readCategoryBody(body: unknown): CategoryInput {
    if(!body || typeof body !== "object" || Array.isArray(body)){
        throw new CategoryInputError("A JSON object is required")
    }

    const input = body as Record<string, unknown>

    const data: CategoryInput = {}

    if("name" in input){
        data.name = readText(input.name, "name")
    }

    if("slug" in input){
        data.slug = readText(input.slug, "slug")
    }

    if("isFallback" in input){
        if(typeof input.isFallback !== "boolean"){
            throw new CategoryInputError("Field isFallback must be a boolean")
        }
        data.isFallback = input.isFallback
    }
    
    return data
}

function handleCategoryError(error: unknown, res: Response){
    if(error instanceof CategoryInputError){
        return res.status(400).json({message: error.message})
    }

    if(error instanceof Prisma.PrismaClientKnownRequestError){
        switch(error.code){
            case "P2002":
                return res.status(409).json({message: "Category with this slug already exists"})
            case "P2003":
                return res.status(400).json({message: "Re-categorise the products or services using this category first"})
            case "P2025":
                return res.status(404).json({message: "Category not found"})
        }
    }

    throw error
}

adminCategoryRouter.post("/", async (req, res) => {
  try {
    const { name, slug, isFallback = false } = readCategoryBody(req.body)

    if (name === undefined || slug === undefined) {
      throw new CategoryInputError("name and slug are required")
    }

    const data = await prisma.category.create({
      data: { name, slug, isFallback },
    })

    return res.status(201).json({ data })
  } catch (error) {
    return handleCategoryError(error, res)
  }
})

adminCategoryRouter.patch("/:id", async (req, res) => {
  try {
    const changes = readCategoryBody(req.body)

    if (Object.keys(changes).length === 0) {
      throw new CategoryInputError("Provide name, slug, or isFallback to update")
    }

    const data = await prisma.category.update({
      where: { id: req.params.id },
      data: changes,
    })

    return res.json({ data })
  } catch (error) {
    return handleCategoryError(error, res)
  }
})

adminCategoryRouter.delete("/:id", async (req, res) => {
  try {
    await prisma.category.delete({ where: { id: req.params.id } })
    return res.status(204).end()
  } catch (error) {
    return handleCategoryError(error, res)
  }
})

export default adminCategoryRouter
