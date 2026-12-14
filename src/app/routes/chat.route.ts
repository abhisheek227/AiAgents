import { Router } from "express";
import { chatController, ChatController } from "../controller/chat.controller.js";

const router = Router()
router.route('/chat').post(chatController)

export {router as chatRoutes}