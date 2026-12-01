import { type Request,type Response,type NextFunction} from "express"
import jwt, { type JwtPayload } from "jsonwebtoken"
import dotenv from "dotenv"


dotenv.config()


function authenticate(req: Request, res:Response, next: NextFunction, failureStatus: 401 | 403){
    const authHeader = req.header("Authorization")

    if(!authHeader){
        return res.status(failureStatus).json({message: "Invalid Authorization Header"})
    }

    if(!authHeader.startsWith("Bearer ")){
        return res.status(failureStatus).json({message: "Invalid Authorization Header, Expected Bearer <token>"})
    }

    const token = authHeader.slice(7).trim()

    if(!token){
        return res.status(failureStatus).json({message: "Missing Token"})
    }

    const secret = process.env.JWT_TOKEN

    if(!secret){
        return res.status(500).json({message: "JWT_TOKEN is not provided yet in .env"})
    }

    try{
        const payload = jwt.verify(token,secret) as JwtPayload | string

        if(typeof payload === "object" && payload.sub){
            req.userId = payload.sub
            return next()
        }

        return res.status(failureStatus).json({message: "invalid token payload"})
    }
    catch(err){

        if(err instanceof jwt.TokenExpiredError){
            return res.status(failureStatus).json({message: "Token have expired"})
        }

        if(err instanceof jwt.JsonWebTokenError){
            return res.status(failureStatus).json({message: "Invalid Token"})
        }
        console.error(err)
        return res.status(500).json({message: "Internal server error"})
    }
}

export function requireAuth(req: Request, res: Response, next: NextFunction){
    return authenticate(req,res,next,401)
}

export function requireAdminAuth(req: Request, res: Response, next: NextFunction){
    return authenticate(req,res,next,403)
}