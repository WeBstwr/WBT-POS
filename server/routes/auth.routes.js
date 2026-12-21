import { Router } from "express";
import verifyToken from "../middlewares/verifyToken.js";
import { login, logout, me, register, switchBusiness } from "../controllers/auth.controllers.js";

const router = Router();
router.post("/register", register);
router.post("/login", login);
router.post("/logout", logout);
router.get("/me", verifyToken, me);
router.post("/switch-business", verifyToken, switchBusiness);
export default router;
